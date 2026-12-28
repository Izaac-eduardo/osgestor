import { syncContabilObra, requiresObra, type ContabilObraLink } from './contabilidade-obra.service.js';
import { validObraDate } from './obra-resolver.service.js';
import { arlaPolicy, ARLA_RULE_MARKER, ARLA_RULE_VERSION } from '../imports/contabilidade-arla.js';
import { isDeepStrictEqual } from 'node:util';
import { createHash } from 'node:crypto';
import { pool } from '../config/database.js';
import type { AuthenticatedRequestUser } from '../types/auth.js';
import { applyContabilSharedDecision, canDecideContabilSharedExpense, parseContabilidade, normalizeSubcentro, CONTABILIDADE_INICIO_OPERACAO, type ContabilClassification, type ContabilLancamento, type ContabilFleetMatch, type ContabilDespesaCompartilhadaStatus, type ContabilDecision } from '../imports/contabilidade.js';
import { recordAudit } from './audit.service.js';
import { manualDecisionBlocks, type ManualDecisionBlock } from '../imports/contabilidade-decision.js';
import { accountingDateOutsidePeriod, parseAccountingPeriod, type AccountingPeriod } from '../imports/contabilidade-period.js';
import { duplicateOccurrenceKeys, duplicateReviewInputError } from '../imports/contabilidade-duplicates.js';
import { normalizedAccountingCandidateSignature } from '../imports/contabilidade-normalized-signature.js';
import { contabilPreviewBlocksConfirmation, summarizeContabilPreviewItems, type ContabilPreviewValueSummary } from '../imports/contabilidade-preview.js';
import { contabilReviewDestinations, contabilReviewNatures, isReviewResolved, suggestContabilReview, type ContabilReviewConfidence, type ContabilReviewDestination, type ContabilReviewNature, type ContabilReviewStatus } from '../imports/contabilidade-review.js';
import { financialClassificationForImport } from '../imports/contabilidade-financeira.js';
export { contabilPreviewBlocksConfirmation, summarizeContabilPreviewItems } from '../imports/contabilidade-preview.js';
export type { ContabilPreviewValueSummary } from '../imports/contabilidade-preview.js';

export class ContabilidadeImportError extends Error { constructor(public readonly statusCode: 400 | 403 | 404 | 409, message: string, public readonly code = 'CONTABILIDADE_ERROR', public readonly blocks?: ManualDecisionBlock[]) { super(message); } }
export interface ContabilImportResumo { id: string; arquivo_nome: string; hash_arquivo: string; total: number; classificados: number; pendentes: number; pendentes_classificacao: number; pendentes_frota: number; reimportada: boolean; }
export type PriorDuplicateCandidate = { id: string; importacao_id: string; arquivo_nome: string; planilha_original: string; linha_original: number; data_lancamento: string | null; data_conta: string | null; nota_original: string | null; fornecedor_original?: string | null; controle_original: string | null; codigo_produto_original: string | null; produto_original: string | null; quantidade: string | null; valor_unitario?: string | null; valor_total: string | null; assinatura_normalizada: string; tipo_correspondencia: 'FINGERPRINT' | 'NORMALIZADA' };
export interface ContabilPreviewItem { identificador_ocorrencia: string; planilha_original: string; planilha_indice: number; linha_original: number; produto_original: string | null; plano_contas_original: string | null; subcentro_original: string | null; nota_original?: string | null; controle_original?: string | null; quantidade?: number | null; valor_unitario?: number | null; tipo_movimentacao_original?: string | null; classificacao: ContabilClassification; frota: string | null; frota_id: string | null; frota_destino: string | null; identificacao_frota: ContabilFleetMatch; valor_total: number | null; data_conta: string | null; motivo_pendencia: string | null; duplicado_no_arquivo: boolean; linhas_duplicadas: number[]; duplicidade_revisada: boolean; decisao_duplicidade: 'APROVADA' | 'DESCONSIDERADA' | null; revisada_por: string | null; duplicado_em_importacao_anterior: boolean; status_duplicidade: 'COMPROVADA' | 'POSSIVEL' | 'NOVO'; correspondencias_anteriores: PriorDuplicateCandidate[]; ids_correspondencias_revisadas: string[]; fora_periodo_autorizado: boolean; valor_total_invalido: boolean; bloqueios_decisao: ManualDecisionBlock[]; despesa_compartilhada_status: ContabilDespesaCompartilhadaStatus; combustivel_status: 'FORA_ESCOPO_COMBUSTIVEL' | 'AMBIGUO' | null; revisao_status: ContabilReviewStatus; natureza_revisao: ContabilReviewNature; destinacao_revisao: ContabilReviewDestination; sugestao_revisao: string; confianca_revisao: ContabilReviewConfidence; justificativa_revisao: string | null; revisado_por: string | null; revisado_em: string | null; }
export interface ContabilPreviewItem { classificacao_financeira?: 'PECAS_EXTERNAS' | 'SERVICOS_TERCEIRIZADOS' | null; }
export interface ContabilPreview { token: string; arquivo_nome: string; hash_arquivo: string; arquivo_ja_importado: boolean; total: number; periodo: AccountingPeriod; intervalo_observado: { inicio: string | null; fim: string | null }; periodo_operacional_inicio: string; frotas_identificadas: string[]; categorias: Record<ContabilClassification, number>; duplicados: number; valor_duplicado: string; fora_periodo: number; valor_fora_periodo: string; historico_sem_periodo: number; inconsistencias: number; pendentes: number; valor_pendente_classificacao: string; valor_compartilhado_aguardando: string; valor_excluido_escopo: string; compartilhadas_aguardando: number; compartilhadas_aprovadas: number; compartilhadas_desconsideradas: number; valor_compartilhado_aprovado: string; confirmacao_bloqueada: boolean; total_elegivel: string; itens: ContabilPreviewItem[]; somente_leitura: true; }

type FleetRef = { id: string; codigo: string };
export interface ContabilPreviewItem { fornecedor_original?: string | null; data_lancamento?: string | null; }
export interface ContabilPreviewItem extends ContabilObraLink { obra_invalida?: boolean; politica_arla32?: 'SAIDA' | 'TRANSFERENCIA' | 'NAO_PREVISTA'; origem_decisao_automatica?: string; importado_em?: string; frota_inativa?: boolean; situacao_importacao?: 'IMPORTADO' | 'PRONTO' | 'PENDENTE' | 'DESCONSIDERADO'; incompatibilidade_regra_arla32?: ArlaRuleReview; revisao_arla32?: { politica: 'SAIDA' | 'TRANSFERENCIA' | 'NAO_PREVISTA'; status: 'REGULARIZADA'; natureza: string; destinacao: string; classificacao: string; por: string; em: string; motivo: string }; }
export interface ContabilPreview {
  aviso_regra_arla32?: string;
  regra_arla32?: 1;
  regra_arla32_na_criacao?: number | null;
  regra_arla32_revalidada_em?: string;
  importacao_id?: string;
  progresso?: { importados: number; prontos: number; pendentes: number; desconsiderados: number; valor_importado: string; valor_pronto: string; valor_pendente: string };
  confirmacoes?: Array<{ em: string; por: string; linhas: number[]; valor: string }>;
  encerrada?: boolean;
  atribuicao_lote?: { tipo: 'FROTA' | 'OBRA'; sucessos: Array<{ identificador_ocorrencia: string; linha_original: number }>; pendencias: Array<{ identificador_ocorrencia: string; linha_original: number; motivo: string }> };
}
const destinationResolved = (item: Pick<ContabilPreviewItem, 'destinacao_revisao' | 'despesa_compartilhada_status' | 'classificacao' | 'classificacao_financeira'>): boolean => item.destinacao_revisao !== 'PENDENTE' || ['AGUARDANDO_DECISAO', 'APROVADA'].includes(item.despesa_compartilhada_status) || financialClassification(item) !== 'PENDENTE';
function financialClassification(item: Pick<ContabilPreviewItem, 'classificacao' | 'classificacao_financeira'>): ContabilClassification {
  return financialClassificationForImport(item.classificacao, item.classificacao_financeira);
}
function isReadyForAccountingImport(item: ContabilPreviewItem): boolean {
  return !item.motivo_pendencia && item.bloqueios_decisao.length === 0 && financialClassification(item) !== 'PENDENTE' && destinationResolved(item) && (!requiresObra(item) || Boolean(item.obra_id && !item.obra_invalida)) && item.decisao_duplicidade !== 'DESCONSIDERADA' && ['NAO_COMPARTILHADA', 'APROVADA'].includes(item.despesa_compartilhada_status) && (Boolean(item.frota_id) || item.despesa_compartilhada_status === 'APROVADA');
}
type AliasRef = { frota_id: string; identificador_normalizado: string };
type ArlaRuleReview = { status: 'PENDENTE' | 'REGULARIZADA'; politica_atual: 'SAIDA' | 'TRANSFERENCIA' | 'NAO_PREVISTA'; natureza_anterior: string; destinacao_anterior: string; classificacao_anterior: string; despesa_compartilhada_anterior: string; motivo: string; acao_necessaria: string; natureza_nova?: string; destinacao_nova?: string; classificacao_nova?: string; despesa_compartilhada_nova?: string; por?: string; em?: string; justificativa?: string };
const fileHash = (buffer: Buffer) => createHash('sha256').update(buffer).digest('hex');
type HistoricalAccountingRow = Omit<PriorDuplicateCandidate, 'tipo_correspondencia'> & { dados_originais: Record<string, unknown>; fingerprint: string };
async function findHistoricalDuplicates(db: { query: typeof pool.query }, rows: ContabilLancamento[]): Promise<Map<string, PriorDuplicateCandidate[]>> {
  if (!rows.length) return new Map();
  const fingerprints = [...new Set(rows.map(row => row.fingerprint))];
  const dates = [...new Set(rows.map(row => row.dataConta).filter((date): date is string => Boolean(date)))];
  const historical = await db.query<HistoricalAccountingRow>(`SELECT l.id,l.importacao_id,l.fingerprint,l.planilha_original,l.linha_original,l.data_lancamento::text,l.data_conta::text,l.nota_original,l.controle_original,l.codigo_produto_original,l.produto_original,l.quantidade::text,l.valor_total::text,l.dados_originais,i.arquivo_nome FROM lancamentos_contabeis l JOIN importacoes_contabeis i ON i.id=l.importacao_id WHERE i.status<>'CANCELADA' AND (l.fingerprint=ANY($1::char(64)[]) OR l.data_conta=ANY($2::date[]))`, [fingerprints, dates]);
  const bySignature = new Map<string, Array<{ candidate: PriorDuplicateCandidate; fingerprint: string }>>();
  const byFingerprint = new Map<string, PriorDuplicateCandidate[]>();
  for (const row of historical.rows) {
    const signature = normalizedAccountingCandidateSignature({ ...row, dadosOriginais: row.dados_originais });
    const candidate: PriorDuplicateCandidate = { id: row.id, importacao_id: row.importacao_id, arquivo_nome: row.arquivo_nome, planilha_original: row.planilha_original, linha_original: row.linha_original, data_lancamento: row.data_lancamento, data_conta: row.data_conta, nota_original: row.nota_original, fornecedor_original: originalField(row.dados_originais, ['FORNECEDOR', 'RAZAO SOCIAL', 'NOME FORNECEDOR', 'EMITENTE']), controle_original: row.controle_original, codigo_produto_original: row.codigo_produto_original, produto_original: row.produto_original, quantidade: row.quantidade, valor_unitario: originalField(row.dados_originais, ['VALOR UNITARIO', 'VALOR UNIT?RIO']), valor_total: row.valor_total, assinatura_normalizada: signature, tipo_correspondencia: 'NORMALIZADA' };
    bySignature.set(signature, [...(bySignature.get(signature) ?? []), { candidate, fingerprint: row.fingerprint }]);
    if (fingerprints.includes(row.fingerprint)) byFingerprint.set(row.fingerprint, [...(byFingerprint.get(row.fingerprint) ?? []), candidate]);
  }
  const result = new Map<string, PriorDuplicateCandidate[]>();
  for (const row of rows) {
    const exact = byFingerprint.get(row.fingerprint) ?? [];
    const exactIds = new Set(exact.map(candidate => candidate.id));
    const normalized = (bySignature.get(normalizedAccountingCandidateSignature(row)) ?? []).filter(match => !exactIds.has(match.candidate.id)).map(match => match.candidate);
    const matches = [...exact.map(candidate => ({ ...candidate, tipo_correspondencia: 'FINGERPRINT' as const })), ...normalized];
    if (matches.length) result.set(row.identificadorOcorrencia, matches);
  }
  return result;
}
async function refreshHistoricalDuplicateState(preview: ContabilPreview, rows: ContabilLancamento[], db: { query: typeof pool.query }): Promise<void> {
  const matches = await findHistoricalDuplicates(db, rows);
  for (const item of preview.itens.filter(value => !value.importado_em)) {
    const candidates = matches.get(item.identificador_ocorrencia) ?? [];
    const candidateIds = candidates.map(candidate => candidate.id).sort();
    const reviewedIds = [...(item.ids_correspondencias_revisadas ?? [])].sort();
    const fingerprintConflict = candidates.some(candidate => candidate.tipo_correspondencia === 'FINGERPRINT');
    if (item.duplicidade_revisada && (JSON.stringify(candidateIds) !== JSON.stringify(reviewedIds) || fingerprintConflict && item.decisao_duplicidade === 'APROVADA')) {
      item.duplicidade_revisada = false;
      item.decisao_duplicidade = null;
      item.revisada_por = null;
      item.ids_correspondencias_revisadas = [];
    }
    item.correspondencias_anteriores = candidates;
    item.duplicado_em_importacao_anterior = candidates.length > 0;
    item.status_duplicidade = preview.arquivo_ja_importado || fingerprintConflict ? 'COMPROVADA' : candidates.length || item.duplicado_no_arquivo ? 'POSSIVEL' : 'NOVO';
    item.bloqueios_decisao = manualDecisionBlocks({ ...item, duplicado_no_arquivo: item.duplicado_no_arquivo && !item.duplicidade_revisada, duplicado_em_importacao_anterior: item.duplicado_em_importacao_anterior && !item.duplicidade_revisada });
    const reasons = (item.motivo_pendencia ?? '').split(',').filter(reason => !['DUPLICADO_EM_IMPORTACAO_ANTERIOR', 'POSSIVEL_DUPLICIDADE_NO_ARQUIVO', 'POSSIVEL_DUPLICIDADE_EM_IMPORTACAO_ANTERIOR'].includes(reason));
    if (!item.duplicidade_revisada && item.duplicado_em_importacao_anterior) reasons.push(fingerprintConflict ? 'DUPLICADO_EM_IMPORTACAO_ANTERIOR' : 'POSSIVEL_DUPLICIDADE_EM_IMPORTACAO_ANTERIOR');
    if (!item.duplicidade_revisada && item.duplicado_no_arquivo) reasons.push('POSSIVEL_DUPLICIDADE_NO_ARQUIVO');
    item.motivo_pendencia = reasons.join(',') || null;
  }
}
function hasRecordedManualArlaReview(item: ContabilPreviewItem): boolean {
  return Boolean(item.revisado_por && item.justificativa_revisao?.trim()) && item.classificacao !== 'PENDENTE' && item.destinacao_revisao !== 'PENDENTE';
}
function arlaDecisionMismatch(item: ContabilPreviewItem, row: ContabilLancamento, policy: 'SAIDA' | 'TRANSFERENCIA' | 'NAO_PREVISTA'): { motivo: string; acao: string } | null {
  if (policy === 'TRANSFERENCIA') {
    const safe = item.natureza_revisao === 'FORA_ESCOPO' && item.destinacao_revisao === 'FORA_DO_ESCOPO' && item.classificacao === 'PENDENTE' && item.despesa_compartilhada_status === 'DESCONSIDERADA';
    return safe ? null : { motivo: 'A transferência de ARLA foi classificada ou mantida como elegível por uma prévia antiga.', acao: 'Desconsiderar a transferência segundo a regra vigente; não é permitido classificá-la como custo.' };
  }
  if (policy === 'NAO_PREVISTA') {
    if (hasRecordedManualArlaReview(item)) return null;
    const alreadyPending = item.revisao_status !== 'RESOLVIDA' && (item.natureza_revisao === 'PENDENTE' || item.destinacao_revisao === 'PENDENTE' || item.classificacao === 'PENDENTE');
    return alreadyPending ? null : { motivo: 'O tipo de movimentação de ARLA não é coberto pela regra automática vigente e a prévia antiga não registra revisão manual válida.', acao: 'Revisar manualmente natureza, destinação e classificação antes de confirmar.' };
  }
  if (hasRecordedManualArlaReview(item) && item.despesa_compartilhada_status === 'APROVADA' && !item.frota_id) return null;
  const suggestion = suggestContabilReview(row.produtoOriginal, row.planoContasOriginal, row.subcentroOriginal, Boolean(item.frota_id), row, ARLA_RULE_VERSION);
  const statusIsShared = row.despesaCompartilhadaStatus === 'AGUARDANDO_DECISAO';
  const sharedEligible = statusIsShared && item.bloqueios_decisao.length === 0;
  const expectedClassification = suggestion.classificacao !== 'PENDENTE' && (suggestion.destinacao === 'FORA_DO_ESCOPO' || suggestion.destinacao === 'ESTOQUE_ALMOXARIFADO' || statusIsShared || Boolean(item.frota_id)) ? suggestion.classificacao : 'PENDENTE';
  const expectedSharedStatus = sharedEligible ? 'APROVADA' : row.despesaCompartilhadaStatus;
  const matches = item.natureza_revisao === suggestion.natureza && item.destinacao_revisao === suggestion.destinacao && item.classificacao === expectedClassification && item.despesa_compartilhada_status === expectedSharedStatus;
  return matches ? null : { motivo: 'A classificação desta saída de ARLA foi gravada por uma regra anterior e diverge da política vigente.', acao: 'Revisar explicitamente a classificação atual, preservando a frota e a obra já selecionadas quando continuarem aplicáveis.' };
}
function setArlaIssueBlock(item: ContabilPreviewItem): void {
  item.bloqueios_decisao = item.bloqueios_decisao.filter(block => block.codigo !== 'ARLA_RULE_REVIEW_REQUIRED');
  if (item.incompatibilidade_regra_arla32?.status === 'PENDENTE') item.bloqueios_decisao.push({ codigo: 'ARLA_RULE_REVIEW_REQUIRED', mensagem: item.incompatibilidade_regra_arla32.motivo });
}
function revalidateArlaPreview(preview: ContabilPreview, rows: ContabilLancamento[]): void {
  const now = new Date().toISOString();
  if (preview.regra_arla32 !== ARLA_RULE_VERSION) {
    if (preview.regra_arla32_na_criacao === undefined) preview.regra_arla32_na_criacao = preview.regra_arla32 ?? null;
    preview.regra_arla32_revalidada_em = now;
    preview.regra_arla32 = ARLA_RULE_VERSION;
  }
  for (const item of preview.itens) {
    if (item.importado_em) continue;
    const row = rows.find(candidate => candidate.identificadorOcorrencia === item.identificador_ocorrencia);
    if (!row) throw new ContabilidadeImportError(409, 'Não foi possível revalidar a regra ARLA sem identidade de ocorrência segura.', 'PREVIEW_IDENTITY_UNRESOLVED');
    const policy = arlaPolicy(row, ARLA_RULE_VERSION);
    if (!policy) { delete item.politica_arla32; if (item.incompatibilidade_regra_arla32?.status === 'PENDENTE') item.incompatibilidade_regra_arla32.status = 'REGULARIZADA'; setArlaIssueBlock(item); continue; }
    item.politica_arla32 = policy;
    const mismatch = arlaDecisionMismatch(item, row, policy);
    if (mismatch && item.incompatibilidade_regra_arla32?.status !== 'PENDENTE') {
      item.incompatibilidade_regra_arla32 = { status: 'PENDENTE', politica_atual: policy, natureza_anterior: item.natureza_revisao, destinacao_anterior: item.destinacao_revisao, classificacao_anterior: item.classificacao, despesa_compartilhada_anterior: item.despesa_compartilhada_status, motivo: mismatch.motivo, acao_necessaria: mismatch.acao };
    } else if (mismatch && item.incompatibilidade_regra_arla32) {
      item.incompatibilidade_regra_arla32.politica_atual = policy;
      item.incompatibilidade_regra_arla32.motivo = mismatch.motivo;
      item.incompatibilidade_regra_arla32.acao_necessaria = mismatch.acao;
    }
    setArlaIssueBlock(item);
  }
  const affected = preview.itens.filter(item => !item.importado_em && item.incompatibilidade_regra_arla32?.status === 'PENDENTE');
  if (affected.length) { preview.encerrada = false; preview.aviso_regra_arla32 = `${affected.length} lançamento(s) de ARLA não podem ser confirmados até a regularização explícita da regra vigente. As classificações anteriores e os demais itens foram preservados.`; }
  else if (preview.regra_arla32_na_criacao !== undefined && preview.regra_arla32_na_criacao !== ARLA_RULE_VERSION) preview.aviso_regra_arla32 = 'Este rascunho antigo foi revalidado com a regra vigente. Decisões manuais compatíveis e lançamentos já confirmados foram preservados.';
  else delete preview.aviso_regra_arla32;
}
type StoredPreview = { identityUpgraded?: boolean; token: string; buffer: Buffer; arquivoNome: string; hash: string; parsedHash: string; preview: ContabilPreview; expiresAt: number; result?: ContabilImportResumo };
const duplicateReviewsInFlight = new Set<string>();

