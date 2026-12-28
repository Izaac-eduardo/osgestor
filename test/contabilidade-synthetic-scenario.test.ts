import assert from 'node:assert/strict';
import test from 'node:test';
import { arlaPolicy } from '../src/imports/contabilidade-arla.js';
import { financialClassificationForImport } from '../src/imports/contabilidade-financeira.js';

test('cenário sintético contábil mantém 304 registros, 198 custos e 106 transferências sem custo', () => {
  const totalCents = 8_987_863;
  const costs = Array.from({ length: 198 }, (_, index) => {
    const cents = 45_393 + (index < 49 ? 1 : 0);
    return { codigoProdutoOriginal: 'SYN', produtoOriginal: `PRODUTO-SYN-${index + 1}`, tipoMovimentacaoOriginal: 'SAIDA', dataConta: '2026-12-15', cents, classificacao: 'PENDENTE' as const };
  });
  const transfers = Array.from({ length: 106 }, (_, index) => ({ codigoProdutoOriginal: '24630', produtoOriginal: 'ARLA 32', tipoMovimentacaoOriginal: 'Transferencia Origem', dataConta: '2026-12-15', cents: 10_000 }));
  const records = [...costs, ...transfers];
  const eligible = records.filter(row => arlaPolicy(row) !== 'TRANSFERENCIA');
  const effectiveCost = eligible.reduce((sum, row) => sum + row.cents, 0);

  assert.equal(records.length, 304);
  assert.equal(eligible.length, 198);
  assert.equal(effectiveCost, totalCents);
  assert.equal(transfers.length, 106);
  assert.ok(costs.every(row => row.classificacao === 'PENDENTE'));
  assert.ok(eligible.every(row => financialClassificationForImport(row.classificacao) === 'PECAS_EXTERNAS'));
  assert.equal(financialClassificationForImport('PENDENTE', 'SERVICOS_TERCEIRIZADOS'), 'SERVICOS_TERCEIRIZADOS');
});
