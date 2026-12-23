import 'dotenv/config';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { Pool, type PoolClient } from 'pg';

export const allowedVersions = new Map([
  ['039', '039_os_manutencao_sem_obra.sql'],
  ['040', '040_importacoes_contabeis.sql'],
  ['041', '041_salarios_base_oficina.sql'],
  ['042', '042_contabilidade_despesas_compartilhadas.sql'],
  ['043', '043_contabilidade_periodos_e_sobreposicao.sql'],
  ['044', '044_revisao_importacao_contabil.sql'],
  ['045', '045_decisao_duplicidade_contabil.sql'],
  ['046', '046_contabilidade_vinculo_obra.sql'],
  ['047', '047_contabilidade_permitir_periodos_sobrepostos.sql'],
  ['048', '048_contabilidade_assinatura_conteudo.sql'],
  ['049', '049_contabilidade_previas_persistentes.sql'],
  ['050', '050_contabilidade_evidencia_obra.sql'],
  ['051', '051_historico_lotacao.sql'],
  ['052', '052_contabilidade_identidade_ocorrencia.sql'],
  ['053', '053_execucoes_os_incompletas.sql'],
  ['054', '054_aliases_lotacao.sql'],
  ['055', '055_cancelamento_previas_lotacao.sql'],
]);
const allowedDatabases = new Set(['oficina', 'oficina_teste_fase051', 'osgestor_prod', 'osgestor_docker_test']);

export function validateArguments(args: { mode: string; database?: string; version?: string; confirmedTarget?: string; configuredDatabase?: string }) {
  if (!['preview', 'apply'].includes(args.mode)) throw new Error('Use exatamente um modo: --preview ou --apply.');
  if (!args.database) throw new Error('Informe explicitamente --database=NOME.');
  if (!allowedDatabases.has(args.database)) throw new Error(`Banco alvo não autorizado: ${args.database}.`);
  if (!args.version || !allowedVersions.has(args.version)) throw new Error('Informe --version entre 039 e 055.');
  if (args.mode === 'apply' && args.confirmedTarget !== args.database) throw new Error('O modo --apply exige --confirm-target com o mesmo nome do banco alvo.');
  if (args.configuredDatabase && args.configuredDatabase !== args.database) throw new Error('DB_NAME diverge do banco alvo informado.');
  return allowedVersions.get(args.version)!;
}

export function validateControlColumns(columns: string[]): void {
  const required = ['version', 'file_name', 'checksum_sha256', 'applied_at', 'applied_by'];
  if (!required.every(column => columns.includes(column))) throw new Error(`schema_migrations incompatível; colunas encontradas: ${columns.join(', ')}`);
}

export function validateAppliedChecksum(existing: { version: string; file_name: string; checksum_sha256: string }, fileName: string, checksum: string): void {
  if (existing.version !== fileName || existing.file_name !== fileName) throw new Error(`Registro de migration incompatível para ${fileName}.`);
  if (existing.checksum_sha256.trim() !== checksum) throw new Error(`Checksum incompatível para ${fileName}: o SQL local diverge do SQL registrado.`);
}

export function migrationChecksum(sql: string): string { return createHash('sha256').update(sql).digest('hex'); }
export function stripTransactionWrapper(sql: string): string { return sql.replace(/^\s*BEGIN;\s*/i, '').replace(/\s*COMMIT;\s*$/i, ''); }