async function loadPersistentPreview(token: string, db: { query: typeof pool.query } = pool, lock = false, actor?: AuthenticatedRequestUser): Promise<StoredPreview> {
  const result = await db.query(
    'SELECT token, arquivo_nome, arquivo_original, hash_arquivo, hash_lancamentos, previa, resultado, status, criado_por FROM previas_contabeis WHERE token=$1' + (lock ? ' FOR UPDATE' : ''),
    [token]
  );
  const row = result.rows[0];
  if (!row || row.status === 'CANCELADA' || (actor && actor.role !== 'ADMIN' && (actor.role !== 'OPERADOR' || row.criado_por !== actor.id))) {
    throw new ContabilidadeImportError(404, 'Previa contabil nao encontrada ou cancelada.');
  }
  const preview = row.previa as ContabilPreview;
  const parsedRows = parseContabilidade(row.arquivo_original, row.arquivo_nome);
  let identityUpgraded = false;
  if (preview.itens.length !== parsedRows.length) throw new ContabilidadeImportError(409, 'Não foi possível reconstruir com segurança a identidade deste rascunho antigo.', 'PREVIEW_IDENTITY_UNRESOLVED');
  for (let index = 0; index < preview.itens.length; index++) {
    const item = preview.itens[index]!; const source = parsedRows[index]!;
    if (item.linha_original !== source.linhaOriginal) throw new ContabilidadeImportError(409, 'A ordem de origem do rascunho antigo não corresponde ao arquivo; identidade não reconstruível.', 'PREVIEW_IDENTITY_UNRESOLVED');
    if (!item.identificador_ocorrencia) { item.identificador_ocorrencia = source.identificadorOcorrencia; item.planilha_original = source.planilhaOriginal; item.planilha_indice = source.planilhaIndice; identityUpgraded = true; }
  }
  return {
    token: row.token,
    buffer: row.arquivo_original,
    arquivoNome: row.arquivo_nome,
    hash: row.hash_arquivo,
    parsedHash: row.hash_lancamentos,
    preview,
    identityUpgraded,
    expiresAt: Number.MAX_SAFE_INTEGER,
    result: row.resultado ?? undefined
  };
}

async function savePersistentPreview(stored: StoredPreview, actor: AuthenticatedRequestUser | undefined, db: { query: typeof pool.query }): Promise<void> {
  const result = await db.query(
    "UPDATE previas_contabeis SET previa=$2::jsonb, atualizado_por=$3, atualizado_em=NOW(), versao=versao+1 WHERE token=$1 AND status IN ('EM_REVISAO','PARCIALMENTE_IMPORTADA')",
    [stored.token, JSON.stringify(stored.preview), actor?.username ?? null]
  );
  if (result.rowCount !== 1) {
    throw new ContabilidadeImportError(409, 'Esta previa nao esta disponivel para revisao.');
  }
}

