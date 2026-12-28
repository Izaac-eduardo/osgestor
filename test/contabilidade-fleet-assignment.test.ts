import { atribuirFrotaContabilidade } from './helpers/contabilidade-work-fixture.js';
import { analisarContabilidade, cleanupWorkFixture } from './helpers/contabilidade-work-fixture.js';
import 'dotenv/config'
import assert from 'node:assert/strict'
import test, { after, before } from 'node:test'
import { randomUUID } from 'node:crypto'
import * as XLSX from 'xlsx'
import { app } from '../src/app.js'
import { pool } from '../src/config/database.js'
import { hashPassword } from '../src/services/password.service.js'
import { confirmarContabilidade, ContabilidadeImportError, getContabilidadePreview } from '../src/services/contabilidade-import.service.js';
import type { AuthenticatedRequestUser } from '../src/types/auth.js'

const prefix = `FA${randomUUID().replaceAll('-', '').slice(0, 6)}`
const password = 'Fleet assignment 2026!'
let fleetId = ''
let inactiveFleetId = ''
const userIds: string[] = []

function workbook(salt = prefix): Buffer {
  const sheet = XLSX.utils.aoa_to_sheet([
    ['Controle', 'Data Conta', 'Total', 'SubCentro', 'Tipo de Movimentacao', 'Plano de Contas', 'Produto'],
    [`${salt}-1`, '05/11/2026', '101,00', 'OFICINA/MECANICA', 'Saida', 'CUSTO PECAS / OFICINA', `${salt} FILTRO`],
    [`${salt}-2`, '05/11/2026', '202,00', 'OFICINA/SOLDA', 'Saida', 'CUSTO SERVICOS', `${salt} SERVICO`],
    [`${salt}-3`, '05/11/2026', '303,00', 'OFICINA/LAVADOR', 'Saida', 'CUSTO PECAS / OFICINA', `${salt} AMBIGUO`],
  ])
  const book = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(book, sheet, 'Relatorio')
  return XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }) as Buffer
}

function actor(id: string, username: string, role: 'ADMIN' | 'OPERADOR' | 'GESTOR'): AuthenticatedRequestUser {
  return { id, username, email: `${username}@example.invalid`, role, status: 'ATIVO', must_change_password: false, sessionId: randomUUID(), tokenHash: 'test' }
}

async function createUser(role: 'ADMIN' | 'OPERADOR' | 'GESTOR') {
  const username = `${prefix}${userIds.length + 1}`
  const row = (await pool.query<{ id: string }>(`INSERT INTO usuarios(username,email,password_hash,role,status,must_change_password) VALUES($1,$2,$3,$4,'ATIVO',false) RETURNING id`, [username, `${username}@example.invalid`, await hashPassword(password), role])).rows[0]!
  userIds.push(row.id)
  return actor(row.id, username, role)
}

async function previewFor(owner: AuthenticatedRequestUser, name = `${prefix}.xlsx`) {
  return analisarContabilidade(workbook(name), name, { inicio: '2026-11-01', fim: '2026-11-30' }, owner)
}

before(async () => {
  const prefixRow = (await pool.query<{ id: string }>(`INSERT INTO prefixos_frota(codigo,descricao,status) VALUES($1,$2,'ATIVO') RETURNING id`, [`${prefix}P`, `${prefix} prefix`])).rows[0]!
  fleetId = (await pool.query<{ id: string }>(`INSERT INTO frotas(prefixo_frota_id,numero,codigo,descricao,status) VALUES($1,'1',$2,$3,'ATIVO') RETURNING id`, [prefixRow.id, `${prefix}A`, 'Frota de teste ativa'])).rows[0]!.id
  inactiveFleetId = (await pool.query<{ id: string }>(`INSERT INTO frotas(prefixo_frota_id,numero,codigo,descricao,status) VALUES($1,'2',$2,$3,'INATIVO') RETURNING id`, [prefixRow.id, `${prefix}I`, 'Frota de teste inativa'])).rows[0]!.id
})

