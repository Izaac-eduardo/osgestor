import 'dotenv/config';
import path from 'node:path';
import { pool } from '../src/config/database.js';
import { normalizeSearchText } from '../src/utils/text.js';
import { salvarAliasLotacao } from '../src/services/lotacao-aliases.service.js';

// Applies only to disposable local databases. Always checks both code and name.
export const authorized = [
  ['JARDIM CANADA','OBR015','JARDIM CANADÁ'],
  ['PALMITOPOLIS','OBR035','PALMITÓPOLIS'],
  ['MANUTENCAO ELETRICA','OBR081','MANUTENÇÃO ELETRICA'],
  ['DER CASCALHAMENTO ENTRE LUIZIANA A MAMBORE','OBR087','CASCALHO LUIZIANA'],
  ['ENGENHEIRO BELTRÃO CT 052/2026 - ESTRADA VAI QUEM QUER SAM 79 PARANÁ CIDADE','OBR076','ESTRADA VAI QUEM QUER'],
  ['ENGENHEIRO BELTRÃO CT 335/2025 - IMPLANTAÇÃO SAM 73 PARANÁ CIDADE','OBR075','IMPLANTAÇÃO SAM 73 PARANÁ CIDADE'],
  ['EPR 5 PARTICIPACOES S.A. CT 013/2026 - TERRAPLENO','OBR000','EPR'],
  ['ESTRADA AGUA DA CAMPINA - CONTRATO 91-2026','OBR080','ESTRADA AGUA DA CAMPINA'],
  ['IMPLANTAÇÃO ESTRADA SÃO PEDRO','OBR079','ESTRADA SÃO PEDRO'],
  ['MAMBORE CT 006/2026 - CONSÓRCIO ESTRADA GUARANI','OBR022','GUARANI'],
  ['MAMBORE CT 046/2026 - ESTRADA CANJARANA SAM 54 PARANÁ CIDADE','OBR073','ESTRADA DO CANJARANA'],
  ['RECAPE DISTRITO DE ÁGUA FRIA (IRETAMA)','OBR064','RECAPE AGUA FRIA IRETAMA'],
  ['SANCHES TRIPOLONI VIA CAMPO','OBR094','TRIPOLONI'],
  ['FABRICA DE ARTEFATOS','OBR019','TUBOS'],
  ['FIRCON','OBR021','DESCONHECIDA'],
  ['HAO','OBR021','DESCONHECIDA'],
  ['MOBILIZAÇÃO/ BRITAGEM','OBR043','MOBILIZAÇÃO'],
] as const;

async function main() {
  const database = process.env.DB_NAME ?? '';
  if (!/^osgestor_test_[a-f0-9]{16}$/.test(database) || !['localhost','127.0.0.1','::1'].includes(process.env.DB_HOST ?? 'localhost')) throw new Error('Execução permitida somente em banco local descartável osgestor_test_.');
  const current = (await pool.query<{db:string}>('SELECT current_database() db')).rows[0]?.db;
  if (current !== database) throw new Error('Banco conectado divergente.');
  const actorId = process.env.LOTACAO_ALIAS_ADMIN_ID ?? '';
  const actor = (await pool.query("SELECT * FROM usuarios WHERE id=$1 AND role='ADMIN' AND status='ATIVO'", [actorId])).rows[0];
  if (!actor) throw new Error('Informe LOTACAO_ALIAS_ADMIN_ID de um ADMIN ativo no banco descartável.');
  for (const [name, code, expected] of authorized) {
    const work = (await pool.query<{id:string;nome:string;status:string}>('SELECT id,nome,status FROM obras WHERE codigo=$1', [code])).rows[0];
    if (!work || work.status !== 'ATIVA' || normalizeSearchText(work.nome) !== normalizeSearchText(expected)) { console.log(`IGNORADO ${code} ${expected}: obra ausente, inativa ou nome divergente`); continue; }
    const alias = (await pool.query<{obra_id:string}>('SELECT obra_id FROM lotacao_obra_aliases WHERE nome_normalizado=$1 AND ativo', [normalizeSearchText(name)])).rows[0];
    if (alias) { console.log(`${alias.obra_id === work.id ? 'EXISTENTE' : 'CONFLITO'} ${code} ${name}`); continue; }
    await salvarAliasLotacao({ nome_original:name, obra_id:work.id }, actor);
    console.log(`CRIADO ${code} ${name}`);
  }
}
if (process.argv[1] && import.meta.url === new URL(`file://${path.resolve(process.argv[1]).replace(/\\/g, '/')}`).href) {
  void main().catch(error => { console.error(error instanceof Error ? error.message : error); process.exitCode=1; }).finally(() => pool.end());
}
