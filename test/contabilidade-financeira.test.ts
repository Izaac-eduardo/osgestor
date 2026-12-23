import assert from 'node:assert/strict'
import test from 'node:test'
import { resolveContabilFinancialClassification } from '../src/imports/contabilidade-financeira.js'
import { suggestContabilReview } from '../src/imports/contabilidade-review.js'
import { contabilPreviewBlocksConfirmation } from '../src/imports/contabilidade-preview.js'

test('produto desconhecido usa o plano estruturado sem exigir natureza detalhada', () => {
  const financial = resolveContabilFinancialClassification('CUSTO PECAS / OFICINA')
  assert.equal(financial.classificacao, 'PECAS_EXTERNAS')
  const review = suggestContabilReview('CAT TDTO 50 - 4526114', 'CUSTO PECAS / OFICINA', 'EH10', true)
  assert.equal(review.classificacao, 'PECAS_EXTERNAS')
  assert.equal(review.destinacao, 'APLICACAO_DIRETA_FROTA')
})

test('plano desconhecido não é presumido como peça e pede decisão financeira', () => {
  const financial = resolveContabilFinancialClassification('PLANO NOVO NÃO MAPEADO')
  assert.equal(financial.classificacao, null)
  const review = suggestContabilReview('CAT TDTO 50 - 4526114', 'PLANO NOVO NÃO MAPEADO', 'EH10', true)
  assert.equal(review.classificacao, 'PENDENTE')
  assert.equal(review.natureza, 'PENDENTE')
})

test('tipo de movimentação estruturado pode reconhecer serviço sem olhar a descrição', () => {
  const financial = resolveContabilFinancialClassification('PLANO NOVO', 'SERVICO')
  assert.equal(financial.classificacao, 'SERVICOS_TERCEIRIZADOS')
})

test('natureza detalhada pendente não bloqueia confirmação quando a categoria financeira e o destino estão resolvidos', () => {
  assert.equal(contabilPreviewBlocksConfirmation([
    {
      valor_total_invalido: false,
      combustivel_status: null,
      duplicado_em_importacao_anterior: false,
      duplicado_no_arquivo: false,
      duplicidade_revisada: false,
      revisao_status: 'PENDENTE',
      destinacao_revisao: 'APLICACAO_DIRETA_FROTA',
      classificacao: 'PECAS_EXTERNAS',
      despesa_compartilhada_status: 'NAO_COMPARTILHADA',
    },
  ], 0), false)
})

test('regras críticas continuam bloqueando combustível, duplicidade e valor inválido', () => {
  const base = {
    valor_total_invalido: false,
    combustivel_status: null,
    duplicado_em_importacao_anterior: false,
    status_duplicidade: 'NOVO' as const,
    duplicado_no_arquivo: false,
    duplicidade_revisada: false,
    revisao_status: 'PENDENTE',
    destinacao_revisao: 'APLICACAO_DIRETA_FROTA',
    classificacao: 'PECAS_EXTERNAS',
    despesa_compartilhada_status: 'NAO_COMPARTILHADA' as const,
  }
  assert.equal(contabilPreviewBlocksConfirmation([{ ...base, combustivel_status: 'AMBIGUO' }], 0), true)
  assert.equal(contabilPreviewBlocksConfirmation([{ ...base, duplicado_no_arquivo: true }], 0), true)
  assert.equal(contabilPreviewBlocksConfirmation([{ ...base, valor_total_invalido: true }], 0), true)
})
