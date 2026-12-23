import { getTestDatabaseName } from '../src/config/test-database-guard.js';
import 'dotenv/config';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import test, { before, after } from 'node:test';
import ExcelJS from 'exceljs';
import * as XLSX from 'xlsx';
import { app } from '../src/app.js';
import { pool } from '../src/config/database.js';
import { reportData, exportMaintenanceExcelFromData, exportMaintenancePdfFromData } from '../src/services/manutencao-financeira-report.service.js';
import type { ManutencaoFilters } from '../src/services/manutencao-financeira.service.js';
import { analisarContabilidade, atribuirObraContabilidade, confirmarContabilidadeProntos } from '../src/services/contabilidade-import.service.js';
import { transferirLotacao } from '../src/services/lotacao.service.js';
import { hashPassword } from '../src/services/password.service.js';
import type { AuthenticatedRequestUser } from '../src/types/auth.js';

const tag = `UR${randomUUID().replaceAll('-', '').slice(0, 8)}`.toUpperCase();
const period = { data_inicio: '2029-06-01', data_fim: '2029-06-30' };
const works: string[] = [], fleets: string[] = [], employees: string[] = [], imports: string[] = [], drafts: string[] = [];
const actors: AuthenticatedRequestUser[] = [];
const password = 'Relatório local 2026!';
let prefix: string, importId: string, line = 1;
let orderNumber = 910000000 + Math.floor(Math.random() * 1000000);
type Entry = { value: number; work?: string | null; fleet?: string | null; nature?: string; status?: string; duplicate?: string; product?: string; movement?: string; marker?: string; date?: string };

async function entry(options: Entry) {
  await pool.query(`INSERT INTO lancamentos_contabeis(importacao_id,fingerprint,planilha_original,linha_original,dados_originais,data_conta,controle_original,valor_total,quantidade,subcentro_original,categoria_contabil,classificacao,frota_id,identificacao_frota,obra_id,despesa_compartilhada_status,decisao_duplicidade,produto_original,tipo_movimentacao_original,motivo_decisao,data_referencia_obra)
    VALUES($1,$2::text,'Teste',$3,'{}',$4,$2::text,$5,2,$6,'TESTE',$7,$8,'MANUAL',$9,$10,$11,$12,$13,$14,'2029-01-01')`,
  [importId, randomUUID().replaceAll('-', ''), ++line, options.date ?? '2029-06-10', options.value, options.fleet ? tag : 'FROTAS DIVERSAS', options.nature ?? 'PECAS_EXTERNAS', options.fleet ?? null, options.work ?? null, options.status ?? (options.fleet ? 'NAO_COMPARTILHADA' : 'APROVADA'), options.duplicate ?? null, options.product ?? 'Filtro de manutenção', options.movement ?? 'Saída', options.marker ?? null]);
}
async function order(work: string | null, value: number) {
  const id = (await pool.query(`INSERT INTO ordens_servico(numero_os,obra_id,frota_id,natureza_os,data_abertura,status) VALUES($1,$2,$3,'INTERNA','2029-06-10','ABERTA') RETURNING id`, [++orderNumber, work, fleets[0]])).rows[0].id;
  await pool.query("INSERT INTO produtos_os(ordem_servico_id,descricao,quantidade,unidade,valor_unitario) VALUES($1,'Material interno',1,'UN',$2)", [id, value]);
  return id as string;
}
const report = (filters: Partial<ManutencaoFilters> = {}) => reportData({ ...period, ...filters });
const effective = (data: Awaited<ReturnType<typeof report>>) => Number(data.totals.total_efetivo);

