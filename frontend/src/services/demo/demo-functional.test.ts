import assert from 'node:assert/strict'
import test from 'node:test'
import axios, { type InternalAxiosRequestConfig } from 'axios'
import { demoAdapter } from '../demo-data'
import { demoDate } from './dates'
import { pdfExport } from './exports'
import { createDemoSampleFile, demoLotationRows } from './samples'
import { resetDemoState } from './storage'

const call = async <T = unknown>(url: string, method = 'get', data?: unknown, params: Record<string, unknown> = {}) =>
  (await demoAdapter({ url, method, data, params } as InternalAxiosRequestConfig)).data as T

test('importação contábil exige amostra local, decisões explícitas e grava somente itens elegíveis', async () => {
  resetDemoState()
  const invalid = new FormData()
  invalid.append('arquivo', new File(['conteúdo externo'], 'contabilidade-demo-ficticia.csv', { type: 'text/csv' }))
  invalid.append('periodo_inicio', demoDate(10))
  invalid.append('periodo_fim', demoDate())
  await assert.rejects(call('/contabilidade/importacoes/analisar', 'post', invalid), error =>
    axios.isAxiosError(error) && error.response?.status === 400,
  )

  const form = new FormData()
  form.append('arquivo', createDemoSampleFile('contabilidade'))
  form.append('periodo_inicio', demoDate(10))
  form.append('periodo_fim', demoDate())
  const preview = await call<{ token: string; itens: Array<{ linha_original: number; duplicado_no_arquivo: boolean; despesa_compartilhada_status: string }>; confirmacao_bloqueada: boolean }>(
    '/contabilidade/importacoes/analisar', 'post', form,
  )
  assert.equal(preview.itens.filter(item => item.duplicado_no_arquivo).length, 2)

  await call(`/contabilidade/importacoes/${preview.token}/itens/4/revisar-duplicidade`, 'patch', { decisao: 'APROVAR' })
  await call(`/contabilidade/importacoes/${preview.token}/itens/5/revisar-duplicidade`, 'patch', { decisao: 'DESCONSIDERAR' })
  await call(`/contabilidade/importacoes/${preview.token}/itens/4/decisao`, 'patch', { decisao: 'APROVAR' })
  await call(`/contabilidade/importacoes/${preview.token}/itens/6/revisao`, 'patch', {
    natureza: 'COMBUSTIVEL',
    destinacao: 'APLICACAO_DIRETA_FROTA',
    classificacao: 'PECAS_EXTERNAS',
    frota_id: 'demo-frota-001',
  })

  const ready = await call<{ confirmacao_bloqueada: boolean }>(`/contabilidade/importacoes/${preview.token}`)
  assert.equal(ready.confirmacao_bloqueada, false)
  const confirmed = await call<{ importadas: number }>(`/contabilidade/importacoes/${preview.token}/confirmar`, 'post')
  assert.equal(confirmed.importadas, 4)
  const shared = await call<{ aprovadas: number; valor_aprovado: string }>('/manutencao-financeira/despesas-compartilhadas')
  assert.equal(shared.aprovadas, 1)
  assert.equal(shared.valor_aprovado, '350.00')
})