test('atribuição individual e em massa preserva plano original e atualiza totais', async () => {
  const admin = await createUser('ADMIN')
  const preview = await previewFor(admin, `${prefix}-bulk.xlsx`)
  assert.equal(preview.itens[0]!.plano_contas_original, 'CUSTO PECAS / OFICINA')
  assert.equal(preview.itens[0]!.classificacao, 'PENDENTE')
  const assigned = await atribuirFrotaContabilidade(preview.token, [2, 3], fleetId, admin)
  assert.equal(assigned.itens.find(item => item.linha_original === 2)?.classificacao, 'PECAS_EXTERNAS')
  assert.equal(assigned.itens.find(item => item.linha_original === 3)?.classificacao, 'SERVICOS_TERCEIRIZADOS')
  assert.equal(assigned.itens.find(item => item.linha_original === 2)?.frota_id, fleetId)
  assert.equal(assigned.itens.find(item => item.linha_original === 3)?.destinacao_revisao, 'APLICACAO_DIRETA_FROTA')
  assert.equal(assigned.total_elegivel, '303.00')
  const persisted = await getContabilidadePreview(preview.token, admin)
  assert.equal(persisted.itens.find(item => item.linha_original === 2)?.plano_contas_original, 'CUSTO PECAS / OFICINA')
  assert.equal((await pool.query(`SELECT count(*)::int AS total FROM auditoria WHERE modulo='IMPORTACOES_CONTABEIS' AND entidade='previa_contabil_atribuicao_frota' AND entidade_id=$1`, [preview.token])).rows[0]!.total, 1)
})

test('propriedade, frota inválida/inativa e bloqueios críticos impedem alteração parcial', async () => {
  const owner = await createUser('OPERADOR')
  const other = await createUser('OPERADOR')
  const preview = await previewFor(owner, `${prefix}-permissions.xlsx`)
  await assert.rejects(() => atribuirFrotaContabilidade(preview.token, [2], fleetId, other), (error: unknown) => error instanceof ContabilidadeImportError && error.statusCode === 404)
  await assert.rejects(() => atribuirFrotaContabilidade(preview.token, [2], inactiveFleetId, owner), (error: unknown) => error instanceof ContabilidadeImportError && error.code === 'FLEET_NOT_ACTIVE')
  const result = await atribuirFrotaContabilidade(preview.token, [2, 99], fleetId, owner)
  assert.equal(result.atribuicao_lote?.sucessos.length, 1)
  assert.equal(result.atribuicao_lote?.pendencias.length, 1)
  assert.equal(result.atribuicao_lote?.pendencias[0]?.linha_original, 99)
  assert.equal(result.itens.find(item => item.linha_original === 2)?.frota_id, fleetId)
  assert.equal((await getContabilidadePreview(preview.token, owner)).itens.find(item => item.linha_original === 2)?.frota_id, fleetId)
})

test('atribuições concorrentes são serializadas e preservam ambas as revisões', async () => {
  const admin = await createUser('ADMIN')
  const preview = await previewFor(admin, `${prefix}-concurrent.xlsx`)
  const results = await Promise.all([atribuirFrotaContabilidade(preview.token, [2], fleetId, admin), atribuirFrotaContabilidade(preview.token, [3], fleetId, admin)])
  assert.equal(results[1]!.itens.find(item => item.linha_original === 2)?.frota_id, fleetId)
  assert.equal((await getContabilidadePreview(preview.token, admin)).itens.filter(item => item.frota_id === fleetId).length, 2)
})

test('atribuição persistida é usada na confirmação sem alterar o plano original', async () => {
  const admin = await createUser('ADMIN')
  const preview = await previewFor(admin, `${prefix}-confirm.xlsx`)
  await atribuirFrotaContabilidade(preview.token, [2, 3, 4], fleetId, admin)
  const result = await confirmarContabilidade(preview.token, admin)
  const rows = (await pool.query<{ plano_contas_original: string; classificacao: string; frota_id: string }>('SELECT plano_contas_original,classificacao,frota_id FROM lancamentos_contabeis WHERE importacao_id=$1 ORDER BY linha_original', [result.id])).rows
  assert.deepEqual(rows.map(row => row.classificacao), ['PECAS_EXTERNAS', 'SERVICOS_TERCEIRIZADOS', 'PECAS_EXTERNAS'])
  assert.ok(rows.every(row => row.frota_id === fleetId))
  assert.equal(rows[0]!.plano_contas_original, 'CUSTO PECAS / OFICINA')
  await pool.query('DELETE FROM lancamentos_contabeis_revisoes WHERE importacao_id=$1', [result.id])
  await pool.query('DELETE FROM lancamentos_contabeis WHERE importacao_id=$1', [result.id])
  await pool.query('DELETE FROM importacoes_contabeis WHERE id=$1', [result.id])
})