export async function applyMigration(client: Pick<PoolClient, 'query'>, fileName: string, sql: string): Promise<void> {
  await client.query('BEGIN');
  try {
    await client.query(stripTransactionWrapper(sql));
    const checksum = migrationChecksum(sql);
    await client.query('INSERT INTO schema_migrations(version,file_name,checksum_sha256,applied_at,applied_by) VALUES($1,$2,$3,now(),current_user)', [fileName, fileName, checksum]);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}

export type AppliedMigration = { version: string; file_name: string; checksum_sha256: string };

export function planMigrationsThrough(target: string, applied: AppliedMigration[]) {
  const versions = [...allowedVersions].filter(([version]) => version <= target);
  if (!allowedVersions.has(target)) throw new Error(`Versão alvo inválida: ${target}.`);
  const appliedByVersion = new Map(applied.map(row => [row.version, row]));
  const knownNames = new Set(versions.map(([, name]) => name));
  const unknownApplied = applied.filter(row => row.version >= '039' && row.version <= target && !knownNames.has(row.version));
  if (unknownApplied.length) throw new Error(`Histórico de migrations contém versões desconhecidas: ${unknownApplied.map(row => row.version).join(', ')}.`);

  const pending: Array<[string, string]> = [];
  let gap = false;
  for (const [version, fileName] of versions) {
    const record = appliedByVersion.get(fileName);
    if (!record) {
      gap = true;
      pending.push([version, fileName]);
      continue;
    }
    if (record.file_name !== fileName) throw new Error(`Registro de migration incompatível para ${fileName}.`);
    if (gap) throw new Error(`Histórico de migrations fora de sequência antes de ${fileName}.`);
  }
  return pending;
}

export async function applyMigrationsThrough(client: PoolClient, target: string, preview = false) {
  if (!allowedVersions.has(target)) throw new Error(`Invalid migration target version: ${target}.`);
  const files = [...allowedVersions].filter(([version]) => version <= target).map(([version, fileName]) => {
    const sql = readFileSync(path.resolve(process.cwd(), 'database', 'migrations', fileName), 'utf8');
    return { version, fileName, sql, checksum: migrationChecksum(sql) };
  });
  const existing = await client.query<AppliedMigration>('SELECT version,file_name,checksum_sha256 FROM schema_migrations WHERE version = ANY($1::text[])', [files.map(file => file.fileName)]);
  for (const row of existing.rows) {
    const file = files.find(candidate => candidate.fileName === row.version);
    if (!file) throw new Error(`Registro de migration desconhecido: ${row.version}.`);
    validateAppliedChecksum(row, file.fileName, file.checksum);
  }
  const pending = planMigrationsThrough(target, existing.rows);
  const byName = new Map(files.map(file => [file.fileName, file]));
  if (!preview) for (const [, fileName] of pending) {
    const file = byName.get(fileName)!;
    await applyMigration(client, file.fileName, file.sql);
  }
  const pendingNames = new Set(pending.map(([, fileName]) => fileName));
  return {
    pending: pending.map(([, fileName]) => fileName),
    applied: preview ? [] : pending.map(([, fileName]) => fileName),
    skipped: files.filter(file => !pendingNames.has(file.fileName)).map(file => file.fileName),
  };
}

const argument = (name: string): string | undefined => process.argv.find(value => value.startsWith(`--${name}=`))?.slice(name.length + 3);
async function main(): Promise<void> {
  const preview = process.argv.includes('--preview');
  const apply = process.argv.includes('--apply');
  const database = argument('database');
  const version = argument('version');
  validateArguments({ mode: preview === apply ? 'invalid' : preview ? 'preview' : 'apply', database, version, confirmedTarget: argument('confirm-target'), configuredDatabase: process.env.DB_NAME });
  const pool = new Pool({ host: process.env.DB_HOST ?? 'localhost', port: Number(process.env.DB_PORT ?? 5432), database, user: process.env.DB_USER ?? 'postgres', password: process.env.DB_PASSWORD ?? '' });
  try {
    const client = await pool.connect();
    try {
      await client.query("SELECT pg_advisory_lock(hashtextextended('osgestor:migrations', 0))");
      const current = await client.query<{ current_database: string }>('SELECT current_database()');
      if (current.rows[0]?.current_database !== database) throw new Error('O banco conectado não corresponde ao alvo solicitado.');
      const tableExists = (await client.query<{ name: string | null }>("SELECT to_regclass('public.schema_migrations') AS name")).rows[0]?.name !== null;
      if (!tableExists) throw new Error('schema_migrations não existe; o executor não cria nem altera sua estrutura.');
      const columns = (await client.query<{ column_name: string }>("SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name='schema_migrations' ORDER BY ordinal_position")).rows.map(row => row.column_name);
      validateControlColumns(columns);
      const result = await applyMigrationsThrough(client, version!, preview);
      console.log(JSON.stringify({ mode: preview ? 'preview' : 'apply', database, target: version, status: result.pending.length ? 'complete' : 'already_applied', applied: result.applied, pending: preview ? result.pending : [] }, null, 2));
    } finally {
      await client.query("SELECT pg_advisory_unlock(hashtextextended('osgestor:migrations', 0))").catch(() => undefined);
      client.release();
    }
  } finally { await pool.end(); }
}

if (process.argv[1] && import.meta.url === new URL(`file://${path.resolve(process.argv[1]).replace(/\\/g, '/')}`).href) {
  void main().catch(error => { console.error(error); process.exitCode = 1; });
}
