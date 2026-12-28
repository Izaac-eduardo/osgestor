import test from 'node:test'
import assert from 'node:assert/strict'
import type { InternalAxiosRequestConfig } from 'axios'
import { demoAdapter } from '../demo-data'
import { demoDate } from './dates'
import { createDemoSampleFile } from './samples'
import { resetDemoState } from './storage'

const call = async (url: string, method = 'get', data?: unknown) => (await demoAdapter({ url, method, data } as InternalAxiosRequestConfig)).data as any

test('edição de O.S. ignora a própria chave, bloqueia outra e preserva vínculos', async () => {
  resetDemoState()
  const today = demoDate()
  const original = await call('/ordens-servico/demo-os-001')
  await call('/ordens-servico/demo-os-001/servicos', 'post', { descricao: 'Serviço preservado', valor: 55 })
  await call('/ordens-servico/demo-os-001/produtos', 'post', { descricao: 'Produto preservado', quantidade: 1, unidade: 'UN', valor_unitario: 12 })
  await call('/ordens-servico/demo-os-001/funcionarios', 'post', { funcionario_id: 'demo-func-001' })
  const service = (await call('/ordens-servico/demo-os-001/detalhes')).servicos[0]
  await call(`/ordens-servico/demo-os-001/servicos/${service.id}/execucoes`, 'post', { funcionario_id: 'demo-func-001', inicio: `${today}T08:00:00Z`, fim: `${today}T09:00:00Z` })

  const unchanged = await call('/ordens-servico/demo-os-001', 'put', { numero_os: Number(original.numero_os), observacoes: 'Alteração válida DEMO' })
  assert.equal(unchanged.numero_os, original.numero_os)
  const afterUnchanged = await call('/ordens-servico/demo-os-001/detalhes')
  assert.equal(afterUnchanged.produtos.length, 2)
  assert.equal(afterUnchanged.servicos.length, 2)
  assert.equal(afterUnchanged.funcionarios.length, 2)
  assert.equal(afterUnchanged.servicos[0].execucoes.length, 1)

  await assert.rejects(call('/ordens-servico/demo-os-001', 'put', { numero_os: 1002 }), /Já existe uma O\.S\./)
  const changed = await call('/ordens-servico/demo-os-001', 'put', { numero_os: 4001, observacoes: 'Número alterado' })
  assert.equal(changed.numero_os, '4001')
  const persisted = await call('/ordens-servico/demo-os-001/detalhes')
  assert.equal(persisted.numero_os, '4001')
  assert.equal(persisted.observacoes, 'Número alterado')
  assert.equal(persisted.produtos.length, 2)
  assert.equal(persisted.servicos[0].execucoes.length, 1)
})

test('O.S. DEMO mantém CRUD, itens, execução e indicadores consistentes', async () => {
  resetDemoState()
  const today = demoDate()
  const created = await call('/ordens-servico', 'post', { numero_os: 3001, natureza_os: 'INTERNA', data_abertura: today, obra_id: 'demo-obra-001' })
  await call(`/ordens-servico/${created.id}/produtos`, 'post', { descricao: 'Filtro fictício', quantidade: 2, unidade: 'UN', valor_unitario: 10 })
  const service = await call(`/ordens-servico/${created.id}/servicos`, 'post', { descricao: 'Revisão DEMO', valor: 80 })
  await call(`/ordens-servico/${created.id}/servicos/${service.id}/execucoes`, 'post', { funcionario_id: 'demo-func-001', inicio: `${today}T08:00:00Z`, fim: `${today}T09:30:00Z` })
  const detail = await call(`/ordens-servico/${created.id}/detalhes`)
  assert.equal(detail.produtos[0].valor_total, 20)
  assert.equal(detail.servicos[0].execucoes[0].duracao_minutos, 90)
  await call(`/ordens-servico/${created.id}/status`, 'patch', { status: 'FINALIZADA' })
  const dashboard = await call('/dashboard/resumo', 'get')
  assert.equal(dashboard.resumo.total_os, 44)
  assert.equal(dashboard.status.FINALIZADA, 16)
})

test('importação DEMO usa prévia, rejeita duplicidade e confirma alteração persistida', async () => {
  resetDemoState()
  const form = new FormData()
  form.append('arquivo', createDemoSampleFile('os'))
  const preview = await call('/importacoes-os/analisar', 'post', form)
  assert.equal(preview.items[0].statusPreview, 'REQUER_REVISAO')
  assert.equal(preview.items[1].statusPreview, 'NOVA')
  await call(`/importacoes-os/${preview.token}/itens/9001`, 'patch', { servicoIndex: 0, classificacao_servico: 'INTERNO' })
  const result = await call(`/importacoes-os/${preview.token}/confirmar`, 'post')
  assert.equal(result.importadas, 2)
  assert.equal(result.pendentes, 0)
  const orders = await call('/ordens-servico', 'get')
  assert.ok(orders.some((item: any) => item.numero_os === '9001'))
  assert.ok(orders.some((item: any) => item.numero_os === '9002'))
})
