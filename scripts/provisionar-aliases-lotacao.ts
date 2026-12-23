import 'dotenv/config';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { pool } from '../src/config/database.js';
import { normalizeSearchText } from '../src/utils/text.js';
import { recordAudit } from '../src/services/audit.service.js';
import { authorized } from './aliases-lotacao-autorizados.js';

type Mode = 'preview' | 'apply';
type Work = { id: string; codigo: string; nome: string; status: string };
type ExistingAlias = { id: string; obra_id: string; nome_original: string; nome_normalizado: string; ativo: boolean };

const allowedDatabases = new Set(['oficina', 'osgestor_prod', 'oficina_teste_fase051']);
const disposableDatabase = /^osgestor_test_[a-f0-9]{16}$/;
const aliasOrigin = 'LOTACAO_AUTORIZADO_054';

function argument(name: string): string | undefined {
  return process.argv.find(value => value.startsWith(`--${name}=`))?.slice(name.length + 3);
}

function usage(): never {
  throw new Error('Use exatamente --preview ou --apply, com --database=NOME; --apply exige --confirm-target=NOME.');
}

function parseMode(): Mode {
  const preview = process.argv.includes('--preview');
  const apply = process.argv.includes('--apply');
  if (preview === apply) usage();
  return apply ? 'apply' : 'preview';
}

function validateTarget(mode: Mode, database: string): void {
  if (!database || (!allowedDatabases.has(database) && !disposableDatabase.test(database))) throw new Error(`Banco alvo não autorizado: ${database || '(ausente)'}.`);
  if (process.env.DB_NAME?.trim() !== database) throw new Error('DB_NAME diverge do banco alvo informado.');
  if (mode === 'apply' && argument('confirm-target') !== database) throw new Error('O modo --apply exige --confirm-target com o mesmo nome do banco alvo.');
  if (mode === 'apply' && !process.env.LOTACAO_ALIAS_ADMIN_ID?.trim()) throw new Error('Informe LOTACAO_ALIAS_ADMIN_ID de um ADMIN ativo para auditar a aplicação.');
}

function normalize(value: string): string { return normalizeSearchText(value); }

async function migration054Applied(client: { query: typeof pool.query }): Promise<void> {
  const table = (await client.query<{ name: string | null }>("SELECT to_regclass('public.lotacao_obra_aliases') name")).rows[0]?.name;
  if (!table) throw new Error('Migration 054 não aplicada: lotacao_obra_aliases não existe.');
  const migrationTable = (await client.query<{ name: string | null }>("SELECT to_regclass('public.schema_migrations') name")).rows[0]?.name;
  if (!migrationTable) throw new Error('schema_migrations não existe; aplique a migration 054 pelo executor oficial.');
  const applied = await client.query<{ checksum_sha256: string }>("SELECT checksum_sha256 FROM schema_migrations WHERE version='054_aliases_lotacao.sql' AND file_name='054_aliases_lotacao.sql'");
  const expectedChecksum = createHash('sha256').update(readFileSync(path.resolve(process.cwd(), 'database', 'migrations', '054_aliases_lotacao.sql'))).digest('hex');
  if (!applied.rowCount) throw new Error('Migration 054 não está registrada como aplicada; nenhuma associação será processada.');
  if (applied.rows[0]?.checksum_sha256.trim() !== expectedChecksum) throw new Error('Checksum da migration 054 diverge do SQL local; nenhuma associação será processada.');
}

async function loadActor(client: { query: typeof pool.query }): Promise<Record<string, unknown>> {
  const id = process.env.LOTACAO_ALIAS_ADMIN_ID!.trim();
  const actor = (await client.query("SELECT id,username,email,role,status,must_change_password FROM usuarios WHERE id=$1 AND role='ADMIN' AND status='ATIVO'", [id])).rows[0];
  if (!actor) throw new Error('LOTACAO_ALIAS_ADMIN_ID não identifica um ADMIN ativo no banco alvo.');
  return { ...actor, sessionId: 'provisionamento-aliases-054', tokenHash: 'provisionamento-aliases-054' };
}

