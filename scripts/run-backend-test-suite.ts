import 'dotenv/config';
import { randomBytes } from 'node:crypto';
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { Pool } from 'pg';
import { applyMigrations, ensureControlTable, loadMigrations } from './docker-migrate.js';
import { backendTestExitCode, formatBackendTestSummary, parseBackendTestSummary, type BackendTestSummary } from './backend-test-summary.js';

const approvedSourceDatabase = 'oficina_teste_fase051';
const host = process.env.DB_HOST?.trim() || 'localhost';
const port = Number(process.env.DB_PORT ?? 5432);
const dbUser = process.env.DB_USER?.trim();
const dbPassword = process.env.DB_PASSWORD ?? '';
const database = `osgestor_test_${randomBytes(8).toString('hex')}`;
const identifier = (name: string) => {
  if (!/^osgestor_test_[a-f0-9]{16}$/.test(name)) throw new Error('Refusing unexpected disposable database name.');
  return `"${name}"`;
};

async function listTestFiles(): Promise<string[]> {
  let files = (await Promise.all(['test', 'database/tests'].map(async directory =>
    (await readdir(directory, { withFileTypes: true })).filter(entry => entry.isFile() && entry.name.endsWith('.test.ts')).map(entry => path.resolve(directory, entry.name)),
  ))).flat().sort();
  const filter = process.env.BACKEND_TEST_FILTER?.trim();
  if (filter) {
    const filters = filter.split(',').map(value => value.trim()).filter(Boolean);
    files = files.filter(file => filters.some(value => path.basename(file).includes(value)));
  }
  if (!files.length) throw new Error('No backend test files were found.');
  return files;
}

async function runTests(files: string[], testDatabase: string, label: string): Promise<{ exitCode: number; summary: BackendTestSummary | null }> {
  if (!files.length) throw new Error(`${label} has no test files.`);
  return await new Promise((resolve, reject) => {
    let output = '';
    const child = spawn(process.execPath, ['--import', 'dotenv/config', '--import', 'tsx', '--test', '--test-concurrency=1', ...files], {
      stdio: ['inherit', 'pipe', 'pipe'],
      env: { ...process.env, NODE_ENV: 'test', DB_NAME: testDatabase, CONTABILIDADE_TEST_DATABASE: testDatabase, ALLOW_DISPOSABLE_TEST_DATABASE: 'true' },
    });
    child.stdout.on('data', chunk => { output += chunk.toString(); process.stdout.write(chunk); });
    child.stderr.on('data', chunk => { output += chunk.toString(); process.stderr.write(chunk); });
    child.once('error', reject);
    child.once('close', code => {
      let summary: BackendTestSummary | null = null;
      try {
        summary = parseBackendTestSummary(output);
        console.log(formatBackendTestSummary(label, summary));
      } catch (error) {
        console.error(`${label}: ${error instanceof Error ? error.message : 'unrecognized test summary'}`);
      }
      resolve({ exitCode: backendTestExitCode(code, summary), summary });
    });
  });
}

async function normalizeClonedMigrationHistory(client: import('pg').PoolClient, migrations: Awaited<ReturnType<typeof loadMigrations>>): Promise<void> {
  const columns = (await client.query<{ column_name: string }>(`SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name='schema_migrations'`)).rows.map(row => row.column_name);
  if (['file_name', 'checksum_sha256', 'applied_by'].every(column => columns.includes(column))) return;
  const applied = (await client.query<{ version: string }>('SELECT version FROM schema_migrations ORDER BY version')).rows.map(row => row.version);
  const expected = migrations.slice(0, 53).map(migration => migration.name);
  if (applied.length !== 53 || expected.some(name => !applied.includes(name)) || applied.some(name => !expected.includes(name))) throw new Error('Cannot normalize the cloned legacy migration history: it is not a complete 001-053 sequence.');
  await client.query('ALTER TABLE schema_migrations ADD COLUMN file_name VARCHAR(255), ADD COLUMN checksum_sha256 CHAR(64), ADD COLUMN applied_by VARCHAR(150)');
  for (const migration of migrations.slice(0, 53)) await client.query('UPDATE schema_migrations SET file_name=$1,checksum_sha256=$2,applied_by=$3 WHERE version=$1', [migration.name, migration.checksum, 'isolated-test-template']);
  await client.query(`ALTER TABLE schema_migrations ALTER COLUMN file_name SET NOT NULL, ALTER COLUMN checksum_sha256 SET NOT NULL, ALTER COLUMN applied_by SET DEFAULT current_user, ALTER COLUMN applied_by SET NOT NULL`);
  await client.query(`ALTER TABLE schema_migrations ADD CONSTRAINT schema_migrations_checksum_chk CHECK (checksum_sha256 ~ '^[0-9a-f]{64}$')`);
}