test('abastecimentos simulam importação em lote, cadastro manual e evolução de entradas', async () => {
  resetDemoState()
  const form = new FormData()
  form.append('arquivo', createDemoSampleFile('polifrota'))
  const imported = await call<{ id: string; items: Array<{ id: string; status_preview: string }> }>(
    '/abastecimento/importacoes/polifrota/analisar', 'post', form,
  )
  const pending = imported.items.find(item => item.status_preview === 'PENDENTE_OBRA')
  assert.ok(pending)
  await call(`/abastecimento/importacoes/${imported.id}/resolver-lote`, 'post', {
    item_ids: [pending.id],
    obra_id: 'demo-obra-002',
    tipo_destinatario: 'FROTA',
    frota_id: 'demo-frota-002',
  })
  const confirmation = await call<{ importadas: number; falhas: unknown[] }>(
    `/abastecimento/importacoes/${imported.id}/confirmar`, 'post',
  )
  assert.equal(confirmation.importadas, 2)
  assert.deepEqual(confirmation.falhas, [])

  const manual = await call<{ id: string; origem_sistema: string }>('/abastecimento/abastecimentos/manual', 'post', {
    data_hora: `${demoDate()}T11:00:00.000Z`,
    produto_id: 'demo-combustivel-diesel',
    obra_id: 'demo-obra-001',
    tipo_destinatario: 'FROTA',
    frota_id: 'demo-frota-001',
    litros: 40,
    valor_total: 230,
    km_hr: null,
    horimetro: null,
  })
  assert.equal(manual.origem_sistema, 'MANUAL_DEMO')

  const report = await call<{ summary: { entradas: number }; evolucao: Array<{ periodo: string; litros_nf: number }> }>(
    '/abastecimento/relatorios/entradas', 'get', undefined, { periodo: 'mes' },
  )
  assert.equal(report.summary.entradas, 1)
  assert.deepEqual(report.evolucao.map(item => item.periodo), [demoDate(3).slice(0, 7)])
  assert.equal(report.evolucao[0]?.litros_nf, 600)
})

test('substituição PoliFrota registra alias sem remover abastecimento existente', async () => {
  resetDemoState()
  const form = new FormData()
  form.append('arquivo', createDemoSampleFile('polifrota'))
  const imported = await call<{ id: string; items: Array<{ id: string; status_preview: string }> }>(
    '/abastecimento/importacoes/polifrota/analisar', 'post', form,
  )
  const item = imported.items.find(value => value.status_preview === 'PENDENTE_OBRA')
  assert.ok(item)
  await call(`/abastecimento/importacoes/${imported.id}/itens/${item.id}/substituicao`, 'post', {
    abastecimento_id: 'demo-abast-001',
  })
  const confirmation = await call<{ substituicoes: number; falhas: unknown[] }>(
    `/abastecimento/importacoes/${imported.id}/confirmar`, 'post', { item_ids: [item.id] },
  )
  assert.equal(confirmation.substituicoes, 1)
  assert.deepEqual(confirmation.falhas, [])
  const history = await call<{ summary: { quantidade: number } }>('/abastecimento/historico')
  assert.equal(history.summary.quantidade, 16)

  const repeated = new FormData()
  repeated.append('arquivo', createDemoSampleFile('polifrota'))
  const next = await call<{ items: Array<{ identificador_externo: string; status_preview: string }> }>(
    '/abastecimento/importacoes/polifrota/analisar', 'post', repeated,
  )
  assert.equal(next.items.find(value => value.identificador_externo === 'POLI-DEMO-002')?.status_preview, 'JA_IMPORTADO')
})

test('lotação usa alias fictício e relatórios financeiros exportam dados consistentes', async () => {
  resetDemoState()
  const before = await call<{ total_gerencial: string; pecas_externas: string }>('/manutencao-financeira/totais')
  assert.ok(Number(before.total_gerencial) > 3310)
  assert.ok(Number(before.pecas_externas) >= 480)
  const csv = await call<Blob>('/manutencao-financeira/exportar.csv')
  assert.match(await csv.text(), /CT32.*Peças fictícias/)

  const pdf = pdfExport('relatorio-demo.pdf', Array.from({ length: 55 }, (_, index) => `Linha fictícia ${index + 1}`))
  assert.match(await pdf.data.text(), /Conteudo truncado/)

  const preview = await call<{ id: string; itens: Array<{ obra_original: string; obra_correspondencia?: string }> }>(
    '/lotacoes/importacoes/analisar',
    'post',
    { arquivo_nome: 'mapa-lotacao-ficticio-demo.json', data_referencia: demoDate(), rows: demoLotationRows() },
  )
  assert.equal(preview.itens.find(item => item.obra_original.startsWith('Patio Central'))?.obra_correspondencia, 'ALIAS')
  await call(`/lotacoes/importacoes/${preview.id}/confirmar`, 'post')
  const current = await call<Array<{ codigo: string; obra_id: string }>>('/lotacoes', 'get', undefined, { data_referencia: demoDate() })
  assert.equal(current.find(item => item.codigo === 'CT32')?.obra_id, 'demo-obra-002')
})