async function inspect(client: { query: typeof pool.query }, lockRows: boolean) {
  const normalizedNames = authorized.map(([name]) => normalize(name));
  if (new Set(normalizedNames).size !== authorized.length) throw new Error('A lista autorizada contém nomes normalizados duplicados.');
  const codes = authorized.map(([, code]) => code);
  const expectedByCode = new Map<string, string>();
  for (const [, code, expectedName] of authorized) {
    const prior = expectedByCode.get(code);
    if (prior && normalize(prior) !== normalize(expectedName)) throw new Error(`A lista autorizada contém o código ${code} com nomes esperados diferentes.`);
    expectedByCode.set(code, expectedName);
  }

  const works = (await client.query<Work>(`SELECT id,codigo,nome,status FROM obras WHERE codigo=ANY($1::text[])${lockRows ? ' FOR SHARE' : ''}`, [codes])).rows;
  const byCode = new Map(works.map(work => [work.codigo, work]));
  const activeAliases = (await client.query<ExistingAlias>(`SELECT id,obra_id,nome_original,nome_normalizado,ativo FROM lotacao_obra_aliases WHERE ativo AND nome_normalizado=ANY($1::text[])${lockRows ? ' FOR SHARE' : ''}`, [normalizedNames])).rows;
  const aliasesByName = new Map(activeAliases.map(alias => [alias.nome_normalizado, alias]));
  const conflicts: string[] = [];
  const entries = authorized.map(([nome, codigo, expectedName]) => {
    const work = byCode.get(codigo);
    if (!work) conflicts.push(`${codigo}: obra inexistente`);
    else if (work.status !== 'ATIVA') conflicts.push(`${codigo}: obra inativa (${work.status})`);
    else if (normalize(work.nome) !== normalize(expectedName)) conflicts.push(`${codigo}: nome divergente; esperado ${expectedName}, encontrado ${work.nome}`);
    const alias = aliasesByName.get(normalize(nome));
    if (alias && work && alias.obra_id !== work.id) conflicts.push(`${codigo}/${nome}: alias ativo aponta para outra obra`);
    const duplicateWorkName = work && works.some(other => other.id !== work.id && [other.codigo, other.nome].some(value => normalize(value) === normalize(nome)));
    if (duplicateWorkName) conflicts.push(`${codigo}/${nome}: nome coincide com outra obra cadastrada`);
    return { nome, codigo, expectedName, work, alias, state: alias && work && alias.obra_id === work.id ? 'EXISTENTE' : 'CRIAR' as const };
  });
  const externalConflicts = (await client.query<{ identificador_normalizado: string; obra_id: string }>("SELECT identificador_normalizado,obra_id FROM obra_identificadores_externos WHERE origem='VEGA' AND identificador_normalizado=ANY($1::text[])", [normalizedNames])).rows;
  for (const row of externalConflicts) {
    const entry = entries.find(item => normalize(item.nome) === row.identificador_normalizado);
    if (entry?.work && row.obra_id !== entry.work.id) conflicts.push(`${entry.codigo}/${entry.nome}: identificador VEGA aponta para outra obra`);
  }
  return { entries, conflicts };
}

async function main(): Promise<void> {
  const mode = parseMode();
  const database = argument('database') ?? '';
  validateTarget(mode, database);
  const client = await pool.connect();
  try {
    const current = (await client.query<{ db: string }>('SELECT current_database() db')).rows[0]?.db;
    if (current !== database) throw new Error(`Banco conectado divergente: ${current ?? '(desconhecido)'}.`);
    await client.query('BEGIN');
    if (mode === 'preview') await client.query('SET TRANSACTION READ ONLY');
    if (mode === 'apply') await client.query("SELECT pg_advisory_xact_lock(hashtext('osgestor-lotacao-aliases'))");
    await migration054Applied(client);
    const result = await inspect(client, mode === 'apply');
    if (result.conflicts.length) throw new Error(`Validação cancelada; nenhuma associação foi aplicada:\n${result.conflicts.join('\n')}`);
    if (mode === 'preview') {
      await client.query('ROLLBACK');
      console.log(JSON.stringify({ mode, database, autorizadas: result.entries.length, criar: result.entries.filter(entry => entry.state === 'CRIAR').map(entry => ({ codigo: entry.codigo, nome: entry.nome, obra_id: entry.work?.id })), existentes: result.entries.filter(entry => entry.state === 'EXISTENTE').length, conflitos: [] }, null, 2));
      return;
    }
    const actor = await loadActor(client);
    const created: Array<{ id: string; codigo: string; nome: string; obra_id: string }> = [];
    for (const entry of result.entries.filter(item => item.state === 'CRIAR')) {
      const inserted = (await client.query<{ id: string }>('INSERT INTO lotacao_obra_aliases(obra_id,nome_original,nome_normalizado,ativo) VALUES($1,$2,$3,true) RETURNING id', [entry.work!.id, entry.nome, normalize(entry.nome)])).rows[0]!;
      await recordAudit({ actor: actor as never, acao: 'CRIAR', modulo: 'LOTACAO', entidade: 'lotacao_obra_alias', entidadeId: inserted.id, dadosPosteriores: { id: inserted.id, obra_id: entry.work!.id, obra_codigo: entry.codigo, obra_nome: entry.work!.nome, nome_original: entry.nome, nome_normalizado: normalize(entry.nome), origem: aliasOrigin } }, client);
      created.push({ id: inserted.id, codigo: entry.codigo, nome: entry.nome, obra_id: entry.work!.id });
    }
    await client.query('COMMIT');
    console.log(JSON.stringify({ mode, database, autorizadas: result.entries.length, criadas: created, existentes: result.entries.length - created.length, conflitos: [] }, null, 2));
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally { client.release(); await pool.end(); }
}

if (process.argv[1] && import.meta.url === new URL(`file://${path.resolve(process.argv[1]).replace(/\\/g, '/')}`).href) {
  void main().catch(error => { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; });
}
