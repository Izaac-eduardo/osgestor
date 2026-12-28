import { useEffect, useState, type FormEvent } from 'react'
import { useAuth } from '../auth/AuthContext'
import { PageHeader } from '../components/PageHeader'
import { SharedDecisionSection, type SharedDecisionItem } from '../components/accounting/SharedDecisionSection'
import { api } from '../services/api'
import { isDemoMode } from '../services/api'
import { demoDate } from '../services/demo/dates'
import { createDemoSampleFile } from '../services/demo/samples'
import { getFleets } from '../services/fleets'
import type { Fleet } from '../types/fleets'
import { responseArray } from '../services/response-shapes'
import { getImportDecisionErrorMessage } from '../utils/import-decision-error'
import { formatCurrency, formatDate } from '../utils/formatters'
import '../styles/maintenance.css'

type ImportSummary = { id: string; arquivo_nome: string; criado_em?: string | null; status?: string | null; valor_elegivel?: string | number | null; total: number; classificados: number; pendentes: number; pendentes_classificacao: number; pendentes_frota: number; reimportada: boolean }
type ImportItem = { valor_total: string | number | null; motivo_pendencia: string | null; despesa_compartilhada_status: string | null }
type PreviewItem = SharedDecisionItem & { produto_original: string | null; subcentro_original: string | null; combustivel_status: string | null; motivo_pendencia: string | null; revisao_status: string; natureza_revisao: string; destinacao_revisao: string; classificacao: string; frota_id: string | null; sugestao_revisao: string; fora_periodo_autorizado: boolean; valor_total_invalido: boolean }
type Preview = { token: string; arquivo_nome: string; hash_arquivo: string; arquivo_ja_importado: boolean; total: number; periodo: { inicio: string; fim: string }; intervalo_observado: { inicio: string | null; fim: string | null }; historico_sem_periodo: number; periodo_sobreposto: boolean; frotas_identificadas: string[]; duplicados: number; valor_duplicado: string; fora_periodo: number; valor_fora_periodo: string; pendentes: number; valor_pendente_classificacao: string; valor_compartilhado_aguardando: string; valor_excluido_escopo: string; compartilhadas_aguardando: number; compartilhadas_aprovadas: number; compartilhadas_desconsideradas: number; valor_compartilhado_aprovado: string; confirmacao_bloqueada: boolean; total_elegivel: string; itens: PreviewItem[] }
type Decision = 'APROVAR' | 'DESCONSIDERAR' | 'AGUARDAR'

