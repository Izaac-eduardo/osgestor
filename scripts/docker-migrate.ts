import 'dotenv/config';
import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { Pool, type PoolClient } from 'pg';

const EXPECTED_DATABASE = 'osgestor_docker_test';
const EXPECTED_HOST = 'postgres';
const EXPECTED_PORT = 5432;
const CONFIRMATION = 'APPLY_OSGESTOR_DOCKER_TEST';
const LATEST_MIGRATION = 53;
const migrationDirectory = path.resolve(process.cwd(), 'database', 'migrations');

function requireExact(name: string, expected: string): string {
  const value = process.env[name]?.trim();
  if (value !== expected) throw new Error(`${name} deve ser exatamente ${expected}.`);
  return value;
}

function validateEnvironment(): void {
  requireExact('DB_NAME', EXPECTED_DATABASE);
  requireExact('POSTGRES_DB', EXPECTED_DATABASE);
  requireExact('DB_HOST', EXPECTED_HOST);
  const port = Number(process.env.DB_PORT ?? EXPECTED_PORT);
  if (port !== EXPECTED_PORT) throw new Error('DB_PORT deve ser 5432 para o serviço PostgreSQL Docker.');
  if (!process.env.DB_USER?.trim() || !process.env.DB_PASSWORD) throw new Error('DB_USER e DB_PASSWORD são obrigatórios.');
  if (process.env.DOCKER_MIGRATIONS_CONFIRM !== CONFIRMATION) throw new Error('Execução manual não confirmada.');
}

function stripOuterTransaction(sql: string): string {
  return sql
    .replace(/^\s*BEGIN\s*;\s*/i, '')
    .replace(/\s*COMMIT\s*;?\s*$/i, '')
    .trim();
}

export async function loadMigrations(through = LATEST_MIGRATION): Promise<Array<{ name: string; number: number; sql: string; checksum: string }>> {
  const names = (await readdir(migrationDirectory)).filter(name => /^\d{3}_.+\.sql$/.test(name)).sort();
  const selected = names.filter(name => Number(name.slice(0, 3)) <= through);
  if (!Number.isInteger(through) || through < 1 || through > LATEST_MIGRATION || selected.length !== through || selected.some((name, index) => Number(name.slice(0, 3)) !== index + 1)) throw new Error(`Migrations must be continuous from 001 through ${String(through).padStart(3, '0')}.`);
  return Promise.all(selected.map(async name => {
    const sql = await readFile(path.join(migrationDirectory, name), 'utf8');
    return { name, number: Number(name.slice(0, 3)), sql: stripOuterTransaction(sql), checksum: createHash('sha256').update(sql).digest('hex') };
  }));
}

export async function ensureControlTable(client: PoolClient): Promise<void> {
  await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version VARCHAR(120) PRIMARY KEY,
    file_name VARCHAR(255) NOT NULL,
    checksum_sha256 CHAR(64) NOT NULL,
    applied_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    applied_by VARCHAR(150) NOT NULL DEFAULT current_user,
    CONSTRAINT schema_migrations_checksum_chk CHECK (checksum_sha256 ~ '^[0-9a-f]{64}$')
  )`);
  const columns = (await client.query<{ column_name: string }>(
    "SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name='schema_migrations' ORDER BY ordinal_position",
  )).rows.map(row => row.column_name);
  const required = ['version', 'file_name', 'checksum_sha256', 'applied_at', 'applied_by'];
  if (!required.every(column => columns.includes(column))) throw new Error('schema_migrations existente é incompatível com o controle oficial.');
}

async function assertDockerConnection(client: PoolClient): Promise<void> {
  const result = await client.query<{ current_database: string; server_port: number }>('SELECT current_database(), inet_server_port() AS server_port');
  const row = result.rows[0];
  if (row?.current_database !== EXPECTED_DATABASE || Number(row.server_port) !== EXPECTED_PORT) throw new Error('A conexão confirmada não corresponde ao PostgreSQL Docker esperado.');
}

export async function applyMigration(client: PoolClient, migration: { name: string; sql: string; checksum: string }): Promise<boolean> {
  const existing = await client.query<{ file_name: string; checksum_sha256: string }>(
    'SELECT file_name, checksum_sha256 FROM schema_migrations WHERE version=$1', [migration.name],
  );
  if (existing.rowCount) {
    const row = existing.rows[0]!;
    if (row.file_name !== migration.name || row.checksum_sha256.trim() !== migration.checksum) throw new Error(`Checksum ou arquivo divergente para ${migration.name}.`);
    return false;
  }
  await client.query('BEGIN');
  try {
    await client.query(migration.sql);
    await client.query('INSERT INTO schema_migrations(version,file_name,checksum_sha256) VALUES($1,$2,$3)', [migration.name, migration.name, migration.checksum]);
    await client.query('COMMIT');
    return true;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}

export async function applyMigrations(client: PoolClient, migrations: Array<{ name: string; number: number; sql: string; checksum: string }>): Promise<{ applied: string[]; skipped: string[] }> {
  const names = migrations.map(migration => migration.name);
  const existing = await client.query<{ version: string; file_name: string; checksum_sha256: string }>(
    'SELECT version,file_name,checksum_sha256 FROM schema_migrations WHERE version = ANY($1::text[]) ORDER BY version', [names],
  );
  const records = new Map(existing.rows.map(row => [row.version, row]));
  let gap = false;
  for (const migration of migrations) {
    const row = records.get(migration.name);
    if (!row) { gap = true; continue; }
    if (row.file_name !== migration.name || row.checksum_sha256.trim() !== migration.checksum) throw new Error(`Checksum or filename mismatch for ${migration.name}.`);
    if (gap) throw new Error(`Migration history has a gap before ${migration.name}.`);
  }
  const applied: string[] = [];
  const skipped: string[] = [];
  for (const migration of migrations) {
    if (records.has(migration.name)) { skipped.push(migration.name); continue; }
    await applyMigration(client, migration);
    applied.push(migration.name);
  }
  return { applied, skipped };
}

async function main(): Promise<void> {
  validateEnvironment();
  const migrations = await loadMigrations();
  const pool = new Pool({ host: process.env.DB_HOST, port: EXPECTED_PORT, database: EXPECTED_DATABASE, user: process.env.DB_USER, password: process.env.DB_PASSWORD });
  const client = await pool.connect();
  try {
    await client.query('SELECT pg_advisory_lock(hashtextextended($1, 0))', ['osgestor:docker:migrations']);
    await assertDockerConnection(client);
    await client.query('BEGIN');
    try { await ensureControlTable(client); await client.query('COMMIT'); } catch (error) { await client.query('ROLLBACK'); throw error; }
    const result = await applyMigrations(client, migrations);
    console.log(`Docker migrations 001-${String(LATEST_MIGRATION).padStart(3, '0')} complete. Applied: ${result.applied.length}; already applied: ${result.skipped.length}.`);
  } finally {
    await client.query('SELECT pg_advisory_unlock(hashtextextended($1, 0))', ['osgestor:docker:migrations']).catch(() => undefined);
    client.release();
    await pool.end();
  }
}

if (process.argv[1] && import.meta.url === new URL(`file://${path.resolve(process.argv[1]).replace(/\\/g, '/')}`).href) {
  void main().catch(error => { console.error(error instanceof Error ? error.message : 'Migration runner failed.'); process.exitCode = 1; });
}