test('falha no salvamento faz rollback integral da atribuição', async () => {
  const admin = await createUser('ADMIN')
  const preview = await previewFor(admin, `${prefix}-rollback.xlsx`)
  await pool.query('DROP TRIGGER IF EXISTS fail_fleet_assignment ON previas_contabeis')
  await pool.query('DROP FUNCTION IF EXISTS fail_fleet_assignment()')
  await pool.query(`CREATE FUNCTION fail_fleet_assignment() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN RAISE EXCEPTION 'falha controlada na atribuição'; END$$`)
  await pool.query("CREATE TRIGGER fail_fleet_assignment BEFORE UPDATE OF previa ON previas_contabeis FOR EACH ROW EXECUTE FUNCTION fail_fleet_assignment()")
  try { await assert.rejects(() => atribuirFrotaContabilidade(preview.token, [2], fleetId, admin)) } finally {
    await pool.query('DROP TRIGGER fail_fleet_assignment ON previas_contabeis')
    await pool.query('DROP FUNCTION fail_fleet_assignment()')
  }
  const recovered = await getContabilidadePreview(preview.token, admin)
  assert.equal(recovered.itens.find(item => item.linha_original === 2)?.frota_id, null)
  // A atribuição operacional deve voltar ao estado anterior, mas a
  // classificação financeira estruturada continua elegível após a
  // reavaliação da prévia.
  assert.equal(recovered.itens.find(item => item.linha_original === 2)?.classificacao, 'PECAS_EXTERNAS')
})

test('endpoint HTTP separa atribuição operacional de decisões ADMIN', async () => {
  const operator = await createUser('OPERADOR')
  const gestor = await createUser('GESTOR')
  const server = app.listen(0)
  try {
    const address = server.address(); assert.ok(address && typeof address === 'object')
    const base = `http://127.0.0.1:${address.port}`
    const login = async (username: string) => {
      const response = await fetch(`${base}/auth/login`, { method: 'POST', headers: { origin: 'http://localhost:5173', 'content-type': 'application/json' }, body: JSON.stringify({ username, password }) })
      assert.equal(response.status, 200)
      return (response.headers.get('set-cookie') ?? '').split(';', 1)[0]!
    }
    const operatorCookie = await login(operator.username)
    const gestorCookie = await login(gestor.username)
    const form = new FormData(); form.append('arquivo', new Blob([workbook(`${prefix}-http`)]), `${prefix}-http.xlsx`); form.append('periodo_inicio', '2026-11-01'); form.append('periodo_fim', '2026-11-30')
    const analyzed = await fetch(`${base}/contabilidade/importacoes/analisar`, { method: 'POST', headers: { origin: 'http://localhost:5173', cookie: operatorCookie }, body: form })
    assert.equal(analyzed.status, 200)
    const draft = await analyzed.json() as { token: string }
    const assigned = await fetch(`${base}/contabilidade/importacoes/${draft.token}/itens/frota`, { method: 'PATCH', headers: { origin: 'http://localhost:5173', cookie: operatorCookie, 'content-type': 'application/json' }, body: JSON.stringify({ linhas_originais: [2], frota_id: fleetId }) })
    assert.equal(assigned.status, 200, await assigned.text())
    const forbidden = await fetch(`${base}/contabilidade/importacoes/previas`, { headers: { origin: 'http://localhost:5173', cookie: gestorCookie } })
    assert.equal(forbidden.status, 403)
  } finally { await new Promise<void>(resolve => server.close(() => resolve())) }
})

after(async () => {
  await pool.query("DROP TRIGGER IF EXISTS fail_fleet_assignment ON previas_contabeis")
  await pool.query('DROP FUNCTION IF EXISTS fail_fleet_assignment()')
  const tokens = (await pool.query<{ token: string }>('SELECT token FROM previas_contabeis WHERE arquivo_nome LIKE $1', [`${prefix}%`])).rows.map(row => row.token)
  if (tokens.length) await pool.query("DELETE FROM auditoria WHERE modulo='IMPORTACOES_CONTABEIS' AND entidade_id = ANY($1::text[])", [tokens])
  const importIds = (await pool.query<{ id: string }>('SELECT id FROM importacoes_contabeis WHERE arquivo_nome LIKE $1', [`${prefix}%`])).rows.map(row => row.id)
  if (importIds.length) { await pool.query('DELETE FROM lancamentos_contabeis_revisoes WHERE importacao_id = ANY($1::uuid[])', [importIds]); await pool.query('DELETE FROM lancamentos_contabeis WHERE importacao_id = ANY($1::uuid[])', [importIds]); await pool.query('DELETE FROM importacoes_contabeis WHERE id = ANY($1::uuid[])', [importIds]) }
  await pool.query('DELETE FROM previas_contabeis WHERE arquivo_nome LIKE $1', [`${prefix}%`])
  if (userIds.length) { await pool.query('DELETE FROM sessoes WHERE usuario_id = ANY($1::uuid[])', [userIds]); await pool.query('DELETE FROM usuarios WHERE id = ANY($1::uuid[])', [userIds]) }
  if (fleetId) await pool.query('DELETE FROM frotas WHERE id IN ($1,$2)', [fleetId, inactiveFleetId])
  await pool.query('DELETE FROM prefixos_frota WHERE codigo=$1', [`${prefix}P`])
  await cleanupWorkFixture(); await pool.end()
})
