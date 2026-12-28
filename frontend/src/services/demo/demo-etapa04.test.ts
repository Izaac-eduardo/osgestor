import assert from 'node:assert/strict'
import test from 'node:test'
import type { InternalAxiosRequestConfig } from 'axios'
import { demoAdapter } from '../demo-data'
import { demoDate } from './dates'
import { createDemoSampleFile } from './samples'
import { resetDemoState } from './storage'

const call = async <T = any>(url: string, method = 'get', data?: unknown) => (await demoAdapter({ url, method, data } as InternalAxiosRequestConfig)).data as T

test('importação segura atualiza somente divergências automáticas e persiste localmente', async () => {
  resetDemoState()
  const today = demoDate()
  const created = await call<{ id: string }>('/ordens-servico', 'post', { numero_os: 9001, natureza_os: 'INTERNA', categoria_servico: 'MECANICA', status: 'ABERTA', data_abertura: today, obra_id: 'demo-obra-001', frota_id: 'demo-frota-001', observacoes: 'Revisão preventiva fictícia' })
  await call(`/ordens-servico/${created.id}/servicos`, 'post', { descricao: 'Inspeção sintética', valor: 250 })
  await call(`/ordens-servico/${created.id}/produtos`, 'post', { descricao: 'Filtro demonstrativo', quantidade: 1, unidade: 'UN', valor_unitario: 45 })
  await call(`/ordens-servico/${created.id}/status`, 'patch', { status: 'EM_ANDAMENTO' })
  const form = new FormData(); form.append('arquivo', createDemoSampleFile('os'))
  const preview = await call<{ token: string; items: Array<{ numeroOs: number; statusPreview: string; diff?: { podeAtualizarAutomaticamente: boolean } }> }>('/importacoes-os/analisar', 'post', form)
  const item = preview.items.find(value => value.numeroOs === 9001)
  assert.equal(item?.statusPreview, 'ATUALIZACAO_DISPONIVEL')
  assert.equal(item?.diff?.podeAtualizarAutomaticamente, true)
  const result = await call<{ atualizadas: number; conflitos: number; falhas: number }>(`/importacoes-os/${preview.token}/atualizar-seguras`, 'post')
  assert.deepEqual(result, { atualizadas: 1, conflitos: 0, falhas: 0 })
  assert.equal((await call<{ status: string }>(`/ordens-servico/${created.id}`)).status, 'ABERTA')
})