const pendingReasonLabels: Record<string, string> = { CLASSIFICACAO_NAO_MAPEADA: 'Classificação não identificada', FROTA_NAO_IDENTIFICADA: 'Frota não identificada', DESPESA_COMPARTILHADA_AGUARDANDO_DECISAO: 'Aguardando decisão de FROTAS DIVERSAS', DATA_CONTA_NAO_INFORMADA: 'Data Conta não informada', DATA_CONTA_FORA_DO_PERIODO: 'Data Conta fora do período', COMPETENCIA_ANTERIOR_A_NOVEMBRO_2026: 'Competência anterior ao início autorizado', COMBUSTIVEL_AMBIGUO: 'Combustível com classificação ambígua', DUPLICADO_EM_IMPORTACAO_ANTERIOR: 'Já consta em importação anterior', VALOR_TOTAL_INVALIDO: 'Valor inválido', POSSIVEL_DUPLICIDADE_NO_ARQUIVO: 'Possível repetição no arquivo' }
const reasonLabel = (item: PreviewItem): string => item.fora_periodo_autorizado ? 'Data Conta fora do período informado' : item.combustivel_status === 'FORA_ESCOPO_COMBUSTIVEL' ? 'Fora do escopo: combustível' : item.despesa_compartilhada_status === 'AGUARDANDO_DECISAO' ? 'Aguardando decisão' : item.despesa_compartilhada_status === 'APROVADA' ? 'Incluída' : item.despesa_compartilhada_status === 'DESCONSIDERADA' ? 'Desconsiderada' : item.valor_total_invalido ? 'Valor inválido' : item.duplicado_no_arquivo ? 'Possível repetição' : item.motivo_pendencia?.split(',').map(reason => pendingReasonLabels[reason] || 'Revisar lançamento').join(', ') || 'Pronto para confirmação'
const criticalReason = (item: PreviewItem): string => item.bloqueios_decisao.map(block => block.mensagem).join(' ') || item.motivo_pendencia?.split(',').map(reason => pendingReasonLabels[reason] || reason).join(', ') || 'Inconsistência financeira'
const currentMonthStart = () => { const now = new Date(); return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01` }

const reviewOptions = [
  { label: 'Peças e materiais', natureza: 'PECAS_MATERIAIS_MANUTENCAO', destinacao: 'APLICACAO_DIRETA_FROTA', classificacao: 'PECAS_EXTERNAS' },
  { label: 'Pneus', natureza: 'PNEUS', destinacao: 'APLICACAO_DIRETA_FROTA', classificacao: 'PECAS_EXTERNAS' },
  { label: 'Óleos e lubrificantes', natureza: 'OLEOS_LUBRIFICANTES', destinacao: 'APLICACAO_DIRETA_FROTA', classificacao: 'PECAS_EXTERNAS' },
  { label: 'Materiais elétricos', natureza: 'MATERIAIS_ELETRICOS', destinacao: 'APLICACAO_DIRETA_FROTA', classificacao: 'PECAS_EXTERNAS' },
  { label: 'Ferragens e parafusos', natureza: 'FERRAGENS_PARAFUSOS', destinacao: 'APLICACAO_DIRETA_FROTA', classificacao: 'PECAS_EXTERNAS' },
  { label: 'Uso e consumo', natureza: 'USO_E_CONSUMO', destinacao: 'APLICACAO_DIRETA_FROTA', classificacao: 'PECAS_EXTERNAS' },
  { label: 'Serviço terceirizado', natureza: 'SERVICOS_TERCEIRIZADOS', destinacao: 'NAO_APLICAVEL', classificacao: 'SERVICOS_TERCEIRIZADOS' },
  { label: 'Estoque / almoxarifado', natureza: 'ESTOQUE_ALMOXARIFADO', destinacao: 'ESTOQUE_ALMOXARIFADO', classificacao: 'PENDENTE' },
  { label: 'Fora do escopo', natureza: 'FORA_ESCOPO', destinacao: 'FORA_DO_ESCOPO', classificacao: 'PENDENTE' }
] as const

export function ImportarContabilidadePage() {
  const { isAdmin } = useAuth(); const [file, setFile] = useState<File | null>(null); const [periodStart, setPeriodStart] = useState(''); const [periodEnd, setPeriodEnd] = useState(''); const [imports, setImports] = useState<ImportSummary[]>([]); const [preview, setPreview] = useState<Preview | null>(null); const [message, setMessage] = useState(''); const [error, setError] = useState(''); const [historyError, setHistoryError] = useState(''); const [historyEligibleValues, setHistoryEligibleValues] = useState<Record<string, number | null>>({}); const [loading, setLoading] = useState(true); const [busy, setBusy] = useState(false); const [fleets, setFleets] = useState<Fleet[]>([])
  const [reviewChoices, setReviewChoices] = useState<Record<number, {
    natureza: string
    destinacao: string
    classificacao: string
    frotaId: string
  }>>({})

  const load = async () => { setLoading(true); setHistoryError(''); try { const summaries = responseArray<ImportSummary>((await api.get('/contabilidade/importacoes')).data, 'lista de importações contábeis'); setImports(summaries); const values = await Promise.all(summaries.map(async summary => { if (summary.valor_elegivel !== undefined && summary.valor_elegivel !== null) return [summary.id, Number(summary.valor_elegivel)] as const; try { const items = (await api.get<{ itens?: ImportItem[] }>(`/contabilidade/importacoes/${summary.id}`)).data.itens || []; const eligible = items.filter(item => !item.motivo_pendencia && ['NAO_COMPARTILHADA', 'APROVADA'].includes(item.despesa_compartilhada_status || '')); return [summary.id, eligible.reduce((total, item) => total + Number(item.valor_total || 0), 0)] as const } catch { return [summary.id, null] as const } })); setHistoryEligibleValues(Object.fromEntries(values)); if (values.some(([, value]) => value === null)) setHistoryError('Alguns valores elegíveis não puderam ser consultados.') } catch { setImports([]); setHistoryEligibleValues({}); setError('Não foi possível carregar as importações contábeis.') } finally { setLoading(false) } }
  useEffect(() => {
    void load()
    void getFleets()
      .then(data => setFleets(data.filter(fleet => fleet.status === 'ATIVO')))
      .catch(() => setError('Não foi possível carregar as frotas para revisão.'))
  }, [])
  const analyze = async (event: FormEvent) => { event.preventDefault(); if (!file || !periodStart || !periodEnd || busy) return; const form = new FormData(); form.append('arquivo', file); form.append('periodo_inicio', periodStart); form.append('periodo_fim', periodEnd); setBusy(true); setError(''); try { setPreview((await api.post<Preview>('/contabilidade/importacoes/analisar', form)).data); setMessage('Arquivo analisado. Nenhum lançamento foi gravado.') } catch (failure) { setError(getImportDecisionErrorMessage(failure, 'Não foi possível analisar o arquivo.')) } finally { setBusy(false) } }
  const decide = async (item: PreviewItem, decisao: Decision) => { if (!preview || busy || item.bloqueios_decisao.length) return; setBusy(true); try { setPreview((await api.patch<Preview>(`/contabilidade/importacoes/${preview.token}/itens/${item.linha_original}/decisao`, { decisao })).data) } catch (failure) { setError(getImportDecisionErrorMessage(failure, 'Não foi possível registrar a decisão.')) } finally { setBusy(false) } }
  const reviewDuplicate = async (item: PreviewItem, decision: Decision) => { if (!preview || busy || !isAdmin) return; setBusy(true); setError(''); try { setPreview((await api.patch<Preview>(`/contabilidade/importacoes/${preview.token}/itens/${item.linha_original}/revisar-duplicidade`, { decisao: decision })).data); setMessage(decision === 'APROVAR' ? 'Ocorrência incluída após revisão ADMIN.' : 'Ocorrência desconsiderada após revisão ADMIN.') } catch (failure) { setError(getImportDecisionErrorMessage(failure, 'Não foi possível registrar a decisão da possível repetição.')) } finally { setBusy(false) } }
  const updateReviewChoice = (
    item: PreviewItem,
    changes: Partial<{
      natureza: string
      destinacao: string
      classificacao: string
      frotaId: string
    }>
  ) => {
    setReviewChoices(previous => ({
      ...previous,
      [item.linha_original]: {
        ...{
          natureza: item.natureza_revisao || 'PENDENTE',
          destinacao: item.destinacao_revisao || 'PENDENTE',
          classificacao: item.classificacao || 'PENDENTE',
          frotaId: item.frota_id || ''
        },
        ...previous[item.linha_original],
        ...changes
      }
    }))
  }

  const reviewClassification = async (
    item: PreviewItem,
    natureza: string,
    destinacao: string,
    classificacao: string,
    frotaId?: string
  ) => {
    if (!preview || busy || !isAdmin) return
    setBusy(true)
    setError('')
    try {
      const response = await api.patch<Preview>(
        `/contabilidade/importacoes/${preview.token}/itens/${item.linha_original}/revisao`,
        {
          natureza,
          destinacao,
          classificacao,
          ...(frotaId ? { frota_id: frotaId } : {})
        }
      )
      setPreview(response.data)
      setMessage(`Revisão da linha ${item.linha_original} registrada.`)
    } catch (failure) {
      setError(getImportDecisionErrorMessage(failure, 'Não foi possível revisar o lançamento.'))
    } finally {
      setBusy(false)
    }
  }

  const confirm = async () => { if (!preview || busy || preview.arquivo_ja_importado || preview.confirmacao_bloqueada) return; setBusy(true); try { await api.post(`/contabilidade/importacoes/${preview.token}/confirmar`); setPreview(null); setFile(null); setMessage('Importação concluída após confirmação.'); await load() } catch (failure) { setError(getImportDecisionErrorMessage(failure, 'Não foi possível confirmar a importação.')) } finally { setBusy(false) } }
  const shared = preview?.itens.filter(item => item.despesa_compartilhada_status === 'AGUARDANDO_DECISAO' && item.combustivel_status !== 'FORA_ESCOPO_COMBUSTIVEL') ?? []
  const critical = preview?.itens.filter(item => item.despesa_compartilhada_status !== 'AGUARDANDO_DECISAO' && (item.bloqueios_decisao.length > 0 || (item.revisao_status !== 'RESOLVIDA' && Boolean(item.motivo_pendencia)) || item.combustivel_status === 'AMBIGUO')) ?? []

  return <><PageHeader title="Importar contabilidade" subtitle="Analise e confirme relatórios contábeis" /><form className="maintenance-panel accounting-upload" onSubmit={analyze}>
    <label className="accounting-upload__field"><span>Início da competência</span><input type="date" min={isDemoMode ? demoDate(365) : '2026-11-01'} required value={periodStart} onChange={event => setPeriodStart(event.target.value)} /></label>
    <label className="accounting-upload__field"><span>Fim da competência</span><input type="date" min={isDemoMode ? demoDate(365) : '2026-11-01'} required value={periodEnd} onChange={event => setPeriodEnd(event.target.value)} /></label>
    <label className="accounting-upload__field"><span>Arquivo contábil</span><input type="file" accept={isDemoMode ? '.csv' : '.xls,.xlsx'} required={!isDemoMode} onChange={event => setFile(event.target.files?.[0] || null)} /><small className="accounting-upload__filename">{file?.name || 'Nenhum arquivo selecionado'}</small></label>
    {isDemoMode && <div className="accounting-upload__message"><button type="button" className="button button--secondary" disabled={busy} onClick={() => { setFile(createDemoSampleFile('contabilidade')); setPeriodStart(currentMonthStart()); setPeriodEnd(demoDate()); setError(''); setMessage('Amostra local fictícia selecionada.') }}>Usar amostra fictícia DEMO</button><p>Somente a amostra sintética local é processada; dados externos não são enviados nem persistidos.</p></div>}
    <button className="button button--primary accounting-upload__submit" disabled={!file || !periodStart || !periodEnd || busy}>{busy ? 'Analisando arquivo…' : 'Analisar arquivo'}</button>
    {message && <p className="accounting-upload__message" role="status">{message}</p>}{error && <p className="maintenance-error accounting-upload__message" role="alert">{error}</p>}
  </form>
    {preview && <section className="maintenance-panel"><header><h2>Prévia — {preview.arquivo_nome}</h2><button type="button" className="button button--primary" disabled={busy || preview.arquivo_ja_importado || preview.confirmacao_bloqueada} onClick={() => void confirm()}>Confirmar importação</button></header><p>Competência informada: {formatDate(preview.periodo.inicio)} a {formatDate(preview.periodo.fim)}. Datas no arquivo: {formatDate(preview.intervalo_observado.inicio)} a {formatDate(preview.intervalo_observado.fim)}.</p><p>Pendentes: {preview.pendentes} · Total elegível: {formatCurrency(Number(preview.total_elegivel))}</p><p>Classificação pendente: {formatCurrency(Number(preview.valor_pendente_classificacao))} · Compartilhadas aguardando: {formatCurrency(Number(preview.valor_compartilhado_aguardando))} · Fora do escopo: {formatCurrency(Number(preview.valor_excluido_escopo))}</p><p>Compartilhadas: {preview.compartilhadas_aguardando} aguardando · {preview.compartilhadas_aprovadas} aprovadas · {preview.compartilhadas_desconsideradas} desconsideradas</p>{preview.confirmacao_bloqueada && <p className="maintenance-warning">Confirmação bloqueada por pendências ou inconsistências críticas.</p>}{preview.arquivo_ja_importado && <p className="maintenance-warning">Este arquivo já consta no histórico; a confirmação está bloqueada.</p>}{preview.historico_sem_periodo > 0 && <p className="maintenance-warning">Há {preview.historico_sem_periodo} importação(ões) anterior(es) sem período contábil.</p>}{preview.periodo_sobreposto && <p className="maintenance-warning">O intervalo informado se sobrepõe a um período já confirmado.</p>}{preview.fora_periodo > 0 && <p className="maintenance-warning">{preview.fora_periodo} lançamento(s) têm Data Conta ausente ou fora do intervalo informado.</p>}
      {critical.length > 0 && <section aria-labelledby="accounting-critical-title"><h3 id="accounting-critical-title">Inconsistências críticas ({critical.length})</h3><p>A confirmação permanece bloqueada até que os controles administrativos ou financeiros aplicáveis sejam resolvidos.</p><div className="maintenance-table-wrap"><table><thead><tr><th>Linha</th><th>Produto</th><th>Subcentro</th><th>Motivo</th><th>Ações</th></tr></thead><tbody>{critical.map(item => {
        const choice = reviewChoices[item.linha_original]
        const selected = reviewOptions.find(option =>
          option.natureza === choice?.natureza &&
          option.destinacao === choice?.destinacao &&
          option.classificacao === choice?.classificacao
        )
        const fleetId = choice?.frotaId ?? item.frota_id ?? ''
        const blocked = item.bloqueios_decisao.length > 0 || item.combustivel_status === 'AMBIGUO'
        return <tr key={item.linha_original}>
          <td>{item.linha_original}</td>
          <td>{item.produto_original || '—'}</td>
          <td>{item.subcentro_original || '—'}</td>
          <td>{criticalReason(item)}</td>
          <td>
            {isAdmin && item.duplicado_no_arquivo && !item.duplicidade_revisada && !item.bloqueios_decisao.some(block => block.codigo !== 'DUPLICATE_IN_FILE') && <>
              <button
                type="button"
                className="button button--primary"
                disabled={busy}
                onClick={() => void reviewDuplicate(item, 'APROVAR')}
              >Incluir</button>
              <button
                type="button"
                className="button"
                disabled={busy}
                onClick={() => void reviewDuplicate(item, 'DESCONSIDERAR')}
              >Desconsiderar</button>
            </>}
            {isAdmin && !blocked ? <>
              <select
                aria-label={`Classificação da linha ${item.linha_original}`}
                value={selected ? reviewOptions.indexOf(selected).toString() : ''}
                disabled={busy}
                onChange={event => {
                  const option = reviewOptions[Number(event.target.value)]
                  if (option) updateReviewChoice(item, {
                    natureza: option.natureza,
                    destinacao: option.destinacao,
                    classificacao: option.classificacao
                  })
                }}
              >
                <option value="">Selecione a classificação</option>
                {reviewOptions.map((option, index) =>
                  <option key={option.natureza} value={index}>{option.label}</option>
                )}
              </select>
              {selected?.destinacao === 'APLICACAO_DIRETA_FROTA' && <select
                aria-label={`Frota da linha ${item.linha_original}`}
                value={fleetId}
                disabled={busy}
                onChange={event => updateReviewChoice(item, { frotaId: event.target.value })}
              >
                <option value="">Selecione a frota</option>
                {fleets.map(fleet =>
                  <option key={fleet.id} value={fleet.id}>
                    {fleet.codigo} — {fleet.descricao || fleet.placa || 'Sem descrição'}
                  </option>
                )}
              </select>}
              <button type="button" className="button button--primary"
                disabled={busy || !selected || (selected.destinacao === 'APLICACAO_DIRETA_FROTA' && !fleetId)}
                onClick={() => {
                  if (selected) void reviewClassification(
                    item, selected.natureza, selected.destinacao,
                    selected.classificacao, fleetId || undefined
                  )
                }}
              >Salvar revisão</button>
            </> : <span>{blocked ? 'Exige tratamento específico' : 'Revisão administrativa necessária'}</span>}
          </td>
        </tr>
      })}</tbody></table></div></section>}
      <div className="maintenance-table-wrap"><table><thead><tr><th>Linha</th><th>Produto</th><th>Subcentro</th><th>Data</th><th>Valor</th><th>Situação</th></tr></thead><tbody>{preview.itens.map(item => <tr key={item.linha_original}><td>{item.linha_original}</td><td>{item.produto_original || '—'}</td><td>{item.subcentro_original || '—'}</td><td>{item.data_conta ? formatDate(item.data_conta) : '—'}</td><td>{item.valor_total == null ? '—' : formatCurrency(item.valor_total)}</td><td>{reasonLabel(item)}</td></tr>)}</tbody></table></div><SharedDecisionSection items={shared} busy={busy} isAdmin={isAdmin} onReviewDuplicate={(item, decision) => void reviewDuplicate(item as PreviewItem, decision)} onDecision={(item, decision) => void decide(item as PreviewItem, decision)} /></section>}
    {loading ? <p>Carregando histórico...</p> : <section className="maintenance-panel"><header><div><h2>Histórico de importações</h2><p>{imports.length} arquivo(s) encontrado(s).</p></div></header>{historyError && <p className="maintenance-warning">{historyError}</p>}{imports.length === 0 ? <p>Nenhuma importação contábil encontrada.</p> : <div className="maintenance-table-wrap"><table><thead><tr><th>Arquivo</th><th>Data/hora</th><th>Status</th><th>Lançamentos</th><th>Elegíveis</th><th>Pendências</th><th>Valor elegível</th></tr></thead><tbody>{imports.map(item => { const value = item.valor_elegivel === undefined || item.valor_elegivel === null ? historyEligibleValues[item.id] : Number(item.valor_elegivel); return <tr key={item.id}><td>{item.arquivo_nome}</td><td>{item.criado_em ? formatDate(item.criado_em) : 'Não disponível'}</td><td>{item.status || 'Registrada'}</td><td>{item.total}</td><td>{item.classificados}</td><td>{item.pendentes}</td><td>{value === null || value === undefined ? 'Não disponível' : formatCurrency(value)}</td></tr> })}</tbody></table></div>}</section>}
  </>
}
