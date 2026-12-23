import { useEffect, useRef, useState } from 'react'
import { Download, RefreshCw } from 'lucide-react'
import { PageHeader } from '../components/PageHeader'
import { MaintenanceScopeFilters } from '../components/reports/MaintenanceScopeFilters'
import { InternalLaborSection } from '../components/reports/InternalLaborSection'
import '../styles/internal-labor.css'
import { downloadMaintenance, getMaintenanceReport } from '../services/maintenance'
import type { MaintenanceDetail, MaintenanceFilters, MaintenanceFleetSummary, MaintenanceNature, MaintenanceTotals, SharedExpenses, MaintenanceWorkSummary } from '../types/maintenance'
import { formatCurrency } from '../utils/formatters'
import '../styles/maintenance.css'

const initial = (): MaintenanceFilters => {
  const end = new Date()
  const start = new Date(end)
  start.setDate(end.getDate() - 30)
  const fmt = (date: Date) => date.toISOString().slice(0, 10)
  return { data_inicio: fmt(start), data_fim: fmt(end) }
}

const labels: Record<string, string> = { PECAS_EXTERNAS: 'Peças externas', SERVICOS_TERCEIRIZADOS: 'Serviços terceirizados', MATERIAIS_ALMOXARIFADO: 'Materiais do almoxarifado', MAO_DE_OBRA_INTERNA: 'Mão de obra interna' }
const exclusionLabels: Record<string, string> = { PEDAGIO: 'Pedágio fora dos custos de manutenção', FRETE: 'Frete contábil fora dos custos de manutenção', RASTREAMENTO: 'Rastreamento fora dos custos de manutenção', ARLA_32: 'ARLA 32 contábil fora dos custos de manutenção' }
const natureLabels: Record<MaintenanceNature, string> = { MAO_DE_OBRA_INTERNA: 'Mão de obra interna', MATERIAIS_ALMOXARIFADO: 'Materiais do almoxarifado', PECAS_EXTERNAS: 'Peças externas', SERVICOS_TERCEIRIZADOS: 'Serviços terceirizados' }

