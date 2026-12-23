export const ARLA_RULE_START = '2026-12-01';
export const ARLA_RULE_MARKER = 'REGRA_ARLA_2026_12';
export const ARLA_RULE_VERSION = 1 as const;
export type ArlaSource = { codigoProdutoOriginal?: string | null; produtoOriginal?: string | null; tipoMovimentacaoOriginal?: string | null; dataConta?: string | null };
export const normalizeArlaText = (value: string | null | undefined): string => (value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim().replace(/\s+/g, ' ');

export function isArlaConsumable(code: string | null | undefined, description: string | null | undefined): boolean {
  const product = normalizeArlaText(description);
  // Componentes e reparos têm tratamento próprio, mesmo quando mencionam o fluido.
  if (/\b(FILTRO|BOMBA|SENSOR|REPARO|REPARACAO|MANUTENCAO|CONSERTO|PECA|DOSADOR|INJETOR|MODULO|TANQUE|TAMPA|RESERVATORIO|MANGUEIRA|CONEXAO|VALVULA|TUBO|FRETE|TRANSPORTE|SERVICO|SERVICOS|LIMPEZA)\b/.test(product)) return false;
  if (/\bARLA ?32\b/.test(product)) return true;
  return String(code ?? '').trim() === '24630' && (!product || product === 'BIOAR');
}

export function arlaPolicy(row: ArlaSource, version = 1): 'SAIDA' | 'TRANSFERENCIA' | 'NAO_PREVISTA' | null {
  if (version !== 1 || !row.dataConta || row.dataConta < ARLA_RULE_START || !isArlaConsumable(row.codigoProdutoOriginal, row.produtoOriginal)) return null;
  const movement = normalizeArlaText(row.tipoMovimentacaoOriginal);
  if (movement === 'SAIDA') return 'SAIDA';
  if (movement === 'TRANSFERENCIA ORIGEM' || movement === 'TRANSFERENCIA DESTINO') return 'TRANSFERENCIA';
  return 'NAO_PREVISTA';
}
