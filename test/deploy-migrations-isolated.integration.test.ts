import { getTestDatabaseName } from '../src/config/test-database-guard.js';
import 'dotenv/config';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test, { after, before } from 'node:test';
import { Pool, type PoolClient } from 'pg';
import { applyMigration as applyDockerMigration, applyMigrations, ensureControlTable, loadMigrations } from '../scripts/docker-migrate.js';
import { applyMigration as applyDeployMigration, applyMigrationsThrough } from '../scripts/deploy-migration.js';

const host = process.env.DB_HOST ?? 'localhost';
const sourceDatabase = process.env.DB_NAME;
const common = { host, port: Number(process.env.DB_PORT ?? 5432), user: process.env.DB_USER, password: process.env.DB_PASSWORD };
const adminPool = new Pool({ ...common, database: 'postgres' });
const disposableDatabases = [`osg_mig_clean_${randomUUID().replaceAll('-', '')}`, `osg_mig_incremental_${randomUUID().replaceAll('-', '')}`];
const pools: Pool[] = [];

function poolFor(database: string): Pool {
  const pool = new Pool({ ...common, database });
  pools.push(pool);
  return pool;
}

function quoteDatabase(name: string): string {
  if (!/^osg_mig_(?:clean|incremental)_[a-f0-9]{32}$/.test(name)) throw new Error('Unexpected temporary database name.');
  return `"${name}"`;
}

before(async () => {
  assert.ok(['localhost', '127.0.0.1', '::1'].includes(host), 'migration integration tests are restricted to local PostgreSQL');
  assert.equal(sourceDatabase, getTestDatabaseName(), 'credentials must come from the approved local test configuration');
  const connection = await adminPool.query<{ db: string; addr: string | null }>('SELECT current_database() AS db,inet_server_addr()::text AS addr');
  assert.equal(connection.rows[0]?.db, 'postgres');
  assert.ok(['127.0.0.1', '127.0.0.1/32', '::1', '::1/128', '::ffff:127.0.0.1', '::ffff:127.0.0.1/128'].includes(connection.rows[0]?.addr ?? ''), `PostgreSQL server must be local (got ${connection.rows[0]?.addr ?? 'null'})`);
  for (const database of disposableDatabases) await adminPool.query(`CREATE DATABASE ${quoteDatabase(database)}`);
});

after(async () => {
  await Promise.all(pools.map(pool => pool.end()));
  for (const database of disposableDatabases) {
    await adminPool.query(`DROP DATABASE IF EXISTS ${quoteDatabase(database)} WITH (FORCE)`);
  }
  await adminPool.end();
});

async function prepare(database: string, through: number): Promise<{ client: PoolClient; migrations: Awaited<ReturnType<typeof loadMigrations>> }> {
  const client = await poolFor(database).connect();
  try {
    await ensureControlTable(client);
    const migrations = await loadMigrations(through);
    await applyMigrations(client, migrations);
    return { client, migrations };
  } catch (error) {
    client.release();
    throw error;
  }
}

test('instalacao limpa aplica 001-055; segunda execucao nao reaplica migrations', async () => {
  const { client, migrations } = await prepare(disposableDatabases[0]!, 55);
  try {
    const applied = await client.query<{ count: string; first: string; last: string }>("SELECT count(*)::text AS count,min(version) AS first,max(version) AS last FROM schema_migrations WHERE version ~ '^\\d{3}_'");
    assert.equal(applied.rows[0]?.count, '55');
    assert.equal(applied.rows[0]?.first, migrations[0]?.name);
    assert.equal(applied.rows[0]?.last, migrations[54]?.name);
    const secondRun = await applyMigrations(client, migrations);
    assert.deepEqual(secondRun.applied, []);
    assert.equal(secondRun.skipped.length, 55);
    assert.equal((await client.query('SELECT count(*)::int count FROM schema_migrations')).rows[0]?.count, 55);
  } finally { client.release(); }
});