async function withPreviewTransaction<T>(token: string, actor: AuthenticatedRequestUser | undefined, operation: (stored: StoredPreview, client: import('pg').PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const stored = await loadPersistentPreview(token, client, true, actor);
    const result = await operation(stored, client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

export async function listContabilidadePreviews(actor: AuthenticatedRequestUser) {
  const result = await pool.query(
    "SELECT token, arquivo_nome, status, criado_por, atualizado_por, criado_em, atualizado_em, versao, previa->'periodo' AS periodo, previa->'total' AS total, previa->'pendentes' AS pendentes, previa->'total_elegivel' AS total_elegivel FROM previas_contabeis WHERE status IN ('EM_REVISAO', 'PARCIALMENTE_IMPORTADA') AND ($1::boolean OR criado_por=$2) ORDER BY atualizado_em DESC",
    [actor.role === 'ADMIN', actor.id]
  );
  return result.rows;
}

export async function getContabilidadePreview(token: string, actor: AuthenticatedRequestUser): Promise<ContabilPreview> {
  return withPreviewTransaction(token, actor, async (stored, client) => {
  const before = structuredClone(stored.preview);
  if (stored.result) throw new ContabilidadeImportError(409, 'Esta previa ja foi confirmada.');
  const existingImport = (await client.query<{ id: string }>('SELECT id FROM importacoes_contabeis WHERE hash_arquivo=$1', [stored.hash])).rows[0];
  stored.preview.arquivo_ja_importado = Boolean(existingImport && existingImport.id !== stored.preview.importacao_id);
  const duplicateRows = parseContabilidade(stored.buffer, stored.arquivoNome);
  for (const item of stored.preview.itens.filter(value => !value.importado_em && value.frota_id)) {
    item.frota_inativa = !(await client.query("SELECT id FROM frotas WHERE id=$1 AND status='ATIVO'", [item.frota_id])).rowCount;
  }
  reevaluatePendingFinancialClassification(stored.preview, duplicateRows);
  await refreshHistoricalDuplicateState(stored.preview, duplicateRows, client);
  for (const item of stored.preview.itens) await syncContabilObra(item,client);
  revalidateArlaPreview(stored.preview, duplicateRows);
  refreshPreviewSummary(stored.preview);
  updatePartialProgress(stored.preview);
  if (!stored.preview.encerrada && (stored.identityUpgraded || !isDeepStrictEqual(before,stored.preview))) await savePersistentPreview(stored,actor,client);
  return stored.preview;
  });
}

export async function cancelContabilidadePreview(token: string, actor?: AuthenticatedRequestUser) {
  if (actor?.role !== 'ADMIN') throw new ContabilidadeImportError(403, 'Apenas ADMIN pode cancelar uma previa.');
  return withPreviewTransaction(token, actor, async (stored, client) => {
    const result = await client.query(
      "UPDATE previas_contabeis SET status='CANCELADA', atualizado_por=$2, atualizado_em=NOW(), versao=versao+1 WHERE token=$1 AND status='EM_REVISAO'",
      [token, actor.username]
    );
    if (result.rowCount !== 1) throw new ContabilidadeImportError(409, 'Esta previa nao pode ser cancelada.');
    await recordAudit({ actor, acao: 'CANCELAR', modulo: 'IMPORTACOES_CONTABEIS', entidade: 'previa_contabil', entidadeId: token, dadosPosteriores: { arquivo_nome: stored.arquivoNome, status: 'CANCELADA' } }, client);
    return { status: 'CANCELADA' };
  });
}

async function resolveFleet(client: { query: typeof pool.query }, subcentro: string | null, code: string | null): Promise<{ id: string | null; match: ContabilFleetMatch }> {
  const normalized = normalizeSubcentro(subcentro);
  if (normalized === 'FROTAS DIVERSAS') return { id: null, match: 'PENDENTE' };
  if (!normalized) return { id: null, match: 'PENDENTE' };
  const fleetKey = (value: string | null): string => normalizeSubcentro(value).replace(/^FROTA\s+/, '').replace(/[\s-]+/g, '');
  const normalizedKey = fleetKey(normalized);
  const codeKey = fleetKey(code);
  const candidates = [...new Set([normalizedKey, codeKey].filter(Boolean))];
  const exact = await client.query<FleetRef>('SELECT id,codigo FROM frotas WHERE upper(regexp_replace(btrim(codigo), \'[[:space:]-]+\', \'\', \'g\')) = ANY($1::text[]) AND status=\'ATIVO\'', [candidates.filter(Boolean).map(value => value.replace(/[\s-]+/g, ''))]);
  if (exact.rows.length === 1) return { id: exact.rows[0]!.id, match: 'EXATA' };
  if (exact.rows.length > 1) return { id: null, match: 'PENDENTE' };
  const canonicalAlias = await client.query<AliasRef>(`SELECT a.frota_id,a.identificador_normalizado FROM frota_identificadores_externos a JOIN frotas f ON f.id=a.frota_id AND f.status='ATIVO' WHERE a.origem='CONTABILIDADE' AND regexp_replace(upper(a.identificador_normalizado), '[[:space:]-]+', '', 'g')=$1`, [normalizedKey]);
  if (canonicalAlias.rows.length === 1) return { id: canonicalAlias.rows[0]!.frota_id, match: 'ALIAS' };
  if (canonicalAlias.rows.length > 1) return { id: null, match: 'PENDENTE' };
  const alias = await client.query<AliasRef>(`SELECT a.frota_id,a.identificador_normalizado FROM frota_identificadores_externos a JOIN frotas f ON f.id=a.frota_id AND f.status='ATIVO' WHERE a.origem='CONTABILIDADE' AND a.identificador_normalizado=$1`, [normalized]);
  if (alias.rows.length === 1) return { id: alias.rows[0]!.frota_id, match: 'ALIAS' };
  if (alias.rows.length > 1 || exact.rows.length > 1) return { id: null, match: 'PENDENTE' };
  if (code && normalizeSubcentro(code) !== normalized) {
    const canonicalCodeAlias = await client.query<AliasRef>(`SELECT a.frota_id,a.identificador_normalizado FROM frota_identificadores_externos a JOIN frotas f ON f.id=a.frota_id AND f.status='ATIVO' WHERE a.origem='CONTABILIDADE' AND regexp_replace(upper(a.identificador_normalizado), '[[:space:]-]+', '', 'g')=$1`, [fleetKey(code)]);
    if (canonicalCodeAlias.rows.length === 1) return { id: canonicalCodeAlias.rows[0]!.frota_id, match: 'ALIAS' };
    if (canonicalCodeAlias.rows.length > 1) return { id: null, match: 'PENDENTE' };
    const codeAlias = await client.query<AliasRef>(`SELECT a.frota_id,a.identificador_normalizado FROM frota_identificadores_externos a JOIN frotas f ON f.id=a.frota_id AND f.status='ATIVO' WHERE a.origem='CONTABILIDADE' AND a.identificador_normalizado=$1`, [normalizeSubcentro(code)]);
    if (codeAlias.rows.length === 1) return { id: codeAlias.rows[0]!.frota_id, match: 'ALIAS' };
  }
  return { id: null, match: 'PENDENTE' };
}

const pendingReason = (row: ContabilLancamento, match: ContabilFleetMatch, duplicate: boolean, duplicatePrevious: boolean, decision?: ContabilDespesaCompartilhadaStatus, reviewStatus?: ContabilReviewStatus): string | null => [row.combustivelStatus === 'AMBIGUO' ? 'COMBUSTIVEL_AMBIGUO' : null, row.despesaCompartilhadaStatus === 'AGUARDANDO_DECISAO' && decision !== 'APROVADA' && decision !== 'DESCONSIDERADA' ? 'DESPESA_COMPARTILHADA_AGUARDANDO_DECISAO' : null, match === 'PENDENTE' && normalizeSubcentro(row.subcentroOriginal) !== 'FROTAS DIVERSAS' && row.despesaCompartilhadaStatus !== 'AGUARDANDO_DECISAO' && row.despesaCompartilhadaStatus !== 'FORA_ESCOPO_COMBUSTIVEL' && !isReviewResolved(reviewStatus) ? 'FROTA_NAO_IDENTIFICADA' : null, !row.dataConta ? 'DATA_CONTA_NAO_INFORMADA' : row.dataConta < CONTABILIDADE_INICIO_OPERACAO ? 'COMPETENCIA_ANTERIOR_A_NOVEMBRO_2026' : null, row.valorTotalInvalido || row.valorTotal === null ? 'VALOR_TOTAL_INVALIDO' : null, duplicate ? 'POSSIVEL_DUPLICIDADE_NO_ARQUIVO' : null, duplicatePrevious ? 'POSSIVEL_DUPLICIDADE_EM_IMPORTACAO_ANTERIOR' : null].filter(Boolean).join(',') || null;

function itemParams(importacaoId: string, row: ContabilLancamento, fleet: { id: string | null; match: ContabilFleetMatch }, status = row.despesaCompartilhadaStatus, actorId: string | null = null, review?: ContabilReviewDecision, arlaVersion = 1) {
  const decided = status === 'APROVADA' || status === 'DESCONSIDERADA';
  const suggestion = suggestContabilReview(row.produtoOriginal, row.planoContasOriginal, row.subcentroOriginal, fleet.match !== 'PENDENTE', row, arlaVersion);
  const autoResolved = suggestion.destinacao === 'FORA_DO_ESCOPO' || suggestion.destinacao === 'ESTOQUE_ALMOXARIFADO' || (suggestion.classificacao !== 'PENDENTE' && suggestion.destinacao !== 'PENDENTE' && fleet.match !== 'PENDENTE');
  const reviewStatus = review?.status ?? (autoResolved || decided ? 'RESOLVIDA' : 'PENDENTE');
  return [importacaoId, row.fingerprint, row.planilhaOriginal, row.planilhaIndice, row.linhaOriginal, JSON.stringify(row.dadosOriginais), row.controleOriginal, row.dataLancamento, row.dataConta, row.notaOriginal, row.codigoProdutoOriginal, row.produtoOriginal, row.tipoMovimentacaoOriginal, row.quantidade, row.valorUnitario, row.valorTotal, row.subcentroCodigoOriginal, row.subcentroOriginal, row.planoContasCodigoOriginal, row.planoContasOriginal, row.categoriaContabil, row.classificacao, fleet.id, fleet.match, pendingReason(row, fleet.match, false, false, status, reviewStatus), status, decided ? actorId : null, decided ? new Date() : null, review?.natureza ?? suggestion.natureza, review?.destinacao ?? suggestion.destinacao, reviewStatus, review?.justificativa ?? null, review ? actorId : null, review ? new Date() : null, review ? 'REVISAO_MANUAL' : 'AUTOMATICA'];
}

export type DuplicateReviewDecision = { linhaOriginal: number; linhasRelacionadas: number[]; candidateIds?: string[] };
type ContabilReviewDecision = { status: ContabilReviewStatus; natureza: ContabilReviewNature; destinacao: ContabilReviewDestination; classificacao: ContabilClassification; frotaId?: string | null; justificativa: string; };
function decisionForRow(decisions: Map<string | number, ContabilDecisionValue> | undefined, row: ContabilLancamento, allRows: ContabilLancamento[]): ContabilDecisionValue | undefined {
  const byOccurrence = decisions?.get(row.identificadorOcorrencia); if (byOccurrence) return byOccurrence;
  const lineMatches = allRows.filter(candidate => candidate.linhaOriginal === row.linhaOriginal);
  if (lineMatches.length > 1 && decisions?.has(row.linhaOriginal)) throw new ContabilidadeImportError(409, 'O número de linha é ambíguo entre abas; atualize o cliente para usar identificador de ocorrência.', 'AMBIGUOUS_LEGACY_LINE');
  return decisions?.get(row.linhaOriginal);
}
function selectOccurrences<T extends { linha_original?: number; linhaOriginal?: number; identificador_ocorrencia?: string; identificadorOcorrencia?: string }>(rows: T[], selectors: Array<string | number>): T[] {
  const selected: T[] = [];
  for (const selector of new Set(selectors)) {
    if (typeof selector === 'string') { const item = rows.find(row => (row.identificadorOcorrencia ?? row.identificador_ocorrencia) === selector); if (!item) throw new ContabilidadeImportError(404, 'Ocorrência não pertence a esta importação.', 'PREVIEW_ITEM_NOT_FOUND'); selected.push(item); }
    else { const matches = rows.filter(row => (row.linhaOriginal ?? row.linha_original) === selector); if (matches.length !== 1) throw new ContabilidadeImportError(matches.length ? 409 : 404, matches.length ? 'Número de linha ambíguo; informe o identificador da ocorrência.' : 'Linha não encontrada.', matches.length ? 'AMBIGUOUS_LEGACY_LINE' : 'PREVIEW_ITEM_NOT_FOUND'); selected.push(matches[0]!); }
  }
  return selected;
}
function selectOccurrencesPartially<T extends { linha_original?: number; linhaOriginal?: number; identificador_ocorrencia?: string; identificadorOcorrencia?: string }>(rows: T[], selectors: Array<string | number>): Array<T | undefined> {
  return [...new Set(selectors)].map(selector => {
    if (typeof selector === 'string') return rows.find(row => (row.identificadorOcorrencia ?? row.identificador_ocorrencia) === selector);
    const matches = rows.filter(row => (row.linhaOriginal ?? row.linha_original) === selector);
    return matches.length === 1 ? matches[0] : undefined;
  });
}
type ContabilDecisionValue = { obra?: ContabilObraLink; status: ContabilDespesaCompartilhadaStatus; frotaId?: string | null; duplicateReview?: DuplicateReviewDecision; duplicateCandidateIds?: string[]; duplicateDecision?: 'APROVADA' | 'DESCONSIDERADA'; review?: ContabilReviewDecision };

async function assertPeriodCanBeImported(client: { query: typeof pool.query }): Promise<void> {
  const unknown = await client.query<{ total: number }>("SELECT count(*)::int AS total FROM importacoes_contabeis WHERE status <> 'CANCELADA' AND (periodo_inicio IS NULL OR periodo_fim IS NULL)");
  if (Number(unknown.rows[0]?.total ?? 0) > 0) throw new ContabilidadeImportError(409, 'Existem importações anteriores sem período reconciliado. A confirmação está bloqueada.', 'LEGACY_PERIODS_UNRECONCILED');
}

export async function importContabilidade(buffer: Buffer, arquivoNome: string, periodInput: AccountingPeriod, actor?: AuthenticatedRequestUser, decisions?: Map<string | number, ContabilDecisionValue>, externalClient?: import('pg').PoolClient, partial?: { lines?: number[]; occurrences?: string[]; importId?: string }, arlaVersion = ARLA_RULE_VERSION): Promise<ContabilImportResumo> {
  let period: AccountingPeriod;
  try { period = parseAccountingPeriod(periodInput?.inicio, periodInput?.fim, CONTABILIDADE_INICIO_OPERACAO); }
  catch (error) { throw new ContabilidadeImportError(400, (error as Error).message, 'INVALID_ACCOUNTING_PERIOD'); }
  const hash = fileHash(buffer);
  const allRows = parseContabilidade(buffer, arquivoNome);
  const selectedKeys = partial?.occurrences;
  const selectedRows = selectedKeys ? selectOccurrences(allRows, selectedKeys) : partial?.lines ? selectOccurrences(allRows, partial.lines) : null;
  const rows = selectedRows ?? allRows;
  for (const row of rows) {
    const policy = arlaPolicy(row, arlaVersion);
    const decision = decisionForRow(decisions, row, allRows);
    if (policy === 'TRANSFERENCIA' && (decision?.status !== 'DESCONSIDERADA' || decision.review && (decision.review.natureza !== 'FORA_ESCOPO' || decision.review.destinacao !== 'FORA_DO_ESCOPO' || decision.review.classificacao !== 'PENDENTE'))) throw new ContabilidadeImportError(409, 'Transferências de ARLA 32 devem ser desconsideradas e não podem gerar custo.', 'ARLA_TRANSFER_BLOCKED');
    if (policy === 'NAO_PREVISTA' && (!decision?.review || decision.review.classificacao === 'PENDENTE' || decision.review.destinacao === 'PENDENTE' || !decision.review.justificativa.trim())) throw new ContabilidadeImportError(409, 'Movimentação de ARLA 32 não prevista; exige revisão manual explícita.', 'ARLA_MOVEMENT_NOT_SUPPORTED');
  }
  if (rows.some(row => accountingDateOutsidePeriod(row.dataConta, period) || !row.dataConta || row.dataConta < CONTABILIDADE_INICIO_OPERACAO)) throw new ContabilidadeImportError(409, 'Ha lancamentos com Data Conta ausente ou fora do periodo informado.', 'INVALID_ACCOUNTING_PERIOD');
  if (rows.some(row => row.valorTotalInvalido || row.valorTotal === null)) throw new ContabilidadeImportError(409, 'Ha lancamentos com valor total ausente ou invalido.', 'INVALID_TOTAL_VALUE');
  if (rows.some(row => row.combustivelStatus === 'AMBIGUO')) throw new ContabilidadeImportError(409, 'Ha lancamentos com classificacao de combustivel ambigua.', 'AMBIGUOUS_FUEL_CLASSIFICATION');
  for (const [occurrenceId, duplicate] of duplicateOccurrenceKeys(allRows)) {
    if (selectedKeys && !selectedKeys.includes(occurrenceId)) continue;
    const sourceRow = allRows.find(row => row.identificadorOcorrencia === occurrenceId)!;
    const decision = decisionForRow(decisions, sourceRow, allRows);
    const review = decision?.duplicateReview;
    const actualLines = JSON.stringify([...duplicate.lines].sort((a, b) => a - b));
    const reviewedLines = review ? JSON.stringify([...review.linhasRelacionadas].sort((a, b) => a - b)) : '';
    if (!review || reviewedLines !== actualLines) throw new ContabilidadeImportError(409, 'A ocorrência ' + occurrenceId + ' possui possível repetição no arquivo e exige decisão ADMIN individual.', 'DUPLICATE_IN_FILE');
  }
  const client = externalClient ?? await pool.connect();
  let transactionOpen = false;
  try {
    if (!externalClient) { await client.query('BEGIN'); transactionOpen = true; }
    await client.query("SELECT pg_advisory_xact_lock(hashtext('osgestor-contabilidade-periodos'))");
    const existing = await client.query<{ id: string }>('SELECT id FROM importacoes_contabeis WHERE hash_arquivo=$1', [hash]);
    if (partial && existing.rows[0]?.id !== partial.importId) throw new ContabilidadeImportError(409, 'Arquivo já vinculado a outra importação.', 'FILE_ALREADY_IMPORTED');
    if (!partial && existing.rows[0]) { if (!externalClient) { await client.query('ROLLBACK'); transactionOpen = false; } return await getImportResumo(existing.rows[0].id, true, client); }
    await assertPeriodCanBeImported(client);
    const priorMatches = await findHistoricalDuplicates(client, rows);
    for (const row of rows) {
      if (decisionForRow(decisions, row, allRows)?.duplicateDecision === 'DESCONSIDERADA') continue;
      const candidates = priorMatches.get(row.identificadorOcorrencia) ?? [];
      if (!candidates.length) continue;
      const decision = decisionForRow(decisions, row, allRows);
      if (candidates.some(candidate => candidate.tipo_correspondencia === 'FINGERPRINT') && decision?.duplicateDecision !== 'DESCONSIDERADA') {
        throw new ContabilidadeImportError(409, `O fingerprint da linha ${row.linhaOriginal} ja existe em ${candidates.filter(candidate => candidate.tipo_correspondencia === 'FINGERPRINT').map(candidate => `${candidate.arquivo_nome}, linha ${candidate.linha_original}`).join('; ')}. A ocorrencia deve ser desconsiderada.`, 'FINGERPRINT_ALREADY_IMPORTED');
      }
      const expected = candidates.map(candidate => candidate.id).sort();
      const approved = [...(decision?.duplicateCandidateIds ?? [])].sort();
      if (decision?.duplicateDecision !== 'APROVADA' || JSON.stringify(approved) !== JSON.stringify(expected)) throw new ContabilidadeImportError(409, `O lançamento da linha ${row.linhaOriginal} possui correspondência normalizada em importação anterior e precisa de revisão ADMIN atualizada.`, 'POSSIBLE_DUPLICATE_REVIEW_REQUIRED');
    }
    const importacaoId = partial?.importId ?? (await client.query<{ id: string }>('INSERT INTO importacoes_contabeis(arquivo_nome,hash_arquivo,tamanho_bytes,criado_por,periodo_inicio,periodo_fim) VALUES($1,$2,$3,$4,$5::date,$6::date) RETURNING id', [arquivoNome, hash, buffer.length, actor?.id ?? null, period.inicio, period.fim])).rows[0]!.id;
    for (const row of rows) {
      const decision = decisionForRow(decisions, row, allRows);
      if (decision?.duplicateDecision === 'DESCONSIDERADA') continue;
      const policy = arlaPolicy(row, arlaVersion);
      const arlaSharedSalida = policy === 'SAIDA';
      const review = arlaSharedSalida && decision?.review ? { ...decision.review, frotaId: null } : decision?.review;
      const fleet = arlaSharedSalida ? { id: null, match: 'PENDENTE' as ContabilFleetMatch } : review?.frotaId ? { id: review.frotaId, match: 'MANUAL' as ContabilFleetMatch } : await resolveFleet(client, row.subcentroOriginal, row.subcentroCodigoOriginal);
      const automaticSuggestion = suggestContabilReview(row.produtoOriginal, row.planoContasOriginal, row.subcentroOriginal, fleet.match !== 'PENDENTE', row, arlaVersion);
      const automaticClassification: ContabilClassification = automaticSuggestion.classificacao !== 'PENDENTE' && (automaticSuggestion.destinacao === 'FORA_DO_ESCOPO' || automaticSuggestion.destinacao === 'ESTOQUE_ALMOXARIFADO' || row.despesaCompartilhadaStatus === 'AGUARDANDO_DECISAO' || fleet.match !== 'PENDENTE') ? automaticSuggestion.classificacao : 'PENDENTE';
      const effectiveRow = review ? { ...row, classificacao: review.classificacao } : { ...row, classificacao: automaticClassification };
      const destination = arlaSharedSalida ? { id: null, match: 'PENDENTE' as ContabilFleetMatch } : (review?.frotaId ?? decision?.frotaId) ? { id: review?.frotaId ?? decision?.frotaId ?? null, match: 'MANUAL' as ContabilFleetMatch } : fleet;
      const persistedStatus = arlaSharedSalida ? 'APROVADA' as const : decision?.status ?? row.despesaCompartilhadaStatus;
      const insertedItem = await client.query<{ id: string }>('INSERT INTO lancamentos_contabeis(importacao_id,fingerprint,planilha_original,planilha_indice,linha_original,dados_originais,controle_original,data_lancamento,data_conta,nota_original,codigo_produto_original,produto_original,tipo_movimentacao_original,quantidade,valor_unitario,valor_total,subcentro_codigo_original,subcentro_original,plano_contas_codigo_original,plano_contas_original,categoria_contabil,classificacao,frota_id,identificacao_frota,motivo_pendencia,despesa_compartilhada_status,decidido_por,decidido_em,natureza_revisao,destinacao_revisao,status_revisao,justificativa_revisao,revisado_por,revisado_em,origem_revisao,decisao_duplicidade,duplicidade_decidida_por,duplicidade_decidida_em) VALUES (' + Array.from({ length: 38 }, (_, index) => '$' + (index + 1)).join(',') + ') RETURNING id', [
         ...itemParams(importacaoId, effectiveRow, destination, persistedStatus, actor?.id ?? null, review, arlaVersion),
         decision?.duplicateDecision ?? null,
         decision?.duplicateDecision ? actor?.id ?? null : null,
         decision?.duplicateDecision ? new Date() : null
       ]);
      const effectiveSuggestion = review ?? automaticSuggestion;
      const status = persistedStatus ?? row.despesaCompartilhadaStatus;
      const linkItem = { ...decision?.obra, frota_id: destination.id, data_conta: row.dataConta, destinacao_revisao: 'destinacao' in effectiveSuggestion ? effectiveSuggestion.destinacao : automaticSuggestion.destinacao, despesa_compartilhada_status: status, decisao_duplicidade: decision?.duplicateDecision ?? null, combustivel_status: row.combustivelStatus };
      if (effectiveRow.classificacao !== 'PENDENTE' && ['NAO_COMPARTILHADA','APROVADA'].includes(status) && requiresObra(linkItem)) {
        await syncContabilObra(linkItem, client);
        if (!linkItem.obra_id || !(await client.query('SELECT id FROM obras WHERE id=$1 FOR SHARE',[linkItem.obra_id])).rowCount) throw new ContabilidadeImportError(409,'Custo efetivo exige obra vinculada.','OBRA_REQUIRED');
        await client.query('UPDATE lancamentos_contabeis SET obra_id=$2,origem_vinculo_obra=$3,data_referencia_obra=$4,data_referencia_obra_estimada=$5,evidencia_vinculo_obra=$6::jsonb WHERE id=$1',[insertedItem.rows[0]!.id,linkItem.obra_id,linkItem.origem_vinculo_obra,linkItem.data_referencia_obra,linkItem.data_referencia_obra_estimada,JSON.stringify(linkItem.evidencia_vinculo_obra)]);
      }
      if (arlaPolicy(row, arlaVersion)) {
        await client.query('UPDATE lancamentos_contabeis SET motivo_decisao=$2 WHERE id=$1', [insertedItem.rows[0]!.id, ARLA_RULE_MARKER]);
        await recordAudit({ actor, acao: 'EDITAR', modulo: 'IMPORTACOES_CONTABEIS', entidade: 'regra_arla32', entidadeId: insertedItem.rows[0]!.id, dadosPosteriores: { regra: ARLA_RULE_MARKER, politica: arlaPolicy(row, arlaVersion), origem: 'AUTOMATICA', linha_original: row.linhaOriginal } }, client);
      }
      if (review) await client.query('INSERT INTO lancamentos_contabeis_revisoes(lancamento_id,importacao_id,natureza_nova,destinacao_nova,classificacao_nova,frota_nova,justificativa,decidido_por,origem) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)', [insertedItem.rows[0]!.id, importacaoId, review.natureza, review.destinacao, review.classificacao, review.frotaId ?? destination.id, review.justificativa, actor?.id ?? null, 'REVISAO_MANUAL']);
    }
    await recordAudit({ actor, acao: 'IMPORTAR', modulo: 'IMPORTACOES_CONTABEIS', entidade: 'importacoes_contabeis', entidadeId: importacaoId, dadosPosteriores: { id: importacaoId, arquivo_nome: arquivoNome, hash_arquivo: hash, periodo_inicio: period.inicio, periodo_fim: period.fim, total: rows.length } }, client);
    if (!externalClient) { await client.query('COMMIT'); transactionOpen = false; }
    return await getImportResumo(importacaoId, false, client);
  } catch (error) {
    if (transactionOpen) await client.query('ROLLBACK').catch(() => undefined);
    const code = (error as { code?: string }).code;
    if (code === '23505') throw new ContabilidadeImportError(409, 'O arquivo ou algum lancamento ja foi importado; a transacao foi revertida.', 'DUPLICATE_PERSISTENCE_CONFLICT');
    throw error;
  } finally { if (!externalClient) client.release(); }
}

const money = (value: number): string => value.toFixed(2);
const originalField = (values: Record<string, unknown>, names: string[]): string | null => {
  const normalize = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Z0-9]+/gi, '').toUpperCase();
  const accepted = names.map(normalize);
  const key = Object.keys(values).find(value => accepted.includes(normalize(value)));
  const result = key === undefined ? null : values[key];
  return result == null || String(result).trim() === '' ? null : String(result).trim();
};
export async function analisarContabilidade(buffer: Buffer, arquivoNome: string, periodInput: AccountingPeriod, actor?: AuthenticatedRequestUser): Promise<ContabilPreview> {
  const arlaVersion = 1;
  let declaredPeriod: AccountingPeriod;
  try { declaredPeriod = parseAccountingPeriod(periodInput?.inicio, periodInput?.fim, CONTABILIDADE_INICIO_OPERACAO); }
  catch (error) { throw new ContabilidadeImportError(400, (error as Error).message, 'INVALID_ACCOUNTING_PERIOD'); }
  const rows = parseContabilidade(buffer, arquivoNome);
  const hash = fileHash(buffer);
  const existing = await pool.query<{ id: string }>('SELECT id FROM importacoes_contabeis WHERE hash_arquivo=$1', [hash]);
  const historicalDuplicates = await findHistoricalDuplicates(pool, rows);
  const repeatedKeys = duplicateOccurrenceKeys(rows);
  const categories: Record<ContabilClassification, number> = { PECAS_EXTERNAS: 0, SERVICOS_TERCEIRIZADOS: 0, PENDENTE: 0 };
  const fleetNames = new Set<string>();
  let duplicateCount = 0; let duplicateValue = 0; let outOfPeriod = 0; let outOfPeriodValue = 0; let eligible = 0;
  const items: ContabilPreviewItem[] = [];
  for (const row of rows) {
    const fleet = await resolveFleet(pool, row.subcentroOriginal, row.subcentroCodigoOriginal);
    const duplicate = repeatedKeys.has(row.identificadorOcorrencia);
    const priorCandidates = historicalDuplicates.get(row.identificadorOcorrencia) ?? [];
    const duplicatePrevious = priorCandidates.length > 0;
    const outsidePeriod = accountingDateOutsidePeriod(row.dataConta, declaredPeriod) || !row.dataConta || row.dataConta < CONTABILIDADE_INICIO_OPERACAO;
    if (duplicate || duplicatePrevious) { duplicateCount += 1; duplicateValue += row.valorTotal ?? 0; }
    if (outsidePeriod) { outOfPeriod += 1; outOfPeriodValue += row.valorTotal ?? 0; }
    if (fleet.id && row.subcentroOriginal) fleetNames.add(row.subcentroOriginal);
    const suggestion = suggestContabilReview(row.produtoOriginal, row.planoContasOriginal, row.subcentroOriginal, fleet.match !== 'PENDENTE', row, arlaVersion);
    const effectiveClassification = suggestion.classificacao !== 'PENDENTE' && (suggestion.destinacao === 'FORA_DO_ESCOPO' || suggestion.destinacao === 'ESTOQUE_ALMOXARIFADO' || row.despesaCompartilhadaStatus === 'AGUARDANDO_DECISAO' || fleet.match !== 'PENDENTE') ? suggestion.classificacao : 'PENDENTE';
    categories[effectiveClassification] += 1;
    const pending = [pendingReason(row, fleet.match, duplicate, duplicatePrevious), outsidePeriod ? 'DATA_CONTA_FORA_DO_PERIODO' : null].filter(Boolean).join(',') || null;
    const autoResolved = suggestion.destinacao === 'FORA_DO_ESCOPO' || suggestion.destinacao === 'ESTOQUE_ALMOXARIFADO' || (suggestion.classificacao !== 'PENDENTE' && suggestion.destinacao !== 'PENDENTE' && fleet.match !== 'PENDENTE');
    const reviewStatus: ContabilReviewStatus = autoResolved || row.despesaCompartilhadaStatus === 'AGUARDANDO_DECISAO' ? 'RESOLVIDA' : 'PENDENTE';
    const previewItem: ContabilPreviewItem = { identificador_ocorrencia: row.identificadorOcorrencia, planilha_original: row.planilhaOriginal, planilha_indice: row.planilhaIndice, linha_original: row.linhaOriginal, produto_original: row.produtoOriginal, plano_contas_original: row.planoContasOriginal, subcentro_original: row.subcentroOriginal, classificacao: effectiveClassification, frota: row.despesaCompartilhadaStatus === 'AGUARDANDO_DECISAO' ? null : row.subcentroOriginal, frota_id: fleet.id, frota_destino: null, identificacao_frota: fleet.match, valor_total: row.valorTotal, data_conta: row.dataConta, motivo_pendencia: pending, duplicado_no_arquivo: duplicate, linhas_duplicadas: repeatedKeys.get(row.identificadorOcorrencia)?.lines ?? [], duplicidade_revisada: false, decisao_duplicidade: null, revisada_por: null, duplicado_em_importacao_anterior: duplicatePrevious, status_duplicidade: existing.rows.length || priorCandidates.some(candidate => candidate.tipo_correspondencia === 'FINGERPRINT') ? 'COMPROVADA' : duplicatePrevious ? 'POSSIVEL' : duplicate ? 'POSSIVEL' : 'NOVO', correspondencias_anteriores: priorCandidates, ids_correspondencias_revisadas: [], fora_periodo_autorizado: outsidePeriod, valor_total_invalido: row.valorTotalInvalido || row.valorTotal === null, bloqueios_decisao: [], despesa_compartilhada_status: row.despesaCompartilhadaStatus, combustivel_status: row.combustivelStatus, revisao_status: reviewStatus, natureza_revisao: suggestion.natureza, destinacao_revisao: suggestion.destinacao, sugestao_revisao: suggestion.motivo, confianca_revisao: suggestion.confianca, justificativa_revisao: null, revisado_por: null, revisado_em: null };
    previewItem.fornecedor_original = originalField(row.dadosOriginais, ['FORNECEDOR', 'RAZAO SOCIAL', 'NOME FORNECEDOR', 'EMITENTE']);
    previewItem.data_lancamento = row.dataLancamento;
    previewItem.motivo_pendencia = [pendingReason(row, fleet.match, duplicate, duplicatePrevious, undefined, reviewStatus), outsidePeriod ? 'DATA_CONTA_FORA_DO_PERIODO' : null].filter(Boolean).join(',') || null;
    previewItem.bloqueios_decisao = manualDecisionBlocks({ ...previewItem, duplicado_em_importacao_anterior: duplicatePrevious && !existing.rows.length });
    const arla = arlaPolicy(row);
    if (arla) previewItem.politica_arla32 = arla;
    if (arla === 'TRANSFERENCIA') {
      previewItem.despesa_compartilhada_status = 'DESCONSIDERADA';
      previewItem.motivo_pendencia = previewItem.bloqueios_decisao.map(block => block.codigo).join(',') || null;
      previewItem.frota_id = null; previewItem.frota = null;
      previewItem.origem_decisao_automatica = ARLA_RULE_MARKER;
    }
    if (arla === 'SAIDA' && row.despesaCompartilhadaStatus === 'AGUARDANDO_DECISAO' && !previewItem.bloqueios_decisao.length) {
      previewItem.despesa_compartilhada_status = 'APROVADA';
      previewItem.classificacao = 'PECAS_EXTERNAS';
      previewItem.revisao_status = 'RESOLVIDA';
      previewItem.motivo_pendencia = null;
      previewItem.frota_id = null; previewItem.frota = null;
      previewItem.origem_decisao_automatica = ARLA_RULE_MARKER;
    }
    await syncContabilObra(previewItem);
    previewItem.nota_original = row.notaOriginal; previewItem.controle_original = row.controleOriginal; previewItem.quantidade = row.quantidade; previewItem.valor_unitario = row.valorUnitario; previewItem.tipo_movimentacao_original = row.tipoMovimentacaoOriginal;
    items.push(previewItem);
  }
  eligible = items.filter(isReadyForAccountingImport).reduce((sum, item) => sum + (item.valor_total ?? 0), 0);
  const dates = rows.map(row => row.dataConta).filter((value): value is string => Boolean(value)).sort();
  const history = await pool.query<{ total: number }>("SELECT count(*)::int total FROM importacoes_contabeis WHERE status <> 'CANCELADA' AND (periodo_inicio IS NULL OR periodo_fim IS NULL)");
  const historyWithoutPeriod = Number(history.rows[0]?.total ?? 0);
  const token = createHash('sha256').update(hash + ':' + Date.now() + ':' + Math.random()).digest('hex');
  const parsedHash = createHash('sha256').update(JSON.stringify(rows.map(row => row.fingerprint))).digest('hex');
  const sharedAwaiting = items.filter(item => item.despesa_compartilhada_status === 'AGUARDANDO_DECISAO').length;
  const sharedApproved = items.filter(item => item.despesa_compartilhada_status === 'APROVADA').length;
  const sharedDisregarded = items.filter(item => item.despesa_compartilhada_status === 'DESCONSIDERADA').length;
  const sharedApprovedValue = items.filter(item => item.despesa_compartilhada_status === 'APROVADA').reduce((sum, item) => sum + (item.valor_total ?? 0), 0);
  const values = summarizeContabilPreviewItems(items);
  const blocked = contabilPreviewBlocksConfirmation(items, outOfPeriod, existing.rows.length > 0, historyWithoutPeriod);
  const preview: ContabilPreview = { token, arquivo_nome: arquivoNome, hash_arquivo: hash, arquivo_ja_importado: existing.rows.length > 0, total: rows.length, periodo: declaredPeriod, intervalo_observado: { inicio: dates[0] ?? null, fim: dates.at(-1) ?? null }, periodo_operacional_inicio: CONTABILIDADE_INICIO_OPERACAO, frotas_identificadas: [...fleetNames], categorias: categories, duplicados: duplicateCount, valor_duplicado: money(duplicateValue), fora_periodo: outOfPeriod, valor_fora_periodo: money(outOfPeriodValue), historico_sem_periodo: historyWithoutPeriod, inconsistencias: items.filter(item => item.motivo_pendencia !== null).length, pendentes: items.filter(item => item.motivo_pendencia !== null).length, valor_pendente_classificacao: money(values.valorPendenteClassificacao), valor_compartilhado_aguardando: money(values.valorCompartilhadoAguardando), valor_excluido_escopo: money(values.valorExcluidoEscopo), compartilhadas_aguardando: sharedAwaiting, compartilhadas_aprovadas: sharedApproved, compartilhadas_desconsideradas: sharedDisregarded, valor_compartilhado_aprovado: money(sharedApprovedValue), confirmacao_bloqueada: blocked, total_elegivel: money(eligible), itens: items, somente_leitura: true };
  preview.regra_arla32 = 1;
  refreshPreviewSummary(preview);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
  await client.query(
    'INSERT INTO previas_contabeis (token, arquivo_nome, arquivo_original, hash_arquivo, hash_lancamentos, previa, criado_por, atualizado_por) VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8)',
    [token, arquivoNome, buffer, hash, parsedHash, JSON.stringify(preview), actor?.id ?? null, actor?.username ?? null]
  );
  if (items.some(item => item.origem_decisao_automatica)) await recordAudit({ actor, acao: 'EDITAR', modulo: 'IMPORTACOES_CONTABEIS', entidade: 'regra_arla32_previa', entidadeId: token, dadosPosteriores: { regra: ARLA_RULE_MARKER, origem: 'AUTOMATICA', quantidade: items.filter(item => item.origem_decisao_automatica).length, decisoes: items.filter(item => item.origem_decisao_automatica).map(item => ({ linha_original: item.linha_original, politica: item.politica_arla32, status: item.despesa_compartilhada_status })) } }, client);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally { client.release(); }
  return preview;
}

export async function confirmarContabilidade(token: string, actor?: AuthenticatedRequestUser): Promise<ContabilImportResumo> {
  return withPreviewTransaction(token, actor, async (stored, client) => {
    if (stored.result) return stored.result;
    if (stored.preview.importacao_id) throw new ContabilidadeImportError(409, 'Continue pela confirmação dos lançamentos prontos.', 'PARTIAL_CONFIRMATION_REQUIRED');
    const result = await confirmStoredPreview(stored, actor, client);
    const updated = await client.query(
      "UPDATE previas_contabeis SET resultado=$2::jsonb, status='CONFIRMADA', atualizado_por=$3, atualizado_em=NOW(), versao=versao+1 WHERE token=$1 AND status='EM_REVISAO'",
      [token, JSON.stringify(result), actor?.username ?? null]
    );
    if (updated.rowCount !== 1) throw new ContabilidadeImportError(409, 'Previa indisponivel para confirmacao.');
    return result;
  });
}

function refreshPreviewSummary(preview: ContabilPreview): void {
  preview.categorias = { PECAS_EXTERNAS: 0, SERVICOS_TERCEIRIZADOS: 0, PENDENTE: 0 };
  for (const item of preview.itens) {
    preview.categorias[item.classificacao]++;
  }
  const pendingItems = preview.itens.filter(item => item.motivo_pendencia !== null || item.bloqueios_decisao.length > 0 || item.combustivel_status === 'AMBIGUO' || item.despesa_compartilhada_status === 'AGUARDANDO_DECISAO' || (item.destinacao_revisao === 'PENDENTE' && !['AGUARDANDO_DECISAO', 'APROVADA'].includes(item.despesa_compartilhada_status)));
  const approved = preview.itens.filter(item => item.despesa_compartilhada_status === 'APROVADA');
  preview.compartilhadas_aguardando = preview.itens.filter(item => item.despesa_compartilhada_status === 'AGUARDANDO_DECISAO').length;
  preview.compartilhadas_aprovadas = approved.length;
  preview.compartilhadas_desconsideradas = preview.itens.filter(item => item.despesa_compartilhada_status === 'DESCONSIDERADA').length;
  preview.valor_compartilhado_aprovado = money(approved.reduce((sum, item) => sum + (item.valor_total ?? 0), 0));
  preview.pendentes = pendingItems.length;
  preview.inconsistencias = pendingItems.length;
  const values = summarizeContabilPreviewItems(preview.itens);
  preview.valor_pendente_classificacao = money(values.valorPendenteClassificacao);
  preview.valor_compartilhado_aguardando = money(values.valorCompartilhadoAguardando);
  preview.valor_excluido_escopo = money(values.valorExcluidoEscopo);
  preview.confirmacao_bloqueada = contabilPreviewBlocksConfirmation(preview.itens, preview.fora_periodo, preview.arquivo_ja_importado, preview.historico_sem_periodo);
  preview.total_elegivel = money(preview.itens.filter(isReadyForAccountingImport).reduce((sum, item) => sum + (item.valor_total ?? 0), 0));
  updatePartialProgress(preview);
}

function reevaluatePendingFinancialClassification(preview: ContabilPreview, rows: ContabilLancamento[]): void {
  for (const item of preview.itens) {
    if (item.importado_em || item.justificativa_revisao || item.classificacao !== 'PENDENTE') continue;
    const row = rows.find(candidate => candidate.identificadorOcorrencia === item.identificador_ocorrencia);
    if (!row || arlaPolicy(row, preview.regra_arla32 ?? ARLA_RULE_VERSION)) continue;
    const hasValidFleet = Boolean(item.frota_id) && !item.frota_inativa;
    const suggestion = suggestContabilReview(row.produtoOriginal, row.planoContasOriginal, row.subcentroOriginal, hasValidFleet, row, preview.regra_arla32 ?? ARLA_RULE_VERSION);
    if (suggestion.classificacao === 'PENDENTE') continue;
    item.classificacao = suggestion.classificacao;
    item.classificacao_financeira = suggestion.classificacao;
    if (item.natureza_revisao === 'PENDENTE' && suggestion.natureza !== 'PENDENTE') item.natureza_revisao = suggestion.natureza;
    if (item.destinacao_revisao === 'PENDENTE' && suggestion.destinacao !== 'PENDENTE') item.destinacao_revisao = suggestion.destinacao;
    if (suggestion.destinacao !== 'PENDENTE' || hasValidFleet) item.revisao_status = 'RESOLVIDA';
    const reasons = (item.motivo_pendencia ?? '').split(',').filter(reason => reason !== 'CLASSIFICACAO_NAO_MAPEADA' && !(hasValidFleet && reason === 'FROTA_NAO_IDENTIFICADA'));
    item.motivo_pendencia = reasons.join(',') || null;
  }
}

const operationalMaterialNatures = new Set<ContabilReviewNature>(['PECAS_MATERIAIS_MANUTENCAO', 'PNEUS', 'OLEOS_LUBRIFICANTES', 'MATERIAIS_ELETRICOS', 'FERRAGENS_PARAFUSOS', 'USO_E_CONSUMO']);

function assertMutable(item: ContabilPreviewItem | undefined, preview: ContabilPreview): void {
  if (preview.encerrada || item?.importado_em) throw new ContabilidadeImportError(409, 'Lançamento já confirmado; edição pelo rascunho bloqueada.', 'ITEM_ALREADY_IMPORTED');
}

function partialSituation(item: ContabilPreviewItem): 'IMPORTADO' | 'PRONTO' | 'PENDENTE' | 'DESCONSIDERADO' {
  if (item.importado_em) return 'IMPORTADO';
  if (item.decisao_duplicidade === 'DESCONSIDERADA') return 'DESCONSIDERADO';
  if (requiresObra(item) && (!item.obra_id || item.obra_invalida)) return 'PENDENTE';
  if (item.politica_arla32 === 'NAO_PREVISTA' && !hasRecordedManualArlaReview(item) && item.revisao_arla32?.status !== 'REGULARIZADA') return 'PENDENTE';
  if (item.incompatibilidade_regra_arla32?.status === 'PENDENTE') return 'PENDENTE';
  if (item.frota_inativa) return 'PENDENTE';
  if (item.bloqueios_decisao.length || item.valor_total_invalido || item.fora_periodo_autorizado || (item.duplicado_em_importacao_anterior && !item.duplicidade_revisada) || (item.duplicado_no_arquivo && !item.duplicidade_revisada) || item.combustivel_status === 'AMBIGUO') return 'PENDENTE';
  if (item.despesa_compartilhada_status === 'DESCONSIDERADA' || item.destinacao_revisao === 'FORA_DO_ESCOPO' || item.destinacao_revisao === 'ESTOQUE_ALMOXARIFADO' || item.combustivel_status === 'FORA_ESCOPO_COMBUSTIVEL') return 'DESCONSIDERADO';
  return isReadyForAccountingImport(item) ? 'PRONTO' : 'PENDENTE';
}

function updatePartialProgress(preview: ContabilPreview): void {
  const count = { IMPORTADO: 0, PRONTO: 0, PENDENTE: 0, DESCONSIDERADO: 0 };
  const cents = { IMPORTADO: 0, PRONTO: 0, PENDENTE: 0, DESCONSIDERADO: 0 };
  for (const item of preview.itens) {
    if (!item.importado_em) item.obra_obrigatoria = requiresObra(item);
    const situation = partialSituation(item);
    item.situacao_importacao = situation;
    count[situation]++;
    cents[situation] += Math.round((item.valor_total ?? 0) * 100);
  }
  preview.progresso = { importados: count.IMPORTADO, prontos: count.PRONTO, pendentes: count.PENDENTE, desconsiderados: count.DESCONSIDERADO, valor_importado: money(cents.IMPORTADO / 100), valor_pronto: money(cents.PRONTO / 100), valor_pendente: money(cents.PENDENTE / 100) };
  preview.pendentes = count.PENDENTE; preview.total_elegivel = preview.progresso.valor_pronto;
}

export async function confirmarContabilidadeProntos(token: string, actor?: AuthenticatedRequestUser): Promise<ContabilPreview> {
  if (!actor || !['ADMIN', 'OPERADOR'].includes(actor.role)) throw new ContabilidadeImportError(403, 'Confirmação contábil não autorizada.');
  return withPreviewTransaction(token, actor, async (stored, client) => {
    const preview = stored.preview;
    if (stored.result) throw new ContabilidadeImportError(409, 'Prévia já confirmada.');
    const rows = parseContabilidade(stored.buffer, stored.arquivoNome);
    if (fileHash(stored.buffer) !== stored.hash || rows.length !== preview.total || createHash('sha256').update(JSON.stringify(rows.map(row => row.fingerprint))).digest('hex') !== stored.parsedHash || new Set(rows.map(row => row.identificadorOcorrencia)).size !== rows.length) throw new ContabilidadeImportError(409, 'Integridade do arquivo inválida.', 'PREVIEW_INTEGRITY_ERROR');
    revalidateArlaPreview(preview, rows);
    if (preview.encerrada) { updatePartialProgress(preview); return preview; }
    await client.query("SELECT pg_advisory_xact_lock(hashtext('osgestor-contabilidade-periodos'))");
    await assertPeriodCanBeImported(client);
    const existing = (await client.query<{ id: string }>('SELECT id FROM importacoes_contabeis WHERE hash_arquivo=$1', [stored.hash])).rows[0];
    if (preview.arquivo_ja_importado || existing?.id !== preview.importacao_id) throw new ContabilidadeImportError(409, 'Este arquivo pertence a outra importação.', 'FILE_ALREADY_IMPORTED');
    const duplicateKeys = duplicateOccurrenceKeys(rows);
    const historicalDuplicates = await findHistoricalDuplicates(client, rows);
    for (const item of preview.itens.filter(item => !item.importado_em)) {
      // Uma decisão explícita da revisão torna o vínculo atual parte da prévia;
      // não o substitua por uma nova resolução automática durante a confirmação.
      await syncContabilObra(item, client, item.origem_vinculo_obra !== 'MANUAL' && !item.justificativa_revisao);
      if (item.obra_id) item.obra_invalida = !(await client.query('SELECT id FROM obras WHERE id=$1 FOR SHARE', [item.obra_id])).rowCount;
      const row = rows.find(row => row.identificadorOcorrencia === item.identificador_ocorrencia)!;
      if (!row) throw new ContabilidadeImportError(409, 'Linha original inconsistente.', 'PREVIEW_INTEGRITY_ERROR');
      const candidates = historicalDuplicates.get(item.identificador_ocorrencia) ?? [];
      const candidateIds = candidates.map(candidate => candidate.id).sort();
      const previouslyReviewedIds = [...(item.ids_correspondencias_revisadas ?? [])].sort();
      const fingerprintConflict = candidates.some(candidate => candidate.tipo_correspondencia === 'FINGERPRINT');
      const reviewStillCurrent = item.duplicidade_revisada && JSON.stringify(candidateIds) === JSON.stringify(previouslyReviewedIds) && !(fingerprintConflict && item.decisao_duplicidade === 'APROVADA');
      if (item.duplicidade_revisada && !reviewStillCurrent) {
        item.duplicidade_revisada = false; item.decisao_duplicidade = null; item.revisada_por = null; item.ids_correspondencias_revisadas = [];
      }
      item.correspondencias_anteriores = candidates;
      item.duplicado_em_importacao_anterior = candidates.length > 0;
      item.status_duplicidade = preview.arquivo_ja_importado || fingerprintConflict ? 'COMPROVADA' : candidates.length || duplicateKeys.has(item.identificador_ocorrencia) ? 'POSSIVEL' : 'NOVO';
      item.duplicado_no_arquivo = duplicateKeys.has(item.identificador_ocorrencia);
      item.fora_periodo_autorizado = !row.dataConta || accountingDateOutsidePeriod(row.dataConta, preview.periodo) || row.dataConta < CONTABILIDADE_INICIO_OPERACAO;
      item.valor_total_invalido = row.valorTotalInvalido || row.valorTotal === null;
      item.bloqueios_decisao = manualDecisionBlocks({ ...item, duplicado_no_arquivo: item.duplicado_no_arquivo && !item.duplicidade_revisada, duplicado_em_importacao_anterior: item.duplicado_em_importacao_anterior && !item.duplicidade_revisada });
      item.motivo_pendencia = item.motivo_pendencia?.split(',').filter(reason => !['DUPLICADO_EM_IMPORTACAO_ANTERIOR', 'POSSIVEL_DUPLICIDADE_NO_ARQUIVO', 'POSSIVEL_DUPLICIDADE_EM_IMPORTACAO_ANTERIOR'].includes(reason)).join(',') || null;
      if ((item.duplicado_em_importacao_anterior || item.duplicado_no_arquivo) && !item.duplicidade_revisada) item.motivo_pendencia = [item.motivo_pendencia, item.duplicado_em_importacao_anterior ? (fingerprintConflict ? 'DUPLICADO_EM_IMPORTACAO_ANTERIOR' : 'POSSIVEL_DUPLICIDADE_EM_IMPORTACAO_ANTERIOR') : 'POSSIVEL_DUPLICIDADE_NO_ARQUIVO'].filter(Boolean).join(',');
      item.frota_inativa = Boolean(item.frota_id && !(await client.query("SELECT id FROM frotas WHERE id=$1 AND status='ATIVO' FOR SHARE", [item.frota_id])).rowCount);
    }
    reevaluatePendingFinancialClassification(preview, rows);
    for (const item of preview.itens.filter(value => !value.importado_em)) {
      await syncContabilObra(item, client, item.origem_vinculo_obra !== 'MANUAL' && !item.justificativa_revisao);
      if (item.obra_id) item.obra_invalida = !(await client.query('SELECT id FROM obras WHERE id=$1 FOR SHARE', [item.obra_id])).rowCount;
    }
    revalidateArlaPreview(preview, rows);
    updatePartialProgress(preview);
    const ready = preview.itens.filter(item => item.situacao_importacao === 'PRONTO' && isReadyForAccountingImport(item));
    if (ready.length) {
      const decisions = new Map<string, ContabilDecisionValue>(ready.map(item => [item.identificador_ocorrencia, {
        status: item.despesa_compartilhada_status, frotaId: item.frota_id, obra: item,
        ...(item.duplicidade_revisada ? { duplicateReview: { linhaOriginal: item.linha_original, linhasRelacionadas: item.linhas_duplicadas, candidateIds: item.ids_correspondencias_revisadas }, duplicateCandidateIds: item.ids_correspondencias_revisadas, duplicateDecision: item.decisao_duplicidade ?? undefined } : {}),
        review: { status: item.revisao_status, natureza: item.natureza_revisao, destinacao: item.destinacao_revisao, classificacao: item.classificacao, frotaId: item.frota_id, justificativa: item.justificativa_revisao ?? 'Confirmação de lançamento pronto.' }
      }]));
      const result = await importContabilidade(stored.buffer, stored.arquivoNome, preview.periodo, actor, decisions, client, { occurrences: ready.map(item => item.identificador_ocorrencia), importId: preview.importacao_id }, preview.regra_arla32 ?? ARLA_RULE_VERSION);
      preview.importacao_id = result.id;
      const em = new Date().toISOString();
      for (const item of ready) item.importado_em = em;
      const confirmation = { em, por: actor.username, linhas: ready.map(item => item.linha_original), valor: preview.progresso!.valor_pronto };
      preview.confirmacoes = [...(preview.confirmacoes ?? []), confirmation];
      await recordAudit({ actor, acao: 'IMPORTAR', modulo: 'IMPORTACOES_CONTABEIS', entidade: 'confirmacao_parcial', entidadeId: token, dadosPosteriores: { importacao_id: result.id, ...confirmation } }, client);
    }
    await refreshHistoricalDuplicateState(preview, rows, client);
    updatePartialProgress(preview);
    preview.encerrada = preview.progresso!.pendentes === 0 && preview.progresso!.prontos === 0;
    if (preview.encerrada) await recordAudit({ actor, acao: 'FINALIZAR', modulo: 'IMPORTACOES_CONTABEIS', entidade: 'previa_contabil', entidadeId: token, dadosPosteriores: { importacao_id: preview.importacao_id ?? null, progresso: preview.progresso } }, client);
    await savePersistentPreview(stored, actor, client);
    await client.query('UPDATE previas_contabeis SET status=$2 WHERE token=$1', [token, preview.encerrada ? 'CONFIRMADA' : preview.importacao_id ? 'PARCIALMENTE_IMPORTADA' : 'EM_REVISAO']);
    return preview;
  });
}

function resolvePreviewSelector(items: ContabilPreviewItem[], selector: string | number): ContabilPreviewItem {
  if (typeof selector === 'string') { const item = items.find(value => value.identificador_ocorrencia === selector); if (!item) throw new ContabilidadeImportError(404, 'Ocorrência não encontrada na prévia.', 'PREVIEW_ITEM_NOT_FOUND'); return item; }
  const matches = items.filter(value => value.linha_original === selector);
  if (matches.length > 1) throw new ContabilidadeImportError(409, 'Número de linha ambíguo entre abas; envie identificador_ocorrencia.', 'AMBIGUOUS_LEGACY_LINE');
  if (!matches.length) throw new ContabilidadeImportError(404, 'Linha não encontrada na prévia.', 'PREVIEW_ITEM_NOT_FOUND'); return matches[0]!;
}
function operationalClassification(item: ContabilPreviewItem): ContabilClassification | null {
  if (item.classificacao_financeira) return item.classificacao_financeira;
  if (item.classificacao !== 'PENDENTE') return item.classificacao;
  if (item.natureza_revisao === 'SERVICOS_TERCEIRIZADOS') return 'SERVICOS_TERCEIRIZADOS';
  if (operationalMaterialNatures.has(item.natureza_revisao)) return 'PECAS_EXTERNAS';
  return null;
}

export async function atribuirObraContabilidade(token: string, body: { identificadores_ocorrencia?: unknown; linhas_originais?: unknown; obra_id?: unknown; data_referencia_obra?: unknown; consultar_historico?: unknown }, actor?: AuthenticatedRequestUser): Promise<ContabilPreview> {
  if (!actor || !['ADMIN','OPERADOR'].includes(actor.role)) throw new ContabilidadeImportError(403,'Atribuição operacional não autorizada.');
  const selectors = body.identificadores_ocorrencia ?? body.linhas_originais; if (!Array.isArray(selectors) || !selectors.length || selectors.some(value => typeof value === 'string' ? !/^aba-\d+-linha-\d+$/.test(value) : !Number.isInteger(value) || value < 1)) throw new ContabilidadeImportError(400,'Informe identificadores de ocorrência válidos.');
  if (body.obra_id !== undefined && (typeof body.obra_id !== 'string' || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(body.obra_id))) throw new ContabilidadeImportError(400,'Obra inválida.');
  if (body.data_referencia_obra !== undefined && !validObraDate(body.data_referencia_obra)) throw new ContabilidadeImportError(400,'Data de referência inválida.');
  if (!body.obra_id && body.consultar_historico !== true) throw new ContabilidadeImportError(400,'Selecione uma obra ou solicite consulta ao histórico.');
  if (body.obra_id && body.consultar_historico) throw new ContabilidadeImportError(400,'Escolha atribuição manual ou consulta ao histórico.');
  return withPreviewTransaction(token,actor,async(stored,client)=>{
    const items = selectOccurrences(stored.preview.itens, selectors as Array<string | number>);
    if(items.some(item=>!item)) throw new ContabilidadeImportError(404,'Lançamento não pertence ao rascunho.');
    if(body.obra_id && !(await client.query('SELECT id FROM obras WHERE id=$1 FOR SHARE',[body.obra_id])).rowCount) throw new ContabilidadeImportError(400,'Obra não encontrada.');
    const before = items.map(item=>JSON.parse(JSON.stringify(item)));
    for(const item of items as ContabilPreviewItem[]){
      assertMutable(item,stored.preview);
      if(!requiresObra(item))throw new ContabilidadeImportError(409,'Lançamento sem custo efetivo não exige obra.');
      if(body.data_referencia_obra!==undefined){item.data_referencia_obra=body.data_referencia_obra as string;item.data_referencia_obra_estimada=false;}
      if(body.obra_id){
        item.obra_id=body.obra_id as string;item.origem_vinculo_obra='MANUAL';item.obra_obrigatoria=true;item.obra_invalida=false;
        if(item.data_referencia_obra===undefined){item.data_referencia_obra=item.data_conta;item.data_referencia_obra_estimada=true;}
        item.evidencia_vinculo_obra={situacao:'MANUAL',frota_id:item.frota_id,decidido_por:actor.username};
      }else await syncContabilObra(item,client,true);
      if (!item.duplicado_no_arquivo && !item.duplicado_em_importacao_anterior && item.classificacao !== 'PENDENTE') item.revisao_status = 'RESOLVIDA';
      await recordAudit({actor,acao:'EDITAR',modulo:'IMPORTACOES_CONTABEIS',entidade:'previa_contabil_obra',entidadeId:`${token}:${item.linha_original}`,dadosAnteriores:before[items.indexOf(item)],dadosPosteriores:item},client);
    }
    refreshPreviewSummary(stored.preview);await savePersistentPreview(stored,actor,client);return stored.preview;
  });
}

export async function atribuirFrotaContabilidade(token: string, linhasOriginais: Array<string | number>, frotaId: string, actor?: AuthenticatedRequestUser): Promise<ContabilPreview> {
  if (!actor || !['ADMIN', 'OPERADOR'].includes(actor.role)) throw new ContabilidadeImportError(403, 'Somente ADMIN ou OPERADOR podem atribuir uma frota operacional.');
  const uniqueLines = [...new Set(linhasOriginais)];
  if (!uniqueLines.length) throw new ContabilidadeImportError(400, 'Selecione ao menos um lançamento.');
  return withPreviewTransaction(token, actor, async (stored, client) => {
    const fleet = await client.query<{ id: string; codigo: string; descricao: string | null }>("SELECT id,codigo,descricao FROM frotas WHERE id=$1 AND status='ATIVO' FOR SHARE", [frotaId]);
    if (!fleet.rows[0]) throw new ContabilidadeImportError(400, 'A frota informada não existe ou está inativa.', 'FLEET_NOT_ACTIVE');
    const selected = selectOccurrencesPartially(stored.preview.itens, uniqueLines);
    const items: ContabilPreviewItem[] = [];
    const pendencias: NonNullable<ContabilPreview['atribuicao_lote']>['pendencias'] = [];
    selected.forEach((item, index) => {
      const selector = uniqueLines[index]!;
      if (!item) { pendencias.push({ identificador_ocorrencia: String(selector), linha_original: typeof selector === 'number' ? selector : 0, motivo: 'Lançamento não pertence à prévia.' }); return; }
      if (stored.preview.encerrada || item.importado_em) { pendencias.push({ identificador_ocorrencia: item.identificador_ocorrencia, linha_original: item.linha_original, motivo: 'Lançamento já confirmado; edição bloqueada.' }); return; }
      if (item.bloqueios_decisao.length) { pendencias.push({ identificador_ocorrencia: item.identificador_ocorrencia, linha_original: item.linha_original, motivo: item.bloqueios_decisao.map(block => block.mensagem).join(' ') }); return; }
      if (item.combustivel_status === 'FORA_ESCOPO_COMBUSTIVEL' || item.combustivel_status === 'AMBIGUO' || item.despesa_compartilhada_status !== 'NAO_COMPARTILHADA' || ['ESTOQUE_ALMOXARIFADO', 'FORA_DO_ESCOPO'].includes(item.destinacao_revisao)) { pendencias.push({ identificador_ocorrencia: item.identificador_ocorrencia, linha_original: item.linha_original, motivo: 'Lançamento fora do escopo de atribuição de frota.' }); return; }
      items.push(item);
    });
    const before = items.map(item => ({ linha_original: item.linha_original, frota_id: item.frota_id, classificacao: item.classificacao, destinacao_revisao: item.destinacao_revisao, revisao_status: item.revisao_status }));
    for (const item of items) {
      const changedFleet = item.frota_id !== frotaId;
      item.frota_inativa = false;
      item.frota_id = frotaId;
      item.frota_destino = frotaId;
      item.identificacao_frota = 'MANUAL';
      item.destinacao_revisao = 'APLICACAO_DIRETA_FROTA';
      const operational = operationalClassification(item);
      const resolvedClassification: 'PECAS_EXTERNAS' | 'SERVICOS_TERCEIRIZADOS' = operational === 'SERVICOS_TERCEIRIZADOS' ? 'SERVICOS_TERCEIRIZADOS' : 'PECAS_EXTERNAS';
      if (item.classificacao === 'PENDENTE') item.classificacao = resolvedClassification;
      item.classificacao_financeira = resolvedClassification;
      item.revisao_status = 'RESOLVIDA';
      item.motivo_pendencia = item.motivo_pendencia?.split(',').filter(reason => reason !== 'FROTA_NAO_IDENTIFICADA' && reason !== 'CLASSIFICACAO_NAO_MAPEADA').join(',') || null;
      await syncContabilObra(item, client, changedFleet);
    }
    refreshPreviewSummary(stored.preview);
    stored.preview.atribuicao_lote = { tipo: 'FROTA', sucessos: items.map(item => ({ identificador_ocorrencia: item.identificador_ocorrencia, linha_original: item.linha_original })), pendencias };
    await recordAudit({ actor, acao: 'EDITAR', modulo: 'IMPORTACOES_CONTABEIS', entidade: 'previa_contabil_atribuicao_frota', entidadeId: token, dadosAnteriores: before, dadosPosteriores: { linhas_originais: uniqueLines, frota_id: frotaId, frota_codigo: fleet.rows[0]!.codigo, classificacoes_preservadas: items.map(item => ({ linha_original: item.linha_original, classificacao: item.classificacao })) } }, client);
    await savePersistentPreview(stored, actor, client);
    return stored.preview;
  });
}

export async function revisarDuplicidadeContabil(token: string, linhaOriginal: string | number, decisaoInput: unknown, frotaId: string | null, actor?: AuthenticatedRequestUser): Promise<ContabilPreview> {
  if (!actor || actor.role !== 'ADMIN') throw new ContabilidadeImportError(403, 'Somente ADMIN pode revisar possiveis duplicidades.', 'DUPLICATE_REVIEW_FORBIDDEN');
  const key = token + ':' + linhaOriginal;
  if (duplicateReviewsInFlight.has(key)) throw new ContabilidadeImportError(409, 'Esta linha ja esta sendo revisada.', 'DUPLICATE_REVIEW_ALREADY_DECIDED');
  duplicateReviewsInFlight.add(key);
  try { return await performDuplicateReview(token, linhaOriginal, decisaoInput, frotaId, actor); }
  finally { duplicateReviewsInFlight.delete(key); }
}

export async function revisarDuplicidadesContabil(token: string, selectors: Array<string | number>, decisaoInput: unknown, actor?: AuthenticatedRequestUser): Promise<ContabilPreview> {
  if (!actor || actor.role !== 'ADMIN') throw new ContabilidadeImportError(403, 'Somente ADMIN pode revisar possiveis duplicidades.', 'DUPLICATE_REVIEW_FORBIDDEN');
  if (!selectors.length) throw new ContabilidadeImportError(400, 'Selecione ao menos uma possivel repeticao.', 'DUPLICATE_REVIEW_EMPTY');
  const keys = selectors.map(selector => `${token}:${selector}`);
  if (keys.some(key => duplicateReviewsInFlight.has(key))) throw new ContabilidadeImportError(409, 'Uma das linhas ja esta sendo revisada.', 'DUPLICATE_REVIEW_ALREADY_DECIDED');
  keys.forEach(key => duplicateReviewsInFlight.add(key));
  try {
    return withPreviewTransaction(token, actor, async (stored, client) => {
      for (const selector of selectors) await performDuplicateReviewInTransaction(stored, client, selector, decisaoInput, null, actor);
      refreshPreviewSummary(stored.preview);
      await savePersistentPreview(stored, actor, client);
      return stored.preview;
    });
  } finally { keys.forEach(key => duplicateReviewsInFlight.delete(key)); }
}

async function performDuplicateReview(token: string, linhaOriginal: string | number, decisaoInput: unknown, frotaId: string | null, actor: AuthenticatedRequestUser): Promise<ContabilPreview> {
  return withPreviewTransaction(token, actor, async (stored, client) => {
    await performDuplicateReviewInTransaction(stored, client, linhaOriginal, decisaoInput, frotaId, actor);
    refreshPreviewSummary(stored.preview);
    await savePersistentPreview(stored, actor, client);
    return stored.preview;
  });
}

async function performDuplicateReviewInTransaction(stored: StoredPreview, client: import('pg').PoolClient, linhaOriginal: string | number, decisaoInput: unknown, frotaId: string | null, actor: AuthenticatedRequestUser): Promise<void> {
  const decisao = decisaoInput === 'APROVAR' || decisaoInput === 'DESCONSIDERAR' ? decisaoInput : null;
  if (!decisao) throw new ContabilidadeImportError(400, 'Escolha Incluir ou Desconsiderar para esta ocorrência.', 'INVALID_DUPLICATE_REVIEW_DECISION');
  if (stored.preview.confirmacao_bloqueada && (stored.preview.arquivo_ja_importado || stored.preview.historico_sem_periodo > 0)) throw new ContabilidadeImportError(409, 'A previa possui bloqueios gerais de confirmacao e nao pode ser liberada por revisao manual.', 'DUPLICATE_REVIEW_HAS_GLOBAL_BLOCK');
  const sourceRows = parseContabilidade(stored.buffer, stored.arquivoNome);
  await refreshHistoricalDuplicateState(stored.preview, sourceRows, client);
  const item = resolvePreviewSelector(stored.preview.itens, linhaOriginal);
  assertMutable(item, stored.preview);
  if (frotaId) throw new ContabilidadeImportError(400, 'Despesas compartilhadas nao podem ser atribuidas a uma frota.', 'SHARED_EXPENSE_FLEET_FORBIDDEN');
  if (!item || (!item.duplicado_no_arquivo && !item.duplicado_em_importacao_anterior)) throw new ContabilidadeImportError(409, 'A linha nao esta marcada como possivel duplicidade.', 'DUPLICATE_REVIEW_NOT_CANDIDATE');
  const reviewInputError = item.duplicado_no_arquivo ? duplicateReviewInputError(actor.role, item.linha_original, item.linhas_duplicadas, decisao) : actor.role === 'ADMIN' ? null : 'DUPLICATE_REVIEW_FORBIDDEN';
  if (reviewInputError) throw new ContabilidadeImportError(reviewInputError === 'DUPLICATE_REVIEW_FORBIDDEN' ? 403 : 400, 'A decisão da possível duplicidade é inválida.', reviewInputError);
  if (item.duplicidade_revisada) throw new ContabilidadeImportError(409, 'Esta linha ja teve sua possivel duplicidade revisada.', 'DUPLICATE_REVIEW_ALREADY_DECIDED');
  const sourceRow = sourceRows.find(row => row.identificadorOcorrencia === item.identificador_ocorrencia);
  if (!sourceRow) throw new ContabilidadeImportError(409, 'Linha original inconsistente.', 'PREVIEW_INTEGRITY_ERROR');
  const currentCandidates = (await findHistoricalDuplicates(client, [sourceRow])).get(item.identificador_ocorrencia) ?? [];
  const currentCandidateIds = currentCandidates.map(candidate => candidate.id).sort();
  const previewCandidateIds = (item.correspondencias_anteriores ?? []).map(candidate => candidate.id).sort();
  if (JSON.stringify(currentCandidateIds) !== JSON.stringify(previewCandidateIds)) throw new ContabilidadeImportError(409, 'As correspondencias historicas mudaram. Atualize a previa antes de decidir.', 'POSSIBLE_DUPLICATE_SET_CHANGED');
  const otherBlocks = manualDecisionBlocks({ ...item, duplicado_no_arquivo: false, duplicado_em_importacao_anterior: false, duplicidade_revisada: true });
  if (otherBlocks.length) throw new ContabilidadeImportError(409, 'A linha possui outros bloqueios impeditivos: ' + otherBlocks.map(block => block.mensagem).join(' '), otherBlocks[0]!.codigo, otherBlocks);
  const status = applyContabilSharedDecision(decisao);
  if (status === 'APROVADA' && currentCandidates.some(candidate => candidate.tipo_correspondencia === 'FINGERPRINT')) {
    throw new ContabilidadeImportError(409, 'Este fingerprint ja foi importado. A linha comprovadamente duplicada pode somente ser desconsiderada.', 'FINGERPRINT_ALREADY_IMPORTED');
  }
  const destinoFrota = null;
  await recordAudit({ actor, acao: 'EDITAR', modulo: 'IMPORTACOES_CONTABEIS', entidade: 'revisao_duplicidade_previa', entidadeId: stored.token + ':' + linhaOriginal, dadosPosteriores: { decisao, status, frota_id: destinoFrota, arquivo_nome: stored.arquivoNome, hash_arquivo: stored.hash, linha_original: linhaOriginal, linhas_envolvidas: item.linhas_duplicadas, correspondencias_anteriores: currentCandidates.map(candidate => ({ id: candidate.id, arquivo: candidate.arquivo_nome, planilha: candidate.planilha_original, linha: candidate.linha_original, data_conta: candidate.data_conta, nota: candidate.nota_original, produto: candidate.produto_original, quantidade: candidate.quantidade, valor: candidate.valor_total })) } }, client);
  item.duplicidade_revisada = true;
  item.decisao_duplicidade = status === 'DESCONSIDERADA' ? 'DESCONSIDERADA' : 'APROVADA';
  item.ids_correspondencias_revisadas = currentCandidateIds;
  item.correspondencias_anteriores = currentCandidates;
  item.revisada_por = actor.username;
  item.motivo_pendencia = item.motivo_pendencia
    ?.split(',')
    .filter(reason =>
      reason !== 'POSSIVEL_DUPLICIDADE_NO_ARQUIVO' &&
      reason !== 'POSSIVEL_DUPLICIDADE_EM_IMPORTACAO_ANTERIOR' &&
      reason !== 'DUPLICADO_EM_IMPORTACAO_ANTERIOR' &&
      !(reason === 'DESPESA_COMPARTILHADA_AGUARDANDO_DECISAO' &&
        item.despesa_compartilhada_status !== 'AGUARDANDO_DECISAO')
    )
    .join(',') || null;
  item.bloqueios_decisao = manualDecisionBlocks({ ...item, duplicado_no_arquivo: false, duplicado_em_importacao_anterior: false, duplicidade_revisada: true });
}

export async function decidirDespesaCompartilhada(token: string, linhaOriginal: string | number, decisao: ContabilDecision, frotaId?: string | null, actor?: AuthenticatedRequestUser): Promise<ContabilPreview> {
  if (!actor || !canDecideContabilSharedExpense(actor.role)) throw new ContabilidadeImportError(403, 'Somente administradores podem decidir despesas compartilhadas.');
  return withPreviewTransaction(token, actor, async (stored, client) => {
  const item = resolvePreviewSelector(stored.preview.itens, linhaOriginal);
  assertMutable(item, stored.preview);
  if (frotaId) throw new ContabilidadeImportError(400, 'Despesas compartilhadas nao podem ser atribuidas a uma frota.', 'SHARED_EXPENSE_FLEET_FORBIDDEN');
  if (!item || item.despesa_compartilhada_status === 'FORA_ESCOPO_COMBUSTIVEL') throw new ContabilidadeImportError(400, 'Item nao e uma despesa compartilhada elegivel para decisao.');
  const decisionBlocks = manualDecisionBlocks({ ...item, duplicado_no_arquivo: item.duplicado_no_arquivo && !item.duplicidade_revisada });
  if (decisionBlocks.length) {
    const code = decisionBlocks.length === 1 ? decisionBlocks[0]!.codigo : 'MANUAL_DECISION_BLOCKED';
    throw new ContabilidadeImportError(409, 'Decisao manual bloqueada: ' + decisionBlocks.map(block => block.mensagem).join(' '), code, decisionBlocks);
  }
  if (item.despesa_compartilhada_status !== 'AGUARDANDO_DECISAO') throw new ContabilidadeImportError(409, 'Este lancamento ja possui uma decisao manual.', 'MANUAL_DECISION_ALREADY_SET');
  item.despesa_compartilhada_status = applyContabilSharedDecision(decisao);
  item.frota_destino = null;
  item.motivo_pendencia = item.despesa_compartilhada_status === 'AGUARDANDO_DECISAO' ? 'DESPESA_COMPARTILHADA_AGUARDANDO_DECISAO' : null;
  item.bloqueios_decisao = [];
  refreshPreviewSummary(stored.preview);
  if (actor) await recordAudit({ actor, acao: 'EDITAR', modulo: 'IMPORTACOES_CONTABEIS', entidade: 'previa_contabil', entidadeId: token, dadosPosteriores: { linha_original: linhaOriginal, decisao: item.despesa_compartilhada_status, frota_id: item.frota_destino, revisao_duplicidade: item.duplicidade_revisada } }, client);
  await savePersistentPreview(stored, actor, client);
  return stored.preview;
  });
}

export async function revisarItemContabil(token: string, linhaOriginal: string | number, body: { natureza?: string; destinacao?: string; classificacao?: string; frota_id?: string | null; justificativa?: string; regularizar_regra_arla32?: boolean }, actor?: AuthenticatedRequestUser): Promise<ContabilPreview> {
  if (!actor || actor.role !== 'ADMIN') throw new ContabilidadeImportError(403, 'Somente administradores podem revisar classificações contábeis.');
  return withPreviewTransaction(token, actor, async (stored, client) => {
  const sourceRows = parseContabilidade(stored.buffer, stored.arquivoNome);
  revalidateArlaPreview(stored.preview, sourceRows);
  const item = resolvePreviewSelector(stored.preview.itens, linhaOriginal);
  const previousFleet = item?.frota_id;
  assertMutable(item, stored.preview);
  if (!item) throw new ContabilidadeImportError(404, 'Lançamento contábil não encontrado na prévia.');
  const sourceRow = sourceRows.find(row => row.identificadorOcorrencia === item.identificador_ocorrencia);
  if (!sourceRow) throw new ContabilidadeImportError(409, 'Ocorrência ARLA não corresponde ao arquivo armazenado.', 'PREVIEW_IDENTITY_UNRESOLVED');
  const arlaPolicyNow = arlaPolicy(sourceRow, ARLA_RULE_VERSION);
  const arlaIssue = item.incompatibilidade_regra_arla32?.status === 'PENDENTE';
  if (arlaIssue && body.regularizar_regra_arla32 !== true) throw new ContabilidadeImportError(409, 'Este item exige regularização explícita da regra ARLA vigente.', 'ARLA_RULE_REVIEW_REQUIRED');
  if (arlaPolicyNow === 'TRANSFERENCIA' && (body.regularizar_regra_arla32 !== true || body.natureza !== 'FORA_ESCOPO' || body.destinacao !== 'FORA_DO_ESCOPO' || body.classificacao !== 'PENDENTE' || !body.justificativa?.trim())) throw new ContabilidadeImportError(409, 'Transferência de ARLA só pode ser regularizada como fora do escopo, sem custo efetivo, com justificativa.', 'ARLA_TRANSFER_BLOCKED');
  if (!contabilReviewNatures.includes(body.natureza as never) || !contabilReviewDestinations.includes(body.destinacao as never)) throw new ContabilidadeImportError(400, 'Natureza ou destinação de revisão inválida.');
  if (!['PECAS_EXTERNAS', 'SERVICOS_TERCEIRIZADOS', 'PENDENTE'].includes(body.classificacao ?? '')) throw new ContabilidadeImportError(400, 'Classificação contábil inválida.');
  if (body.justificativa !== undefined && typeof body.justificativa !== 'string') throw new ContabilidadeImportError(400, 'Justificativa inválida.');
  if (arlaIssue && (!body.justificativa || body.justificativa.trim().length < 5)) throw new ContabilidadeImportError(400, 'Informe o motivo da regularização da regra ARLA.');
  if (body.destinacao === 'APLICACAO_DIRETA_FROTA' && !body.frota_id && !item.frota_id) throw new ContabilidadeImportError(400, 'Aplicação direta exige uma frota identificada.');
  if (body.destinacao === 'APLICACAO_DIRETA_FROTA' && body.classificacao === 'PENDENTE') throw new ContabilidadeImportError(400, 'Aplicação direta exige classificação de peça ou serviço.');
  const materialNatures = new Set(['PECAS_MATERIAIS_MANUTENCAO', 'PNEUS', 'OLEOS_LUBRIFICANTES', 'MATERIAIS_ELETRICOS', 'FERRAGENS_PARAFUSOS', 'USO_E_CONSUMO']);
  if (body.destinacao === 'APLICACAO_DIRETA_FROTA' && materialNatures.has(body.natureza ?? '') && body.classificacao !== 'PECAS_EXTERNAS') throw new ContabilidadeImportError(400, 'Materiais de manutenção aplicados diretamente devem permanecer classificados como peças externas.');
  if (body.natureza === 'SERVICOS_TERCEIRIZADOS' && body.classificacao !== 'SERVICOS_TERCEIRIZADOS') throw new ContabilidadeImportError(400, 'Serviços terceirizados devem permanecer classificados como serviços terceirizados.');
  const arlaSharedReview = arlaPolicyNow === 'SAIDA' && body.natureza === 'USO_E_CONSUMO' && body.destinacao === 'NAO_APLICAVEL' && body.classificacao === 'PECAS_EXTERNAS';
  if (body.destinacao === 'NAO_APLICAVEL' && !arlaSharedReview && (body.classificacao !== 'SERVICOS_TERCEIRIZADOS' || body.natureza !== 'SERVICOS_TERCEIRIZADOS')) throw new ContabilidadeImportError(400, 'Destinação não aplicável é exclusiva para serviços terceirizados ou saída de ARLA 32 compartilhada.');
  if (body.destinacao === 'ESTOQUE_ALMOXARIFADO' && (body.classificacao !== 'PENDENTE' || body.natureza !== 'ESTOQUE_ALMOXARIFADO')) throw new ContabilidadeImportError(400, 'Materiais destinados ao estoque permanecem fora da classificação de custo nesta etapa.');
  if (body.destinacao === 'FORA_DO_ESCOPO' && (body.classificacao !== 'PENDENTE' || body.natureza !== 'FORA_ESCOPO')) throw new ContabilidadeImportError(400, 'Despesas fora do escopo permanecem fora da classificação de custo nesta etapa.');
  if (body.frota_id) { const fleet = await client.query('SELECT 1 FROM frotas WHERE id=$1 AND status=\'ATIVO\'', [body.frota_id]); if (!fleet.rows[0]) throw new ContabilidadeImportError(400, 'A frota informada não existe ou está inativa.'); }
  const arlaPreviousState = arlaIssue ? { natureza: item.natureza_revisao, destinacao: item.destinacao_revisao, classificacao: item.classificacao, despesa_compartilhada_status: item.despesa_compartilhada_status, frota_id: item.frota_id, obra_id: item.obra_id, decisao_duplicidade: item.decisao_duplicidade } : null;
  item.natureza_revisao = body.natureza as ContabilReviewNature; item.destinacao_revisao = body.destinacao as ContabilReviewDestination; item.classificacao = body.classificacao as ContabilClassification; item.revisao_status = 'RESOLVIDA'; item.justificativa_revisao = body.justificativa?.trim() || `Revisão manual: ${body.natureza} / ${body.destinacao} / ${body.classificacao}`; item.revisado_por = actor.username; item.revisado_em = new Date().toISOString();
  if (arlaPolicyNow === 'TRANSFERENCIA') {
    item.despesa_compartilhada_status = 'DESCONSIDERADA';
    item.frota_id = null;
    item.frota_destino = null;
    item.identificacao_frota = 'PENDENTE';
  }
  if (arlaSharedReview) { item.despesa_compartilhada_status = 'APROVADA'; item.frota_id = null; item.frota_destino = null; item.identificacao_frota = 'PENDENTE'; }
  if (arlaPolicyNow) {
    item.politica_arla32 = arlaPolicyNow;
    item.revisao_arla32 = { politica: arlaPolicyNow, status: 'REGULARIZADA', natureza: item.natureza_revisao, destinacao: item.destinacao_revisao, classificacao: item.classificacao, por: actor.username, em: item.revisado_em, motivo: body.justificativa?.trim() || item.justificativa_revisao };
  }
  if (arlaIssue && item.incompatibilidade_regra_arla32) {
    Object.assign(item.incompatibilidade_regra_arla32, { status: 'REGULARIZADA', natureza_nova: item.natureza_revisao, destinacao_nova: item.destinacao_revisao, classificacao_nova: item.classificacao, despesa_compartilhada_nova: item.despesa_compartilhada_status, por: actor.username, em: item.revisado_em, justificativa: body.justificativa!.trim() });
  }
  if (body.frota_id) { item.frota_id = body.frota_id; item.frota_destino = body.frota_id; item.identificacao_frota = 'MANUAL'; }
  item.motivo_pendencia = [
    ...(item.bloqueios_decisao.filter(block => block.codigo !== 'ARLA_RULE_REVIEW_REQUIRED').map(block => block.codigo)),
    ...(item.combustivel_status === 'AMBIGUO' ? ['COMBUSTIVEL_AMBIGUO'] : []),
    ...(item.despesa_compartilhada_status === 'AGUARDANDO_DECISAO' ? ['DESPESA_COMPARTILHADA_AGUARDANDO_DECISAO'] : [])
  ].join(',') || null;
  await syncContabilObra(item, client, previousFleet !== item.frota_id && !arlaSharedReview && arlaPolicyNow !== 'TRANSFERENCIA');
  setArlaIssueBlock(item);
  refreshPreviewSummary(stored.preview);
  const audit = arlaIssue ? { actor, acao: 'EDITAR' as const, modulo: 'IMPORTACOES_CONTABEIS', entidade: 'revalidacao_regra_arla32', entidadeId: `${token}:${item.identificador_ocorrencia}`, dadosAnteriores: arlaPreviousState, dadosPosteriores: { politica: arlaPolicyNow, natureza: item.natureza_revisao, destinacao: item.destinacao_revisao, classificacao: item.classificacao, despesa_compartilhada_status: item.despesa_compartilhada_status, frota_id: item.frota_id, obra_id: item.obra_id, duplicidade: item.decisao_duplicidade, por: actor.username, em: item.revisado_em, justificativa: body.justificativa!.trim() } } : { actor, acao: 'EDITAR' as const, modulo: 'IMPORTACOES_CONTABEIS', entidade: 'previa_contabil_revisao', entidadeId: `${token}:${linhaOriginal}`, dadosPosteriores: { linha_original: linhaOriginal, natureza: item.natureza_revisao, destinacao: item.destinacao_revisao, classificacao: item.classificacao, frota_id: item.frota_id, justificativa: item.justificativa_revisao } };
  await recordAudit(audit, client);
  await savePersistentPreview(stored, actor, client);
  return stored.preview;
  });
}

async function confirmStoredPreview(stored: StoredPreview, actor: AuthenticatedRequestUser | undefined, client: import('pg').PoolClient): Promise<ContabilImportResumo> {
  if (fileHash(stored.buffer) !== stored.hash) throw new ContabilidadeImportError(409, 'A prévia não corresponde mais ao arquivo analisado.');
  const reparsed = parseContabilidade(stored.buffer, stored.arquivoNome);
  const reparsedHash = createHash('sha256').update(JSON.stringify(reparsed.map(row => row.fingerprint))).digest('hex');
  if (reparsed.length !== stored.preview.total || reparsedHash !== stored.parsedHash) {
    throw new ContabilidadeImportError(409, 'A prévia está inconsistente; analise o arquivo novamente.');
  }
  for (const item of stored.preview.itens.filter(value => !value.importado_em && value.frota_id)) {
    item.frota_inativa = !(await client.query("SELECT id FROM frotas WHERE id=$1 AND status='ATIVO'", [item.frota_id])).rowCount;
  }
  reevaluatePendingFinancialClassification(stored.preview, reparsed);
  await refreshHistoricalDuplicateState(stored.preview, reparsed, client);
  refreshPreviewSummary(stored.preview);
  revalidateArlaPreview(stored.preview, reparsed);
  if (stored.preview.itens.some(item => !item.importado_em && item.incompatibilidade_regra_arla32?.status === 'PENDENTE')) throw new ContabilidadeImportError(409, 'Há lançamentos de ARLA incompatíveis com a regra vigente. Regularize esses itens antes da confirmação integral.', 'ARLA_RULE_REVIEW_REQUIRED');
  if (stored.preview.arquivo_ja_importado) throw new ContabilidadeImportError(409, 'Este arquivo ja foi importado anteriormente.', 'FILE_ALREADY_IMPORTED');
  if (stored.preview.fora_periodo > 0) throw new ContabilidadeImportError(409, 'Data Conta ausente ou fora do periodo informado.', 'INVALID_ACCOUNTING_PERIOD');
  if (stored.preview.historico_sem_periodo > 0) throw new ContabilidadeImportError(409, 'Importacoes anteriores sem periodo exigem reconciliacao.', 'LEGACY_PERIODS_UNRECONCILED');
  const itemBlock = stored.preview.itens.flatMap(item => item.bloqueios_decisao)[0];
  if (itemBlock) throw new ContabilidadeImportError(409, itemBlock.mensagem, itemBlock.codigo, [itemBlock]);
  if (stored.preview.confirmacao_bloqueada) throw new ContabilidadeImportError(409, 'Confirmacao bloqueada por inconsistencias financeiras.', 'ACCOUNTING_CONFIRMATION_BLOCKED');
  for (const item of stored.preview.itens) await syncContabilObra(item, client);
  const decisions = new Map(stored.preview.itens.filter(item => item.despesa_compartilhada_status === 'APROVADA' || item.despesa_compartilhada_status === 'DESCONSIDERADA' || item.duplicidade_revisada || Boolean(item.justificativa_revisao) || Boolean(item.frota_destino) || Boolean(item.obra_id)).map(item => [item.identificador_ocorrencia, { obra: item, status: item.despesa_compartilhada_status, frotaId: item.frota_destino ?? item.frota_id, ...(item.duplicidade_revisada ? { duplicateReview: { linhaOriginal: item.linha_original, linhasRelacionadas: item.linhas_duplicadas, candidateIds: item.ids_correspondencias_revisadas }, duplicateCandidateIds: item.ids_correspondencias_revisadas, duplicateDecision: item.decisao_duplicidade ?? undefined } : {}), ...((item.justificativa_revisao || item.frota_destino) ? { review: { status: item.revisao_status, natureza: item.natureza_revisao, destinacao: item.destinacao_revisao, classificacao: item.classificacao, frotaId: item.frota_id, justificativa: item.justificativa_revisao ?? 'Atribuição operacional de frota.' } } : {}) }] as [string, ContabilDecisionValue]));
  const result = await importContabilidade(stored.buffer, stored.arquivoNome, stored.preview.periodo, actor, decisions, client, undefined, stored.preview.regra_arla32 ?? ARLA_RULE_VERSION);
  stored.result = result;
  return result;
}

async function getImportResumo(id: string, reimportada: boolean, db: { query: typeof pool.query }): Promise<ContabilImportResumo> {
  const result = await db.query<ContabilImportResumo>(`SELECT i.id,i.arquivo_nome,i.hash_arquivo,count(l.id)::int total,count(l.id) FILTER (WHERE l.classificacao<>'PENDENTE' AND (l.identificacao_frota<>'PENDENTE' OR l.despesa_compartilhada_status='APROVADA'))::int classificados,count(l.id) FILTER (WHERE l.classificacao='PENDENTE' OR (l.identificacao_frota='PENDENTE' AND l.despesa_compartilhada_status<>'APROVADA'))::int pendentes,count(l.id) FILTER (WHERE l.classificacao='PENDENTE')::int pendentes_classificacao,count(l.id) FILTER (WHERE l.identificacao_frota='PENDENTE' AND l.despesa_compartilhada_status<>'APROVADA')::int pendentes_frota FROM importacoes_contabeis i LEFT JOIN lancamentos_contabeis l ON l.importacao_id=i.id WHERE i.id=$1 GROUP BY i.id`, [id]);
  if (!result.rows[0]) throw new ContabilidadeImportError(404, 'Importação contábil não encontrada.');
  return { ...result.rows[0], reimportada };
}

export async function getContabilidadeImport(id: string): Promise<ContabilImportResumo> { return getImportResumo(id, false, pool); }
export async function listContabilidadeImports(): Promise<ContabilImportResumo[]> { return (await pool.query<ContabilImportResumo>(`SELECT i.id,i.arquivo_nome,i.hash_arquivo,count(l.id)::int total,count(l.id) FILTER (WHERE l.classificacao<>'PENDENTE' AND (l.identificacao_frota<>'PENDENTE' OR l.despesa_compartilhada_status='APROVADA'))::int classificados,count(l.id) FILTER (WHERE l.classificacao='PENDENTE' OR (l.identificacao_frota='PENDENTE' AND l.despesa_compartilhada_status<>'APROVADA'))::int pendentes,count(l.id) FILTER (WHERE l.classificacao='PENDENTE')::int pendentes_classificacao,count(l.id) FILTER (WHERE l.identificacao_frota='PENDENTE' AND l.despesa_compartilhada_status<>'APROVADA')::int pendentes_frota,false reimportada FROM importacoes_contabeis i LEFT JOIN lancamentos_contabeis l ON l.importacao_id=i.id GROUP BY i.id ORDER BY i.criado_em DESC`)).rows; }
export async function listContabilidadeItems(importacaoId: string): Promise<unknown[]> { return (await pool.query(`SELECT obra_id,origem_vinculo_obra,data_referencia_obra,data_referencia_obra_estimada,evidencia_vinculo_obra,id,importacao_id,('aba-'||planilha_indice||'-linha-'||linha_original) AS identificador_ocorrencia,planilha_original,planilha_indice,linha_original,controle_original,data_lancamento,data_conta,nota_original,codigo_produto_original,produto_original,tipo_movimentacao_original,quantidade,valor_unitario,valor_total,subcentro_codigo_original,subcentro_original,plano_contas_codigo_original,plano_contas_original,categoria_contabil,classificacao,frota_id,identificacao_frota,motivo_pendencia,natureza_revisao,destinacao_revisao,status_revisao,justificativa_revisao,revisado_por,revisado_em,origem_revisao,dados_originais,motivo_decisao,decisao_duplicidade,duplicidade_decidida_por,duplicidade_decidida_em FROM lancamentos_contabeis WHERE importacao_id=$1 ORDER BY linha_original`, [importacaoId])).rows; }

export async function listContabilidadeHistory(): Promise<unknown[]> {
  const result = await pool.query(`
    SELECT i.id::text AS id, 'IMPORTACAO' AS tipo, i.arquivo_nome, i.criado_em, NULL::timestamptz AS atualizado_em,
      u.username AS usuario, i.status, CASE WHEN i.periodo_inicio IS NOT NULL THEN jsonb_build_object('inicio', i.periodo_inicio::text, 'fim', i.periodo_fim::text) END AS periodo,
      count(l.id)::int AS total, count(l.id)::int AS importados,
      count(l.id) FILTER (WHERE l.classificacao='PENDENTE' OR (l.identificacao_frota='PENDENTE' AND l.despesa_compartilhada_status<>'APROVADA'))::int AS pendentes,
      0::int AS desconsiderados,
      COALESCE(sum(l.valor_total),0)::numeric(18,2)::text AS valor_importado,
      '0.00'::text AS valor_sem_custo,
      COALESCE(sum(l.valor_total) FILTER (WHERE l.classificacao<>'PENDENTE' AND (l.identificacao_frota<>'PENDENTE' OR l.despesa_compartilhada_status='APROVADA')),0)::numeric(18,2)::text AS valor_elegivel,
      i.status AS status_label, i.hash_arquivo
    FROM importacoes_contabeis i
      LEFT JOIN lancamentos_contabeis l ON l.importacao_id=i.id
      LEFT JOIN usuarios u ON u.id=i.criado_por
    GROUP BY i.id, u.username
    UNION ALL
    SELECT p.token AS id, 'PREVIA' AS tipo, p.arquivo_nome, p.criado_em, p.atualizado_em,
      u.username AS usuario, p.status, p.previa->'periodo' AS periodo,
      COALESCE((p.previa->>'total')::int,0) AS total,
      COALESCE((p.previa->'progresso'->>'importados')::int,0) AS importados,
      COALESCE((p.previa->'progresso'->>'pendentes')::int,0) AS pendentes,
      COALESCE((p.previa->'progresso'->>'desconsiderados')::int,0) AS desconsiderados,
      COALESCE(p.previa->'progresso'->>'valor_importado','0.00') AS valor_importado,
      COALESCE((SELECT sum((item->>'valor_total')::numeric) FROM jsonb_array_elements(p.previa->'itens') item WHERE item->>'situacao_importacao'='DESCONSIDERADO' OR item->>'decisao_duplicidade'='DESCONSIDERADA'),0)::numeric(18,2)::text AS valor_sem_custo,
      COALESCE(p.previa->'progresso'->>'valor_pronto','0.00') AS valor_elegivel,
      CASE WHEN COALESCE((p.previa->'progresso'->>'importados')::int,0)=0 AND COALESCE((p.previa->'progresso'->>'pendentes')::int,0)=0 AND COALESCE((p.previa->'progresso'->>'desconsiderados')::int,0)>0 THEN 'ENCERRADA_SEM_CUSTO' ELSE p.status END AS status_label,
      p.hash_arquivo
    FROM previas_contabeis p LEFT JOIN usuarios u ON u.id::text=p.criado_por
    WHERE p.status IN ('CONFIRMADA','CANCELADA')
      AND NOT EXISTS (
        SELECT 1 FROM importacoes_contabeis i
        WHERE i.id::text IN (p.resultado->>'id', p.previa->>'importacao_id')
      )
    ORDER BY criado_em DESC`);
  return result.rows;
}

export async function getContabilidadeHistory(id: string): Promise<Record<string, unknown>> {
  const preview = (await pool.query(`SELECT p.token,p.arquivo_nome,p.status,p.criado_em,p.atualizado_em,u.username,p.previa FROM previas_contabeis p LEFT JOIN usuarios u ON u.id::text=p.criado_por WHERE p.token=$1 AND p.status IN ('CONFIRMADA','CANCELADA')`, [id])).rows[0];
  if (preview) {
    const audits = (await pool.query(`SELECT id,username,role,acao,entidade,entidade_id,dados_anteriores,dados_posteriores,metadata,created_at FROM auditoria WHERE modulo='IMPORTACOES_CONTABEIS' AND (entidade_id=$1 OR entidade_id LIKE $2) ORDER BY created_at ASC`, [id, `${id}:%`])).rows;
    const data = preview.previa as Record<string, unknown>;
    const items = Array.isArray(data.itens) ? data.itens as Array<Record<string, unknown>> : [];
    const decorated = await decorateHistoryItems(items);
    const valorSemCusto = items.filter(item => item.situacao_importacao === 'DESCONSIDERADO' || item.decisao_duplicidade === 'DESCONSIDERADA' || item.despesa_compartilhada_status === 'DESCONSIDERADA').reduce((sum, item) => sum + Number(item.valor_total ?? 0), 0);
    const progress = data.progresso as Record<string, unknown> | undefined;
    const statusLabel = Number(progress?.importados ?? 0) === 0 && Number(progress?.pendentes ?? 0) === 0 && Number(progress?.desconsiderados ?? 0) > 0 ? 'ENCERRADA_SEM_CUSTO' : preview.status;
    return { tipo: 'PREVIA', id: preview.token, arquivo_nome: preview.arquivo_nome, status: preview.status, status_label: statusLabel, criado_em: preview.criado_em, atualizado_em: preview.atualizado_em, usuario: preview.username, periodo: data.periodo, total: data.total, itens: decorated, progresso: data.progresso, valor_sem_custo: valorSemCusto.toFixed(2), decisoes: decorated.filter(item => item.decisao_duplicidade || item.despesa_compartilhada_status === 'DESCONSIDERADA' || item.justificativa_revisao || item.motivo_decisao).map(item => ({ linha_original: item.linha_original, decisao_duplicidade: item.decisao_duplicidade, despesa_compartilhada_status: item.despesa_compartilhada_status, justificativa: item.justificativa_revisao, justificativa_automatica: item.motivo_decisao || null, frota_id: item.frota_id, frota_codigo: item.frota_codigo, obra_id: item.obra_id, obra_codigo: item.obra_codigo, obra_nome: item.obra_nome })), auditoria: audits };
  }
  const imported = (await pool.query(`
    SELECT i.id,i.arquivo_nome,i.status,i.criado_em,i.periodo_inicio::text AS periodo_inicio,i.periodo_fim::text AS periodo_fim,u.username,
      count(l.id)::int AS total,
      count(l.id)::int AS importados,
      count(l.id) FILTER (WHERE l.classificacao='PENDENTE' OR (l.identificacao_frota='PENDENTE' AND l.despesa_compartilhada_status<>'APROVADA'))::int AS pendentes,
      COALESCE(sum(l.valor_total),0)::numeric(18,2)::text AS valor_importado,
      COALESCE(sum(l.valor_total) FILTER (WHERE l.classificacao<>'PENDENTE' AND (l.identificacao_frota<>'PENDENTE' OR l.despesa_compartilhada_status='APROVADA')),0)::numeric(18,2)::text AS valor_elegivel
    FROM importacoes_contabeis i
      LEFT JOIN lancamentos_contabeis l ON l.importacao_id=i.id
      LEFT JOIN usuarios u ON u.id=i.criado_por
    WHERE i.id=$1
    GROUP BY i.id,u.username`, [id])).rows[0];
  if (!imported) throw new ContabilidadeImportError(404, 'Importação contábil histórica não encontrada.');
  const itens = await listContabilidadeItems(id);
  const audits = (await pool.query(`SELECT id,username,role,acao,entidade,entidade_id,dados_anteriores,dados_posteriores,metadata,created_at FROM auditoria WHERE modulo='IMPORTACOES_CONTABEIS' AND entidade_id=$1 ORDER BY created_at ASC`, [id])).rows;
  const decoratedImported: Array<Record<string, any>> = (await decorateHistoryItems(itens as Array<Record<string, unknown>>)).map(item => ({ ...item, situacao_importacao: 'IMPORTADO' }));
  const importedPeriod = imported.periodo_inicio && imported.periodo_fim ? { inicio: imported.periodo_inicio, fim: imported.periodo_fim } : undefined;
  const progresso = { importados: imported.importados, prontos: imported.importados - imported.pendentes, pendentes: imported.pendentes, desconsiderados: 0, valor_importado: imported.valor_importado, valor_pronto: imported.valor_elegivel, valor_pendente: (Number(imported.valor_importado) - Number(imported.valor_elegivel)).toFixed(2) };
  return { tipo: 'IMPORTACAO', ...imported, usuario: imported.username, periodo: importedPeriod, status_label: imported.status, itens: decoratedImported, total: imported.total, desconsiderados: 0, valor_sem_custo: '0.00', valor_importado: imported.valor_importado, valor_elegivel: imported.valor_elegivel, progresso, decisoes: decoratedImported.filter(item => item.decisao_duplicidade || item.despesa_compartilhada_status === 'DESCONSIDERADA' || item.justificativa_revisao || item.motivo_decisao).map(item => ({ linha_original: item.linha_original, decisao_duplicidade: item.decisao_duplicidade, despesa_compartilhada_status: item.despesa_compartilhada_status, justificativa: item.justificativa_revisao, justificativa_automatica: item.motivo_decisao || null, frota_id: item.frota_id, frota_codigo: item.frota_codigo, obra_id: item.obra_id, obra_codigo: item.obra_codigo, obra_nome: item.obra_nome })), auditoria: audits };
}

async function decorateHistoryItems(items: Array<Record<string, unknown>>): Promise<Array<Record<string, unknown>>> {
  const fleetIds = items.map(item => item.frota_id).filter((value): value is string => typeof value === 'string');
  const workIds = items.map(item => item.obra_id).filter((value): value is string => typeof value === 'string');
  const [fleets, works] = await Promise.all([
    fleetIds.length ? pool.query<{ id: string; codigo: string; descricao: string | null }>('SELECT id,codigo,descricao FROM frotas WHERE id=ANY($1::uuid[])', [fleetIds]) : Promise.resolve({ rows: [] as Array<{ id: string; codigo: string; descricao: string | null }> }),
    workIds.length ? pool.query<{ id: string; codigo: string; nome: string }>('SELECT id,codigo,nome FROM obras WHERE id=ANY($1::uuid[])', [workIds]) : Promise.resolve({ rows: [] as Array<{ id: string; codigo: string; nome: string }> }),
  ]);
  const fleetMap = new Map(fleets.rows.map(row => [row.id, row]));
  const workMap = new Map(works.rows.map(row => [row.id, row]));
  return items.map(item => {
    const fleet = typeof item.frota_id === 'string' ? fleetMap.get(item.frota_id) : undefined;
    const work = typeof item.obra_id === 'string' ? workMap.get(item.obra_id) : undefined;
    const original = item.dados_originais && typeof item.dados_originais === 'object' ? item.dados_originais as Record<string, unknown> : {};
    return {
      ...item,
      fornecedor_original: typeof item.fornecedor_original === 'string' ? item.fornecedor_original : originalField(original, ['FORNECEDOR', 'RAZAO SOCIAL', 'NOME FORNECEDOR', 'EMITENTE']),
      frota_codigo: fleet?.codigo ?? (typeof item.frota_codigo === 'string' ? item.frota_codigo : null),
      frota_descricao: fleet?.descricao ?? (typeof item.frota_descricao === 'string' ? item.frota_descricao : null),
      obra_codigo: work?.codigo ?? (typeof item.obra_codigo === 'string' ? item.obra_codigo : null),
      obra_nome: work?.nome ?? (typeof item.obra_nome === 'string' ? item.obra_nome : null),
    };
  });
}

export async function updateContabilidadeItem(id: string, body: { frota_id?: string | null; classificacao?: ContabilClassification }, actor?: AuthenticatedRequestUser): Promise<unknown> {
  if (body.classificacao !== undefined && !['PECAS_EXTERNAS', 'SERVICOS_TERCEIRIZADOS', 'PENDENTE'].includes(body.classificacao)) throw new ContabilidadeImportError(400, 'Classificação inválida.');
  const hasFleet = Object.prototype.hasOwnProperty.call(body, 'frota_id');
  if (hasFleet && body.frota_id) {
    const fleet = await pool.query('SELECT 1 FROM frotas WHERE id=$1 AND status=\'ATIVO\'', [body.frota_id]);
    if (!fleet.rows[0]) throw new ContabilidadeImportError(400, 'A frota informada não existe ou está inativa.');
  }
  const before = (await pool.query('SELECT classificacao,frota_id,identificacao_frota,motivo_pendencia FROM lancamentos_contabeis WHERE id=$1', [id])).rows[0];
  const result = await pool.query(`UPDATE lancamentos_contabeis SET frota_id=CASE WHEN $1::boolean THEN $2::uuid ELSE frota_id END, classificacao=CASE WHEN $3::boolean THEN $4::varchar ELSE classificacao END, identificacao_frota=CASE WHEN $1::boolean AND $2::uuid IS NULL THEN 'PENDENTE' WHEN $1::boolean THEN 'MANUAL' ELSE identificacao_frota END, motivo_pendencia=CASE WHEN (CASE WHEN $3::boolean THEN $4::varchar ELSE classificacao END)<>'PENDENTE' AND (CASE WHEN $1::boolean THEN $2::uuid ELSE frota_id END) IS NOT NULL THEN NULL ELSE motivo_pendencia END WHERE id=$5 RETURNING *`, [hasFleet, body.frota_id ?? null, body.classificacao !== undefined, body.classificacao ?? null, id]);
  if (!result.rows[0]) throw new ContabilidadeImportError(404, 'Lançamento contábil não encontrado.');
  if (actor) await recordAudit({ actor, acao: 'EDITAR', modulo: 'IMPORTACOES_CONTABEIS', entidade: 'lancamentos_contabeis', entidadeId: id, dadosAnteriores: before, dadosPosteriores: { classificacao: result.rows[0].classificacao, frota_id: result.rows[0].frota_id, identificacao_frota: result.rows[0].identificacao_frota, motivo_pendencia: result.rows[0].motivo_pendencia } });
  return result.rows[0];
}