before(async () => {
  assert.equal((await pool.query('SELECT current_database() db')).rows[0].db, getTestDatabaseName());
  prefix = (await pool.query('INSERT INTO prefixos_frota(codigo,descricao) VALUES($1,$1) RETURNING id', [tag])).rows[0].id;
  for (let i = 0; i < 2; i++) {
    works.push((await pool.query("INSERT INTO obras(codigo,nome,status) VALUES($1,$1,'ATIVA') RETURNING id", [`${tag}${i}`])).rows[0].id);
    fleets.push((await pool.query('INSERT INTO frotas(prefixo_frota_id,numero,codigo,descricao) VALUES($1,$2,$3::text,$3::text) RETURNING id', [prefix, String(i + 1), `${tag}${i + 1}`])).rows[0].id);
  }
  for (const role of ['ADMIN', 'OPERADOR', 'GESTOR']) {
    const name = `${tag}${actors.length}`;
    const actor = (await pool.query("INSERT INTO usuarios(username,email,password_hash,role,status,must_change_password) VALUES($1,$2,$3,$4,'ATIVO',false) RETURNING *", [name, `${name}@example.invalid`, await hashPassword(password), role])).rows[0];
    actors.push({ ...actor, sessionId: 'test', tokenHash: 'test' });
  }
  importId = (await pool.query("INSERT INTO importacoes_contabeis(arquivo_nome,hash_arquivo,tamanho_bytes,periodo_inicio,periodo_fim) VALUES($1,$2,1,'2029-06-01','2029-06-30') RETURNING id", [tag, randomUUID().replaceAll('-', '').padEnd(64, '0')])).rows[0].id;
  imports.push(importId);
  await entry({ value: 100, work: works[0], fleet: fleets[0] });
  await entry({ value: 200, work: works[1], fleet: fleets[0] });
  await entry({ value: 30, fleet: fleets[0] });
  await entry({ value: 50, work: works[0], fleet: fleets[1], nature: 'SERVICOS_TERCEIRIZADOS' });
  await entry({ value: 40, work: works[0] });
  await entry({ value: 60, work: works[1] });
  await entry({ value: 3500, work: works[0], product: 'BIOAR ARLA 32 GRANEL', marker: 'REGRA_ARLA_2026_12' });
  await entry({ value: 900, work: works[0], status: 'AGUARDANDO_DECISAO' });
  await entry({ value: 800, work: works[0], status: 'DESCONSIDERADA' });
  await entry({ value: 700, work: works[0], duplicate: 'DESCONSIDERADA' });
  await entry({ value: 600, work: works[0], fleet: fleets[0], duplicate: 'DESCONSIDERADA' });
  await entry({ value: 500, work: works[0], product: 'BIOAR ARLA 32 GRANEL', movement: 'Transferência', marker: 'REGRA_ARLA_2026_12' });
  await entry({ value: 400, work: works[0], product: 'FRETE DE PEÇAS' });
  await entry({ value: 300, work: works[0], nature: 'PENDENTE' });
  await entry({ value: 777, work: works[0], fleet: fleets[0], date: '2029-07-01' });
  await entry({ value: 42, work: works[0], nature: 'SERVICOS_TERCEIRIZADOS', date: '2026-10-10' });
  const historical = (await pool.query("INSERT INTO ordens_servico(numero_os,obra_id,frota_id,natureza_os,data_abertura,status) VALUES($1,$2,$3,'TERCEIRO','2026-10-10','FINALIZADA') RETURNING id", [++orderNumber, works[0], fleets[0]])).rows[0].id;
  await pool.query("INSERT INTO servicos_os(ordem_servico_id,descricao,valor,classificacao_servico,classificacao_origem) VALUES($1,'Serviço histórico da obra',123,'TERCEIRO','MANUAL')", [historical]);
  const os = await order(works[0]!, 20);
  const movedProduct = (await pool.query("INSERT INTO produtos_os(ordem_servico_id,descricao,quantidade,unidade,valor_unitario) VALUES($1,'Produto reclassificado',1,'UN',999) RETURNING id", [os])).rows[0].id;
  const movedService = (await pool.query("INSERT INTO servicos_os(ordem_servico_id,descricao,valor,classificacao_servico,classificacao_origem) VALUES($1,'Produto convertido em serviço',999,'TERCEIRO','MANUAL') RETURNING id", [os])).rows[0].id;
  await pool.query("INSERT INTO ordens_servico_item_reclassificacoes(ordem_servico_id,produto_os_id,servico_os_id,descricao_original,quantidade_original,unidade_original,valor_unitario_original,valor_total_original,justificativa,usuario_nome) VALUES($1,$2,$3,'Produto reclassificado',1,'UN',999,999,'Reclassificação isolada para validação do relatório',$4)", [os, movedProduct, movedService, tag]);
  await order(works[1]!, 30);
  await order(null, 10);
  const service = (await pool.query("INSERT INTO servicos_os(ordem_servico_id,descricao,valor,classificacao_servico,classificacao_origem) VALUES($1,'Serviço interno informativo',500,'INTERNO','MANUAL') RETURNING id", [os])).rows[0].id;
  for (let i = 0; i < 2; i++) {
    const employee = (await pool.query('INSERT INTO funcionarios(nome,matricula) VALUES($1,$2) RETURNING id', [tag, `${tag}${i}`])).rows[0].id;
    employees.push(employee);
    await pool.query("INSERT INTO servicos_os_execucoes(ordem_servico_id,servico_os_id,funcionario_id,inicio,fim) VALUES($1,$2,$3,'2029-06-10 08:00','2029-06-10 09:00')", [os, service, employee]);
  }
});