export function ManutencaoFinanceiraPage() {
  const [filters, setFilters] = useState(initial)
  const [filterReset, setFilterReset] = useState(0)
  const [appliedFilters, setAppliedFilters] = useState(initial)
  const [byWork, setByWork] = useState<MaintenanceWorkSummary[]>([])
  const [rows, setRows] = useState<MaintenanceFleetSummary[] | null>(null)
  const [totals, setTotals] = useState<MaintenanceTotals | null>(null)
  const [details, setDetails] = useState<MaintenanceDetail[] | null>(null)
  const [shared, setShared] = useState<SharedExpenses | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const requestId = useRef(0)
  const controller = useRef<AbortController | null>(null)

  const load = (submitted = filters) => {
    controller.current?.abort()
    const currentId = ++requestId.current
    const currentController = new AbortController()
    controller.current = currentController
    setLoading(true)
    setError('')
    setRows(null)
    setTotals(null)
    setDetails(null)
    setShared(null)
    getMaintenanceReport(submitted, currentController.signal).then(report => {
      if (currentId !== requestId.current || currentController.signal.aborted) return
      setRows(report.summary)
      setTotals(report.totals)
      setDetails(report.details)
      setByWork(report.byWork)
      setAppliedFilters({ ...submitted })
      setShared({ total: report.shared.length, itens: report.shared, aguardando_decisao: report.sharedTotals.pending, aprovadas: report.sharedTotals.approved, desconsideradas: report.sharedTotals.disregarded, valor_aprovado: String(report.sharedTotals.approvedValue) })
    }).catch(() => {
      if (currentId !== requestId.current || currentController.signal.aborted) return
      setError('Não foi possível carregar os dados financeiros.')
    }).finally(() => {
      if (currentId === requestId.current && !currentController.signal.aborted) setLoading(false)
    })
  }

  useEffect(() => {
    load()
    return () => { controller.current?.abort(); requestId.current += 1 }
  }, [])

  const apply = (event: React.FormEvent) => { event.preventDefault(); load() }
  const canExport = !loading && rows !== null && totals !== null
  const selectedNature = appliedFilters.natureza ? natureLabels[appliedFilters.natureza] : 'Todas as naturezas'
  const pendingSharedValue = shared?.itens.filter(item => item.despesa_compartilhada_status === 'AGUARDANDO_DECISAO' && !item.fora_custo_manutencao).reduce((sum, item) => sum + Number(item.valor_total ?? 0), 0) ?? 0

  return <>
    <PageHeader title="Custos de manutenção" subtitle="Análise por obra, frota, natureza e período" />
    <form className="maintenance-filters maintenance-unified-filters" onSubmit={apply}>
      <label>Data inicial<input type="date" value={filters.data_inicio} onChange={e => setFilters({ ...filters, data_inicio: e.target.value })} /></label>
      <label>Data final<input type="date" value={filters.data_fim} onChange={e => setFilters({ ...filters, data_fim: e.target.value })} /></label>
      <MaintenanceScopeFilters filters={filters} resetKey={filterReset} onChange={scope => setFilters({ ...filters, ...scope })} />
      <label>Natureza dos custos<select value={filters.natureza || ''} onChange={e => setFilters({ ...filters, natureza: (e.target.value || undefined) as MaintenanceNature | undefined })}><option value="">Todas as naturezas</option>{(Object.keys(natureLabels) as MaintenanceNature[]).map(value => <option key={value} value={value}>{natureLabels[value]}</option>)}</select></label>
      <div className="maintenance-filter-actions"><button type="button" className="button button--secondary" disabled={loading} onClick={() => { const cleared = initial(); setFilterReset(value => value + 1); setFilters(cleared); load(cleared) }}>Limpar filtros</button>
      <button className="button button--primary" disabled={loading}><RefreshCw size={16} />Aplicar</button></div>
    </form>
    {loading && <p>Carregando dados financeiros...</p>}
    {error && <section className="maintenance-panel"><p className="maintenance-error">{error}</p><p>As seções sem dados carregados não representam valores zerados.</p><button type="button" className="button button--primary" onClick={() => load()} disabled={loading}>Tentar novamente</button></section>}
    {!loading && !error && totals && <section className="maintenance-kpis"><article><span>Custo efetivo</span><strong>{formatCurrency(Number(totals.total_efetivo))}</strong></article><article><span>Peças externas</span><strong>{formatCurrency(Number(totals.pecas_externas))}</strong></article><article><span>Serviços terceirizados</span><strong>{formatCurrency(Number(totals.servicos_terceirizados))}</strong></article><article><span>Materiais</span><strong>{formatCurrency(Number(totals.materiais_almoxarifado))}</strong></article><article><span>Referência de mão de obra</span><strong>{formatCurrency(Number(totals.mao_obra_interna))}</strong></article><article><span>Total gerencial ampliado</span><strong>{formatCurrency(Number(totals.total_gerencial))}</strong></article></section>}
    {!loading && rows && <section className="maintenance-panel"><header><div><h2>Consolidação por frota</h2><p>Filtro aplicado: {selectedNature}. Custo efetivo não inclui mão de obra interna.</p></div><div><button type="button" className="button button--secondary" disabled={!canExport} onClick={() => void downloadMaintenance('pdf', appliedFilters)}><Download size={16} />PDF</button><button type="button" className="button button--secondary" disabled={!canExport} onClick={() => void downloadMaintenance('xlsx', appliedFilters)}><Download size={16} />Excel</button></div></header>{rows.length === 0 ? <p>Nenhum lançamento encontrado no período.</p> : <div className="maintenance-table-wrap"><table><thead><tr><th>Frota / placa</th><th>Lançamentos</th><th>Peças</th><th>Serviços</th><th>Materiais</th><th>Mão de obra</th><th>Custo efetivo</th><th>Total gerencial</th></tr></thead><tbody>{rows.map(row => <tr key={row.frota_id ?? `synthetic-${row.prefixo}`}><td>{row.prefixo}<small>{row.placa || 'Sem placa'}</small></td><td>{row.lancamentos}</td><td>{formatCurrency(Number(row.pecas_externas))}</td><td>{formatCurrency(Number(row.servicos_terceirizados))}</td><td>{formatCurrency(Number(row.materiais_almoxarifado))}</td><td>{formatCurrency(Number(row.mao_obra_interna))}</td><td><strong>{formatCurrency(Number(row.total_efetivo))}</strong></td><td><strong>{formatCurrency(Number(row.total_gerencial))}</strong></td></tr>)}</tbody></table></div>}</section>}
    {!loading && !error && byWork.length > 0 && <section className="maintenance-panel"><h2>Resumo por obra</h2><div className="maintenance-table-wrap"><table><thead><tr><th>Obra</th><th>Lançamentos</th><th>Peças</th><th>Serviços</th><th>Materiais</th><th>Mão de obra informativa</th><th>Custo efetivo</th></tr></thead><tbody>{byWork.map(row => <tr key={row.obra_id ?? 'sem-obra'}><td>{row.obra_codigo ? `${row.obra_codigo} — ` : ''}{row.obra_nome || 'Sem obra vinculada'}</td><td>{row.lancamentos}</td><td>{formatCurrency(Number(row.pecas_externas))}</td><td>{formatCurrency(Number(row.servicos_terceirizados))}</td><td>{formatCurrency(Number(row.materiais_almoxarifado))}</td><td>{formatCurrency(Number(row.mao_obra_interna))}</td><td><strong>{formatCurrency(Number(row.total_efetivo))}</strong></td></tr>)}</tbody></table></div></section>}
    {!loading && shared && <section className="maintenance-panel"><h2>Despesas compartilhadas</h2><p>Valores aprovados e elegíveis para manutenção são apresentados separadamente e não são somados duas vezes. Despesas contábeis fora do escopo permanecem rastreáveis.</p><div className="maintenance-kpis"><article><span>Aguardando decisão</span><strong>{formatCurrency(pendingSharedValue)}</strong><small>{shared.aguardando_decisao} lançamento(s) pendente(s)</small></article><article><span>Manutenção aprovada</span><strong>{formatCurrency(Number(shared.valor_aprovado))}</strong><small>{shared.aprovadas} lançamento(s) aprovado(s) elegível(is)</small></article><article><span>Desconsideradas</span><strong>{shared.desconsideradas}</strong></article></div>{shared.itens.length === 0 ? <p>Nenhuma despesa compartilhada no período.</p> : <div className="maintenance-table-wrap"><table><thead><tr><th>Data</th><th>Descrição</th><th>Quantidade</th><th>Obra</th><th>Plano</th><th>Subcentro</th><th>Documento</th><th>Valor</th><th>Status</th><th>Tratamento</th><th>Responsável</th></tr></thead><tbody>{shared.itens.map(item => <tr key={item.id}><td>{item.data_conta}</td><td>{item.produto_original || '—'}</td><td>{item.quantidade ?? '—'}</td><td>{item.obra_codigo ? `${item.obra_codigo} — ` : ''}{item.obra_nome || 'Sem obra vinculada'}</td><td>{labels[item.classificacao] || item.classificacao}</td><td>{item.subcentro_original || '—'}</td><td>{item.nota_original || item.controle_original || '—'}</td><td>{formatCurrency(Number(item.valor_total))}</td><td>{item.despesa_compartilhada_status}</td><td>{(item.duplicidade_desconsiderada ? 'Duplicidade desconsiderada' : exclusionLabels[item.motivo_fora_custo_manutencao || '']) || (item.despesa_compartilhada_status === 'AGUARDANDO_DECISAO' ? 'Aguardando decisão' : item.despesa_compartilhada_status === 'DESCONSIDERADA' ? 'Desconsiderada' : item.despesa_compartilhada_status === 'APROVADA' && item.fora_custo_manutencao ? 'Fora dos custos de manutenção' : 'Conforme elegibilidade')}</td><td>{item.decidido_por || '—'}</td></tr>)}</tbody></table></div>}</section>}
    {!loading && details && appliedFilters.natureza === 'MAO_DE_OBRA_INTERNA' ? <InternalLaborSection details={details} /> : !loading && details && <section className="maintenance-panel"><h2>Detalhamento por lançamento</h2>{details.length === 0 ? <p>Nenhum lançamento encontrado para {selectedNature.toLowerCase()}.</p> : <div className="maintenance-table-wrap"><table><thead><tr><th>Data</th><th>Referência</th><th>Obra</th><th>Natureza</th><th>Descrição</th><th>Quantidade</th><th>Unidade</th><th>Valor</th><th>Origem</th></tr></thead><tbody>{details.map((row, index) => <tr key={`${row.origem}-${row.referencia}-${index}`}><td>{row.data?.split('-').reverse().join('/')}</td><td>{row.referencia}</td><td>{row.obra_codigo ? `${row.obra_codigo} — ` : ''}{row.obra_nome || 'Sem obra vinculada'}</td><td>{labels[row.categoria] || row.categoria}</td><td>{row.descricao}</td><td>{row.quantidade ?? '—'}</td><td>{row.unidade || '—'}</td><td>{formatCurrency(Number(row.valor))}</td><td>{row.origem}</td></tr>)}</tbody></table></div>}</section>}
  </>
}