async function initializeCleanDatabase(connection: { host: string; port: number; user: string; password: string; connectionTimeoutMillis: number }, name: string): Promise<void> {
  const isolatedPool = new Pool({ ...connection, database: name });
  const client = await isolatedPool.connect();
  try {
    if ((await client.query<{ database: string }>('SELECT current_database() AS database')).rows[0]?.database !== name) throw new Error('Clean test database identity check failed.');
    const migrations = await loadMigrations(55);
    await ensureControlTable(client);
    const result = await applyMigrations(client, migrations);
    if (result.applied.length !== 55 || result.skipped.length !== 0) throw new Error(`Expected a clean installation of 55 migrations; applied ${result.applied.length} and skipped ${result.skipped.length}.`);
  } finally { client.release(); await isolatedPool.end(); }
}

async function main(): Promise<void> {
  if (!['localhost', '127.0.0.1', '::1'].includes(host)) throw new Error(`Refusing non-local PostgreSQL host: ${host}`);
  if (process.env.DB_NAME?.trim() !== approvedSourceDatabase) throw new Error(`Set DB_NAME=${approvedSourceDatabase} in the local .env; the existing test database is only used as a credential source.`);
  if (!dbUser) throw new Error('DB_USER is required to create a disposable local database.');
  const connection = { host, port, user: dbUser, password: dbPassword, connectionTimeoutMillis: 5000 };
  const admin = new Pool({ ...connection, database: 'postgres' });
  let created = false;
  let testPool: Pool | undefined;
  let cleanAdminDatabase: string | undefined;
  let cleanAdminCreated = false;
  try {
    const connected = await admin.query<{ db: string; addr: string | null; can_create: boolean; source_sessions: number }>(`SELECT current_database() AS db,inet_server_addr()::text AS addr,has_database_privilege(current_user,current_database(),'CREATE') AS can_create,(SELECT count(*)::int FROM pg_stat_activity WHERE datname=$1 AND pid<>pg_backend_pid()) AS source_sessions`, [approvedSourceDatabase]);
    if (connected.rows[0]?.db !== 'postgres' || !['127.0.0.1', '127.0.0.1/32', '::1', '::1/128', null].includes(connected.rows[0]?.addr ?? null) || !connected.rows[0]?.can_create) throw new Error(`Local PostgreSQL connection or CREATE privilege check failed: ${JSON.stringify(connected.rows[0])}`);
    if (connected.rows[0]?.source_sessions !== 0) throw new Error(`Cannot create an isolated template copy while ${connected.rows[0]?.source_sessions} session(s) use ${approvedSourceDatabase}; no sessions were terminated.`);
    const source = new Pool({ ...connection, database: approvedSourceDatabase });
    try {
      const migrationStatus = await source.query<{ count: number; last: string | null }>(`SELECT count(*)::int AS count,max(version) AS last FROM schema_migrations WHERE version ~ '^\\d{3}_.+\\.sql$'`);
      if (migrationStatus.rows[0]?.count !== 53 || migrationStatus.rows[0]?.last !== '053_execucoes_os_incompletas.sql') throw new Error(`${approvedSourceDatabase} is not confirmed at migration 053.`);
    } finally { await source.end(); }
    const collision = await admin.query('SELECT 1 FROM pg_database WHERE datname=$1', [database]);
    if (collision.rowCount) throw new Error('Generated disposable database name unexpectedly already exists.');
    await admin.query(`CREATE DATABASE ${identifier(database)} TEMPLATE "${approvedSourceDatabase}"`);
    created = true;
    testPool = new Pool({ ...connection, database });
    const testClient = await testPool.connect();
    try {
      const target = await testClient.query<{ db: string }>('SELECT current_database() AS db');
      if (target.rows[0]?.db !== database) throw new Error('Connected database differs from the generated disposable target.');
      const migrations = await loadMigrations(55);
      await normalizeClonedMigrationHistory(testClient, migrations);
      await ensureControlTable(testClient);
      const result = await applyMigrations(testClient, migrations);
      if (result.applied.length + result.skipped.length !== 55) throw new Error(`Expected 55 migrations in the isolated database; found ${result.applied.length + result.skipped.length}.`);
    } finally { testClient.release(); }
    console.log(`Backend test database: ${database} (isolated template copy; source ${approvedSourceDatabase} unchanged; migrations 001â€“053)`);
    const files = await listTestFiles();
    const adminFile = files.filter(file => path.basename(file) === 'admin-users.test.ts');
    const regularFiles = files.filter(file => path.basename(file) !== 'admin-users.test.ts');
    const totals: BackendTestSummary = { tests: 0, pass: 0, fail: 0, skipped: 0, cancelled: 0, todo: 0 };
    let exitCode = 0;
    let unrecognizedRuns = 0;
    const addSummary = (summary: BackendTestSummary | null) => {
      if (!summary) { unrecognizedRuns++; return; }
      for (const key of Object.keys(totals) as Array<keyof BackendTestSummary>) totals[key] += summary[key];
    };
    const regularResult = await runTests(regularFiles, database, 'Backend suite');
    addSummary(regularResult.summary);
    exitCode ||= regularResult.exitCode;
    if (adminFile.length) {
      cleanAdminDatabase = `osgestor_test_${randomBytes(8).toString('hex')}`;
      const adminCollision = await admin.query('SELECT 1 FROM pg_database WHERE datname=$1', [cleanAdminDatabase]);
      if (adminCollision.rowCount) throw new Error('Generated clean admin test database name unexpectedly already exists.');
      await admin.query(`CREATE DATABASE ${identifier(cleanAdminDatabase)}`);
      cleanAdminCreated = true;
      await initializeCleanDatabase(connection, cleanAdminDatabase);
      console.log(`Admin bootstrap test database: ${cleanAdminDatabase} (fresh schema; migrations 001â€“053; no preexisting user rows)`);
      const adminResult = await runTests(adminFile, cleanAdminDatabase, 'Admin bootstrap');
      addSummary(adminResult.summary);
      exitCode ||= adminResult.exitCode;
    }
    if (unrecognizedRuns) {
      console.error(`Backend suite aggregate unavailable: ${unrecognizedRuns} run(s) had unrecognized summaries; known counts are tests ${totals.tests}, pass ${totals.pass}, fail ${totals.fail}, skipped ${totals.skipped}, cancelled ${totals.cancelled}, todo ${totals.todo}.`);
      exitCode ||= 1;
    } else {
      console.log(formatBackendTestSummary('Backend suite aggregate', totals));
    }
    if (exitCode !== 0) process.exitCode = exitCode;
  } finally {
    await testPool?.end();
    if (cleanAdminCreated && cleanAdminDatabase) await admin.query(`DROP DATABASE IF EXISTS ${identifier(cleanAdminDatabase)} WITH (FORCE)`);
    if (created) await admin.query(`DROP DATABASE IF EXISTS ${identifier(database)} WITH (FORCE)`);
    await admin.end();
  }
}

void main().catch(error => { console.error(error instanceof Error ? error.stack ?? error.message : error); process.exitCode = 1; });