test('atualizacao de 045 para 055 preserva dados e reexecucao e idempotente', async () => {
  const { client } = await prepare(disposableDatabases[1]!, 45);
  try {
    await client.query('CREATE TABLE migration_preservation_fixture(id integer PRIMARY KEY,value text NOT NULL)');
    await client.query("INSERT INTO migration_preservation_fixture VALUES(1,'preserve-this-row')");
    const upgrade = await applyMigrationsThrough(client, '055');
    assert.equal(upgrade.applied.length, 10);
    assert.deepEqual(upgrade.applied.map(name => name.slice(0, 3)), ['046', '047', '048', '049', '050', '051', '052', '053', '054', '055']);
    assert.equal(upgrade.skipped.length, 7);
    assert.deepEqual((await client.query('SELECT * FROM migration_preservation_fixture')).rows, [{ id: 1, value: 'preserve-this-row' }]);
    const repeat = await applyMigrationsThrough(client, '055');
    assert.equal(repeat.applied.length, 0);
    assert.equal(repeat.skipped.length, 17);
    assert.deepEqual((await client.query('SELECT * FROM migration_preservation_fixture')).rows, [{ id: 1, value: 'preserve-this-row' }]);
  } finally { client.release(); }
});

test('falha controlada faz rollback e nao registra migration malsucedida', async () => {
  const client = await poolFor(disposableDatabases[0]!).connect();
  const migration = {
    name: '052_controlled_failure.sql', number: 52,
    sql: 'CREATE TABLE migration_failure_must_rollback(id integer); SELECT 1 / 0;',
    checksum: '0'.repeat(64),
  };
  try {
    await assert.rejects(() => applyDeployMigration(client, migration.name, migration.sql), /zero/i);
    assert.equal((await client.query("SELECT to_regclass('public.migration_failure_must_rollback') AS name")).rows[0]?.name, null);
    assert.equal((await client.query('SELECT count(*)::int count FROM schema_migrations WHERE version=$1', [migration.name])).rows[0]?.count, 0);
  } finally { client.release(); }
});

test('Docker migration runner tambem faz rollback e deixa migration falha fora do historico', async () => {
  const client = await poolFor(disposableDatabases[0]!).connect();
  const migration = { name: '052_docker_controlled_failure.sql', number: 52, sql: 'CREATE TABLE docker_failure_must_rollback(id integer); SELECT 1 / 0;', checksum: '1'.repeat(64) };
  try {
    await assert.rejects(() => applyDockerMigration(client, migration), /zero/i);
    assert.equal((await client.query("SELECT to_regclass('public.docker_failure_must_rollback') AS name")).rows[0]?.name, null);
    assert.equal((await client.query('SELECT count(*)::int count FROM schema_migrations WHERE version=$1', [migration.name])).rows[0]?.count, 0);
  } finally { client.release(); }
});

test('imagem de migrations declara os arquivos 039-055 e o runner Docker exige sequencia ate 055', async () => {
  const dockerfile = await readFile('Dockerfile.migrations', 'utf8');
  const maintenanceDockerfile = await readFile('Dockerfile.maintenance', 'utf8');
  const productionCompose = await readFile('compose.prod.yaml', 'utf8');
    for (let version = 39; version <= 55; version += 1) {
    const prefix = String(version).padStart(3, '0');
    const migration = (await loadMigrations(version)).at(-1)!;
    if (version >= 39) assert.ok(dockerfile.includes(migration.name), `Dockerfile.migrations must copy ${migration.name}`);
    assert.ok(maintenanceDockerfile.includes('COPY database/migrations ./database/migrations'));
    assert.equal(migration.name.slice(0, 3), prefix);
  }
  assert.match(productionCompose, /prod-migrations:[\s\S]*?dockerfile: Dockerfile\.migrations[\s\S]*?--version=055[\s\S]*?--confirm-target=/);
});