test('relatório geral preserva fontes, exclusões, custo efetivo e mão de obra informativa', async () => {
  const data = await report();
  assert.equal(effective(data), 4040);
  assert.equal(Number(data.totals.mao_obra_interna), 500);
  assert.equal(Number(data.totals.total_gerencial), 4540);
  assert.equal(data.details.length, 11);
  assert.equal(data.byWork.reduce((sum, row) => sum + Number(row.total_efetivo), 0), 4040);
});
test('obra específica utiliza vínculo financeiro gravado e mantém data financeira', async () => {
  const data = await report({ obra_id: works[0] });
  assert.equal(effective(data), 3710);
  assert.ok(data.details.every(row => row.obra_id === works[0] && row.data === '2029-06-10'));
  assert.equal(data.filters.obra_label, `${tag}0 · ${tag}0`);
});
test('todas as obras inclui históricos sem vínculo e consulta exclusiva retorna somente esses registros', async () => {
  const data = await report({ sem_obra: true });
  assert.equal(effective(data), 40);
  assert.equal(data.details.length, 2);
  assert.ok(data.details.every(row => row.obra_id === null && row.obra_nome === null));
  assert.ok((await report()).byWork.some(row => row.obra_id === null));
});
test('frota com custos em duas obras respeita cada vínculo e aceita código ou id', async () => {
  assert.equal(effective(await report({ frota_id: fleets[0] })), 390);
  assert.equal(effective(await report({ frota_codigo: `${tag}1` })), 390);
  assert.equal(effective(await report({ frota_id: fleets[0], obra_id: works[0] })), 120);
  assert.equal(effective(await report({ frota_id: fleets[0], obra_id: works[1] })), 230);
});
test('natureza e combinação de obra, frota, natureza e período são independentes', async () => {
  assert.equal(effective(await report({ natureza: 'MATERIAIS_ALMOXARIFADO' })), 60);
  assert.equal(effective(await report({ natureza: 'SERVICOS_TERCEIRIZADOS' })), 50);
  assert.equal(effective(await report({ obra_id: works[0], frota_id: fleets[0], natureza: 'PECAS_EXTERNAS', data_inicio: '2029-06-10', data_fim: '2029-06-10' })), 100);
  assert.equal(effective(await report({ obra_id: works[0], data_inicio: '2029-07-01', data_fim: '2029-07-01' })), 777);
  assert.equal(effective(await report({ data_inicio: '2029-06-11' })), 0);
});
test('compartilhadas exclusivas contêm apenas aprovadas elegíveis e ARLA de saída', async () => {
  const data = await report({ despesas_compartilhadas: true });
  assert.equal(effective(data), 3600);
  assert.equal(data.sharedTotals.approvedValue, 3600);
  assert.equal(data.details.length, 3);
  assert.equal(data.shared.length, 3);
  assert.ok(data.details.every(row => row.frota_id === null));
  assert.ok(data.shared.every(row => row.quantidade === '2.000000'));
});
test('compartilhadas combinam obra, natureza, período e sem obra', async () => {
  assert.equal(effective(await report({ despesas_compartilhadas: true, obra_id: works[0], natureza: 'PECAS_EXTERNAS' })), 3540);
  assert.equal(effective(await report({ despesas_compartilhadas: true, obra_id: works[1] })), 60);
  assert.equal(effective(await report({ despesas_compartilhadas: true, natureza: 'SERVICOS_TERCEIRIZADOS' })), 0);
  assert.equal(effective(await report({ despesas_compartilhadas: true, sem_obra: true })), 0);
});
test('duplicidade desconsiderada permanece rastreável sem entrar nos totais informativos', async () => {
  const data = await report();
  assert.equal(data.sharedTotals.approvedValue, 3600);
  const duplicate = data.shared.find(row => row.decisao_duplicidade === 'DESCONSIDERADA');
  assert.equal(duplicate?.duplicidade_desconsiderada, true);
  assert.equal(duplicate?.fora_custo_manutencao, true);
});
test('serviços anteriores à transição usam a O.S. e não somam contabilidade compartilhada', async () => {
  const data = await report({ obra_id: works[0], data_inicio: '2026-10-01', data_fim: '2026-10-31' });
  assert.equal(effective(data), 123);
  assert.equal(data.details.length, 1);
  assert.equal(data.details[0]!.origem, 'OS');
  assert.equal(data.sharedTotals.approvedValue, 0);
  assert.equal(effective(await report({ obra_id: works[0], data_inicio: '2026-10-01', data_fim: '2026-10-31', despesas_compartilhadas: true })), 0);
});
test('reclassificações não reaparecem como material ao filtrar pela obra', async () => {
  const data = await report({ obra_id: works[0] });
  assert.equal(Number(data.totals.materiais_almoxarifado), 20);
  assert.ok(data.details.every(row => !String(row.descricao).includes('reclassificado')));
});
test('JOIN com múltiplas execuções não multiplica material nem mão de obra', async () => {
  const data = await report({ obra_id: works[0], frota_id: fleets[0] });
  assert.equal(data.details.filter(row => row.categoria === 'MAO_DE_OBRA_INTERNA').length, 1);
  assert.equal(Number(data.totals.mao_obra_interna), 500);
  assert.equal(Number(data.totals.materiais_almoxarifado), 20);
  const internal = await report({ natureza: 'MAO_DE_OBRA_INTERNA' });
  assert.equal(effective(internal), 0);
  assert.equal(Number(internal.totals.total_gerencial), 500);
});
test('transferência posterior não reatribui custos históricos da frota', async () => {
  const before = await report({ frota_id: fleets[0] });
  await transferirLotacao({ frota_id: fleets[0], obra_id: works[1], data_efetiva: '2029-08-01', data_observada: '2029-08-01', justificativa: 'Transferência posterior ao custo' }, actors[0]);
  const after = await report({ frota_id: fleets[0] });
  assert.deepEqual(after.details, before.details);
  assert.deepEqual(after.totals, before.totals);
});
test('filtros contraditórios e entradas inválidas retornam erro de validação', async () => {
  for (const filters of [{ obra_id: 'inválido' }, { obra_id: works[0], sem_obra: true }, { despesas_compartilhadas: true, frota_id: fleets[0] }, { data_fim: '2029-05-01' }, { data_inicio: '2029-02-30' }]) {
    await assert.rejects(() => report(filters), (error: any) => error.statusCode === 400);
  }
});
test('ranking reconcilia somente peças e materiais com o detalhamento financeiro elegível', async () => {
  const data = await report();
  assert.equal(data.parts.custo_total_elegivel, '3990.00');
  assert.equal(data.parts.ocorrencias_elegiveis, 9);
  assert.equal(data.parts.itens.reduce((sum, item) => sum + Number(item.custo_total), 0), 3990);
  assert.ok(data.details.every(row => typeof row.registro_origem_id === 'string'));
  assert.ok(data.parts.itens.every(item => !String(item.descricao).includes('reclassificado')));
});
test('ranking aplica obra, frota, natureza, período, pesquisa e unidade em conjunto', async () => {
  const data = await reportData({ ...period, obra_id: works[0], frota_id: fleets[0], natureza: 'MATERIAIS_ALMOXARIFADO', data_inicio: '2029-06-10', data_fim: '2029-06-10' }, { modo: 'consumo', unidade: 'UN', busca: 'Material interno' });
  assert.equal(data.parts.itens.length, 1);
  assert.equal(data.parts.itens[0]!.quantidade_consumida, '1');
  assert.equal(data.parts.itens[0]!.ocorrencias, 1);
  assert.equal(data.parts.custo_total_elegivel, '20.00');
  assert.equal((await report({ sem_obra: true })).parts.custo_total_elegivel, '40.00');
  assert.equal((await report({ frota_id: fleets[0] })).parts.custo_total_elegivel, '390.00');
  assert.equal((await report({ natureza: 'SERVICOS_TERCEIRIZADOS' })).parts.estado, 'NATUREZA_INCOMPATIVEL');
});
test('consumo de material cadastrado não é multiplicado por execuções nem inclui unidade contábil ausente', async () => {
  const data = await reportData(period, { modo: 'consumo', unidade: 'UN' });
  assert.equal(data.parts.itens.length, 1);
  assert.equal(data.parts.itens[0]!.quantidade_consumida, '3');
  assert.equal(data.parts.itens[0]!.custo_total, '60.00');
  assert.equal(data.parts.itens[0]!.ocorrencias, 3);
  assert.equal(data.parts.ocorrencias_sem_unidade, 6);
  const external = await reportData({ ...period, natureza: 'PECAS_EXTERNAS' }, { modo: 'consumo' });
  assert.equal(external.parts.estado, 'SEM_CONSUMO_CONFIAVEL');
  assert.equal(external.parts.custo_total_elegivel, '3930.00');
});
test('unidade e quantidade inferidas na importação de O.S. não são promovidas a consumo confirmado', async () => {
  const os = (await pool.query("INSERT INTO ordens_servico(numero_os,obra_id,frota_id,natureza_os,data_abertura,status) VALUES($1,$2,$3,'INTERNA','2029-10-10','FINALIZADA') RETURNING id", [++orderNumber, works[0], fleets[0]])).rows[0].id;
  await pool.query("INSERT INTO produtos_os(ordem_servico_id,descricao,quantidade,unidade,valor_unitario,origem_linha,codigo_poli) VALUES($1,'Material importado',1,'UN',25,2,'123')", [os]);
  const data = await reportData({ data_inicio: '2029-10-01', data_fim: '2029-10-31', obra_id: works[0] }, { modo: 'consumo' });
  assert.equal(data.parts.custo_total_elegivel, '25.00');
  assert.equal(data.parts.estado, 'SEM_CONSUMO_CONFIAVEL');
  assert.equal(data.parts.ocorrencias_sem_quantidade, 1);
  assert.equal(data.details[0]!.codigo_produto, '123');
  assert.equal(data.details[0]!.unidade, 'UN');
  assert.equal(data.details[0]!.unidade_confiavel, false);
});
test('Excel e PDF recebem o mesmo modelo, filtros, obra e total do relatório', async () => {
  const data = await report({ obra_id: works[0], despesas_compartilhadas: true });
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(await exportMaintenanceExcelFromData(data));
  const overview = book.getWorksheet('Resumo por Frota')!;
  const total = overview.getRows(1, overview.rowCount)!.find(row => row.getCell(1).value === 'TOTAL')!;
  assert.equal(total.getCell(8).value, effective(data));
  const details = book.getWorksheet('Lançamentos Detalhados')!;
  const rows = details.getRows(1, details.rowCount)!.filter(row => row.getCell(7).value === 'CONTABILIDADE');
  assert.equal(rows.reduce((sum, row) => sum + Number(row.getCell(10).value), 0), effective(data));
  assert.ok(rows.every(row => row.getCell(11).value === `${tag}0 — ${tag}0`));
  const shared = book.getWorksheet('Despesas Compartilhadas')!;
  assert.ok(shared.getRows(1, shared.rowCount)!.some(row => row.getCell(11).value === 2 && row.getCell(12).value === `${tag}0 — ${tag}0`));
  const pdf = await exportMaintenancePdfFromData(data);
  assert.equal(pdf.subarray(0, 4).toString(), '%PDF');
});
test('HTTP exige autenticação, mantém leitura dos três perfis e protege decisões financeiras', async () => {
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address() as { port: number };
  const base = `http://127.0.0.1:${address.port}`;
  const params = new URLSearchParams({ ...period, obra_id: works[0]!, despesas_compartilhadas: 'true' });
  try {
    assert.equal((await fetch(`${base}/manutencao-financeira/relatorio?${params}`)).status, 401);
    for (const actor of actors) {
      const login = await fetch(`${base}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json', origin: 'http://localhost:5173' }, body: JSON.stringify({ username: actor.username, password }) });
      assert.equal(login.status, 200);
      const cookie = login.headers.get('set-cookie')!.split(';')[0]!;
      const headers = { cookie, origin: 'http://localhost:5173' };
      const screen = await fetch(`${base}/manutencao-financeira/relatorio?${params}`, { headers });
      assert.equal(screen.status, 200);
      assert.equal(Number((await screen.json()).totals.total_efetivo), 3540);
      for (const endpoint of ['totais', 'por-frota', 'detalhes', 'despesas-compartilhadas', 'ranking-pecas', 'exportar.xlsx', 'exportar.pdf']) {
        assert.equal((await fetch(`${base}/manutencao-financeira/${endpoint}?${params}`, { headers })).status, 200, `${actor.role}: ${endpoint}`);
      }
      assert.equal((await fetch(`${base}/manutencao-financeira/relatorio?${params}&sem_obra=sim`, { headers })).status, 400);
      const ranking = await fetch(`${base}/manutencao-financeira/ranking-pecas?${params}&pecas_busca=ARLA`, { headers });
      assert.equal(ranking.status, 200);
      const rankingBody = await ranking.json();
      assert.equal(rankingBody.itens.length, 1);
      assert.equal(rankingBody.itens[0].custo_total, '3500.00');
      const exported = await fetch(`${base}/manutencao-financeira/exportar.xlsx?${params}&incluir_pecas=true&pecas_busca=ARLA`, { headers });
      assert.equal(exported.status, 200);
      const workbook = new ExcelJS.Workbook(); await workbook.xlsx.load(Buffer.from(await exported.arrayBuffer()));
      const sheet = workbook.getWorksheet('Análise de Peças')!;
      const header = sheet.getRows(1, sheet.rowCount)!.find(row => row.getCell(1).value === 'Código')!.number;
      assert.equal(sheet.getCell(header + 1, 7).value, Number(rankingBody.itens[0].custo_total));
      assert.equal((await fetch(`${base}/manutencao-financeira/ranking-pecas?${params}&pecas_limite=1000`, { headers })).status, 400);
      if (actor.role !== 'ADMIN') assert.equal((await fetch(`${base}/manutencao-financeira/salarios-base`, { method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: '{}' })).status, 403);
    }
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});
test('importação parcial aparece uma única vez e apenas após confirmar cada parcela', async () => {
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([
    ['Controle', 'Data Conta', 'Total', 'SubCentro', 'Tipo Movimentacao', 'Plano de Contas', 'Produto'],
    [randomUUID(), '2029-09-10', '10,00', `${tag}1`, 'Saída', 'CUSTO PECAS / OFICINA', 'Filtro parcial A'],
    [randomUUID(), '2029-09-10', '20,00', `${tag}2`, 'Saída', 'CUSTO PECAS / OFICINA', 'Filtro parcial B'],
  ]), 'Relatorio');
  const preview = await analisarContabilidade(XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }), `${tag}-partial.xlsx`, { inicio: '2029-09-01', fim: '2029-09-30' }, actors[1]);
  drafts.push(preview.token);
  await atribuirObraContabilidade(preview.token, { linhas_originais: [2], obra_id: works[0] }, actors[1]);
  const first = await confirmarContabilidadeProntos(preview.token, actors[1]);
  imports.push(first.importacao_id!);
  const filters = { data_inicio: '2029-09-01', data_fim: '2029-09-30' };
  assert.equal(effective(await report(filters)), 10);
  assert.equal((await report(filters)).parts.custo_total_elegivel, '10.00');
  assert.equal(effective(await report({ ...filters, obra_id: works[1] })), 0);
  await atribuirObraContabilidade(preview.token, { linhas_originais: [3], obra_id: works[1] }, actors[1]);
  await confirmarContabilidadeProntos(preview.token, actors[1]);
  assert.equal(effective(await report(filters)), 30);
  assert.equal((await report(filters)).details.length, 2);
  const ranking = (await report(filters)).parts;
  assert.equal(ranking.custo_total_elegivel, '30.00');
  assert.equal(ranking.ocorrencias_elegiveis, 2);
});

test('internal service details include direct executions without multiplying service value', async () => {
  const data = await report({ obra_id: works[0], frota_id: fleets[0], natureza: 'MAO_DE_OBRA_INTERNA' });
  const row = data.details.find(item => item.categoria === 'MAO_DE_OBRA_INTERNA')!;
  const executions = row.execucoes as Array<{ duracao_minutos: number; status_horario: string }>;
  assert.equal(row.valor, '500.00');
  assert.equal(executions.length, 2);
  assert.deepEqual(executions.map(item => item.duracao_minutos), [60, 60]);
  assert.ok(executions.every(item => item.status_horario === 'VALIDO'));
});

after(async () => {
  await pool.query('DELETE FROM lancamentos_contabeis_revisoes WHERE importacao_id=ANY($1::uuid[])', [imports]);
  await pool.query('DELETE FROM lancamentos_contabeis WHERE importacao_id=ANY($1::uuid[])', [imports]);
  await pool.query('DELETE FROM importacoes_contabeis WHERE id=ANY($1::uuid[])', [imports]);
  await pool.query('DELETE FROM previas_contabeis WHERE token=ANY($1::text[])', [drafts]);
  await pool.query('DELETE FROM ordens_servico_item_reclassificacoes WHERE ordem_servico_id IN (SELECT id FROM ordens_servico WHERE frota_id=ANY($1::uuid[]))', [fleets]);
  await pool.query('DELETE FROM ordens_servico WHERE frota_id=ANY($1::uuid[])', [fleets]);
  await pool.query('DELETE FROM funcionarios WHERE id=ANY($1::uuid[])', [employees]);
  await pool.query('DELETE FROM frotas_lotacoes WHERE frota_id=ANY($1::uuid[])', [fleets]);
  await pool.query('DELETE FROM frotas WHERE id=ANY($1::uuid[])', [fleets]);
  if (prefix) await pool.query('DELETE FROM prefixos_frota WHERE id=$1', [prefix]);
  await pool.query('DELETE FROM obras WHERE id=ANY($1::uuid[])', [works]);
  for (const actor of actors) {
    await pool.query('DELETE FROM auditoria WHERE usuario_id=$1', [actor.id]);
    await pool.query('DELETE FROM sessoes WHERE usuario_id=$1', [actor.id]);
    await pool.query('DELETE FROM usuarios WHERE id=$1', [actor.id]);
  }
  await pool.end();
});
