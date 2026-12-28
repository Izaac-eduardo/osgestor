import { useEffect, useMemo, useState } from 'react'
import { useAuth } from '../auth/AuthContext'
import { PageHeader } from '../components/PageHeader'
import { api } from '../services/api'
import { getFleets } from '../services/fleets'
import { getProjects } from '../services/projects'
import type { Fleet } from '../types/fleets'
import type { Project } from '../types/projects'
import { getImportDecisionErrorMessage } from '../utils/import-decision-error'
import { demoLotationRows } from '../services/demo/samples'
import '../styles/maintenance.css'
import '../styles/lotacao.css'
import '../styles/lotacao-layout.css'

type History = { id: string; obra_id: string; data_inicio: string; data_fim: string | null; data_observada: string; ultima_observacao: string; origem?: string; data_efetiva_conhecida?: boolean; justificativa?: string | null; importacao_id?: string | null }
type Occurrence = { chave: string; aba: string; linha: number; coluna: string; frota_original: string; obra_original: string; contexto_original: string }
type Row = { chave: string; aba: string; linha: number; coluna: string; grupo_id: string; grupo_tipo: string; contexto_original: string; frota_original: string; obra_original: string; frota_id?: string; obra_id?: string; frota_correspondencia?: string; obra_correspondencia?: string; data_efetiva?: string; ignorada?: boolean; ocorrencias?: Occurrence[]; grupo_duplicidade_id?: string; conflito_duplicidade?: boolean; acao: string; motivo?: string; atual?: History }
type Preview = { id: string; arquivo_nome: string; data_referencia: string; status: string; itens: Row[]; resumo: Record<string, number>; ausentes: Array<{ frota_id: string; codigo: string; obra_id: string }> }
type Current = { frota_id: string; codigo: string; descricao: string | null; obra_id: string | null; obra_codigo: string | null; obra_nome: string | null; data_inicio: string | null; data_fim: string | null; origem: string | null; data_observada: string | null; data_efetiva_conhecida: boolean | null }
type Import = { id: string; arquivo_nome: string; data_referencia: string; status: string; criado_em: string }
type ReviewChange = Record<string, unknown> & { chave: string }
type WorkAlias = { id: string; nome_original: string; obra_id: string; obra_codigo: string; obra_nome: string; ativo: boolean }

const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' }).format(new Date())
const formatDate = (value: string | null | undefined) => value ? new Intl.DateTimeFormat('pt-BR', { timeZone: 'UTC' }).format(new Date(`${value.slice(0, 10)}T00:00:00Z`)) : value
const labels: Record<string, string> = { NOVA: 'Nova lotação', TRANSFERENCIA: 'Transferência', SEM_ALTERACAO: 'Sem alteração', FROTA_DESCONHECIDA: 'Frota não identificada', OBRA_DESCONHECIDA: 'Obra não identificada', CONFLITO: 'Conflito', RETROATIVO: 'Retroativo: revisão ADMIN', IGNORADA: 'Ignorada explicitamente', AUSENTES: 'Ausentes no mapa', FROTAS_IDENTIFICADAS: 'Frotas identificadas', OBRAS_IDENTIFICADAS: 'Obras identificadas', FROTAS_NAO_IDENTIFICADAS: 'Códigos de frota pendentes', OBRAS_NAO_IDENTIFICADAS: 'Obras pendentes', EQUIPAMENTOS_CANDIDATOS: 'Códigos candidatos', OCORRENCIAS_ORIGINAIS: 'Ocorrências na origem', FROTAS_IDENTIFICADAS_EXATAS: 'Correspondências exatas', FROTAS_IDENTIFICADAS_POR_ALIAS: 'Frotas identificadas por alias', OBRAS_IDENTIFICADAS_POR_ALIAS: 'Obras identificadas por alias', DUPLICADOS_CONFLITANTES: 'Grupos duplicados em conflito', ABAS_DE_EQUIPE: 'Abas de equipe' }

export function LotacaoFrotasPage() {
  const { isAdmin, user } = useAuth()
  const canPrepare = user?.role === 'ADMIN' || user?.role === 'OPERADOR'
  const [fleets, setFleets] = useState<Fleet[]>([])
  const [works, setWorks] = useState<Project[]>([])
  const [current, setCurrent] = useState<Current[]>([])
  const [imports, setImports] = useState<Import[]>([])
  const [reference, setReference] = useState(today)
  const [search, setSearch] = useState('')
  const [workFilter, setWorkFilter] = useState('')
  const [unknown, setUnknown] = useState(false)
  const [mapDate, setMapDate] = useState(today)
  const [preview, setPreview] = useState<Preview | null>(null)
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [historyFleet, setHistoryFleet] = useState('')
  const [history, setHistory] = useState<History[]>([])
  const [historyLoading, setHistoryLoading] = useState(false)
  const [historyError, setHistoryError] = useState('')
  const [manualFleet, setManualFleet] = useState('')
  const [manualWork, setManualWork] = useState('')
  const [effective, setEffective] = useState(today)
  const [observed, setObserved] = useState(today)
  const [justification, setJustification] = useState('')
  const [retro, setRetro] = useState(false)
  const [selection, setSelection] = useState<string[]>([])
  const [bulkFleet, setBulkFleet] = useState('')
  const [bulkWork, setBulkWork] = useState('')
  const [statusFilter, setStatusFilter] = useState('TODOS')
  const [sheetFilter, setSheetFilter] = useState('')
  const [groupFilter, setGroupFilter] = useState('')
  const [fleetPage, setFleetPage] = useState(1)
  const [workAliases, setWorkAliases] = useState<WorkAlias[]>([])
  const [aliasName, setAliasName] = useState('')
  const [aliasWork, setAliasWork] = useState('')
  const [aliasId, setAliasId] = useState('')
  const [groupName, setGroupName] = useState('')
  const [groupWork, setGroupWork] = useState('')
  const [cancelTarget, setCancelTarget] = useState<Import | null>(null)
  const fleetPageSize = 50

  const workLabel = (id: string) => { const work = works.find(item => item.id === id); return work ? `${work.codigo} · ${work.nome}` : id }
  const loadImports = async () => setImports((await api.get<Import[]>('/lotacoes/importacoes')).data)
  const loadCurrent = async () => setCurrent((await api.get<Current[]>('/lotacoes', { params: { data_referencia: reference, busca: search || undefined, obra_id: workFilter || undefined, sem_lotacao: unknown } })).data)
  useEffect(() => { void Promise.all([getFleets().then(setFleets), getProjects().then(setWorks), loadImports()]).catch(() => setError('Não foi possível carregar cadastros e importações.')) }, [])
  useEffect(() => {
    let active = true
    setLoading(true)
    api.get<Current[]>('/lotacoes', { params: { data_referencia: reference, busca: search || undefined, obra_id: workFilter || undefined, sem_lotacao: unknown } })
      .then(result => { if (active) setCurrent(result.data) })
      .catch(() => { if (active) setError('Não foi possível consultar a lotação.') })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [reference, search, workFilter, unknown])

  const run = async (operation: () => Promise<void>) => {
    if (busy) return
    setBusy(true); setError(''); setMessage('')
    try { await operation() } catch (cause) { setError(getImportDecisionErrorMessage(cause, 'Não foi possível concluir a operação.')) }
    finally { setBusy(false) }
  }
  const analyzeDemoMap = () => {
    if (busy) return
    void run(async () => {
      const response = await api.post<Preview>('/lotacoes/importacoes/analisar', {
        arquivo_nome: 'mapa-lotacao-ficticio-demo.json',
        data_referencia: mapDate,
        rows: demoLotationRows(),
      })
      setPreview(response.data)
      setSelection([])
      await loadImports()
      setMessage('Amostra sintética analisada localmente. Nenhuma planilha externa foi processada.')
    })
  }
  const refreshPreview = async () => {
    if (!preview) return
    await run(async () => { setPreview((await api.patch<Preview>(`/lotacoes/importacoes/${preview.id}/revisar`, { alteracoes: [] })).data); setMessage('Prévia atualizada com o histórico vigente.') })
  }
  const review = async (changes: ReviewChange[]) => {
    if (!preview || !changes.length) return
    await run(async () => { setPreview((await api.patch<Preview>(`/lotacoes/importacoes/${preview.id}/revisar`, { alteracoes: changes })).data); setSelection([]) })
  }
  const cancelImport = async () => {
    if (!cancelTarget) return
    await run(async () => { await api.post(`/lotacoes/importacoes/${cancelTarget.id}/cancelar`); if (preview?.id === cancelTarget.id) setPreview(current => current ? { ...current, status: 'CANCELADA' } : current); await loadImports(); setCancelTarget(null); setMessage('Prévia cancelada e preservada no histórico.') })
  }
  const historyFor = async (id: string) => {
    if (busy) return
    setHistoryFleet(id); setHistory([]); setHistoryError(''); setHistoryLoading(true)
    try { setHistory((await api.get<History[]>(`/lotacoes/frotas/${id}/historico`)).data) }
    catch { setHistoryError('Não foi possível carregar o histórico desta frota.') }
    finally { setHistoryLoading(false) }
  }

  const visibleRows = useMemo(() => (preview?.itens ?? []).filter(row => {
    if (statusFilter === 'PENDENTES' && !['FROTA_DESCONHECIDA', 'OBRA_DESCONHECIDA', 'CONFLITO', 'RETROATIVO'].includes(row.acao)) return false
    if (statusFilter === 'CONFLITOS' && row.acao !== 'CONFLITO') return false
    if (statusFilter === 'FROTAS' && row.acao !== 'FROTA_DESCONHECIDA') return false
    if (statusFilter === 'OBRAS' && row.acao !== 'OBRA_DESCONHECIDA') return false
    if (sheetFilter && row.aba !== sheetFilter) return false
    if (groupFilter && row.grupo_id !== groupFilter) return false
    return true
  }), [preview, statusFilter, sheetFilter, groupFilter])
  const eligibleRows = visibleRows.filter(row => !row.ignorada && row.acao !== 'CONFLITO')
  const sheets = [...new Set(preview?.itens.map(row => row.aba) ?? [])]
  const groups = [...new Map((preview?.itens ?? []).map(row => [row.grupo_id, row.contexto_original || row.grupo_id])).entries()]
  const pendingNames = [...new Set((preview?.itens ?? []).filter(row => !row.obra_id && row.obra_original && !row.ignorada).map(row => row.obra_original))].sort()
  const fleetPageCount = Math.max(1, Math.ceil(current.length / fleetPageSize))
  const pagedCurrent = current.slice((fleetPage - 1) * fleetPageSize, fleetPage * fleetPageSize)

  const applyBulk = async () => {
    if (!preview || !selection.length || (!bulkFleet && !bulkWork)) return
    const changes: ReviewChange[] = selection.map(chave => ({ chave, ...(bulkFleet ? { frota_id: bulkFleet } : {}), ...(bulkWork ? { obra_id: bulkWork } : {}) }))
    if (!window.confirm(`Aplicar ${bulkFleet ? 'a frota selecionada' : ''}${bulkFleet && bulkWork ? ' e ' : ''}${bulkWork ? 'a obra selecionada' : ''} a ${changes.length} linhas?`)) return
    await review(changes)
    setBulkFleet(''); setBulkWork('')
  }

  return <>
    {cancelTarget && <div className="lotacao-history-backdrop" role="presentation" onClick={() => setCancelTarget(null)}><section className="maintenance-panel lotacao-history-dialog" role="dialog" aria-modal="true" aria-labelledby="lotacao-cancel-title" onClick={event => event.stopPropagation()}><header className="lotacao-preview-heading"><div><h2 id="lotacao-cancel-title">Cancelar prévia</h2><p>{cancelTarget.arquivo_nome} · {cancelTarget.data_referencia}</p></div></header><p>A prévia será preservada no histórico e não poderá mais ser editada ou confirmada. Nenhuma lotação existente será alterada.</p><div className="lotacao-heading-actions"><button type="button" className="button button--secondary" disabled={busy} onClick={() => setCancelTarget(null)}>Voltar</button><button type="button" className="button button--primary" disabled={busy} onClick={() => void cancelImport()}>Confirmar cancelamento</button></div></section></div>}
    {historyFleet && <div className="lotacao-history-backdrop" role="presentation" onClick={() => setHistoryFleet('')}><section className="maintenance-panel lotacao-history-dialog" role="dialog" aria-modal="true" aria-labelledby="lotacao-history-title" onClick={event => event.stopPropagation()}><header className="lotacao-preview-heading"><div><h2 id="lotacao-history-title">Histórico · {fleets.find(fleet => fleet.id === historyFleet)?.codigo ?? historyFleet}</h2><p>Datas finais são inclusivas. O início efetivo é separado da data observada.</p></div><button type="button" className="button" onClick={() => setHistoryFleet('')}>Fechar</button></header>{historyLoading && <p role="status">Carregando histórico…</p>}{historyError && <p className="maintenance-error" role="alert">{historyError}</p>}{!historyLoading && !historyError && <div className="maintenance-table-wrap"><table className="lotacao-table"><thead><tr><th>Obra</th><th>Início efetivo</th><th>Fim</th><th>Observada</th><th>Última observação</th><th>Origem</th><th>Justificativa</th></tr></thead><tbody>{history.map(item => <tr key={item.id}><td>{workLabel(item.obra_id)}</td><td>{item.data_inicio}<small>{item.data_efetiva_conhecida ? 'Data efetiva informada' : 'Início observado'}</small></td><td>{item.data_fim ?? 'Aberta'}</td><td>{item.data_observada}</td><td>{item.ultima_observacao}</td><td>{item.origem ?? '—'}<small>{item.importacao_id ? `Importação ${item.importacao_id}` : 'Registro manual'}</small></td><td>{item.justificativa || '—'}</td></tr>)}</tbody></table>{!history.length && <p>Sem histórico conhecido para esta frota.</p>}</div>}</section></div>}
    <div className="lotacao-page"><PageHeader title="Lotação dos equipamentos" subtitle="Consulte a localização conhecida em cada data e revise mapas de equipamentos sem presumir associações ambíguas." />
    {error && <p className="maintenance-error" role="alert">{error}</p>}
    {message && <p className="success-banner" role="status">{message}</p>}

    <details className="maintenance-panel lotacao-query-section"><summary>Consulta de lotações por data</summary><div className="maintenance-filters">
      <label>Data da consulta<input type="date" value={reference} onChange={event => setReference(event.target.value)} /></label>
      <label>Pesquisar frota<input value={search} onChange={event => setSearch(event.target.value)} placeholder="Código ou descrição" /></label>
      <label>Obra<select value={workFilter} onChange={event => setWorkFilter(event.target.value)}><option value="">Todas</option>{works.map(work => <option value={work.id} key={work.id}>{work.codigo} · {work.nome}</option>)}</select></label>
      <label className="lotacao-check"><input type="checkbox" checked={unknown} onChange={event => setUnknown(event.target.checked)} />Somente sem lotação conhecida</label>
    </div>
      {loading ? <p>Consultando…</p> : <div className="maintenance-table-wrap"><table className="lotacao-table"><thead><tr><th>Frota</th><th>Obra</th><th>Início</th><th>Observada em</th><th>Origem</th><th>Ações</th></tr></thead><tbody>
        {pagedCurrent.map(row => <tr key={row.frota_id}><td>{row.codigo}<small>{row.descricao}</small></td><td>{row.obra_codigo ? `${row.obra_codigo} · ${row.obra_nome}` : 'Sem lotação conhecida'}</td><td>{formatDate(row.data_inicio) ?? '—'}<small>{row.data_inicio ? (row.data_efetiva_conhecida ? 'Data efetiva informada' : 'Início observado') : ''}</small></td><td>{formatDate(row.data_observada) ?? '—'}</td><td>{row.origem ?? '—'}</td><td><button type="button" className="button" disabled={busy} onClick={() => void historyFor(row.frota_id)}>Histórico</button></td></tr>)}
      </tbody></table>{!current.length && <p>Nenhuma frota corresponde aos filtros.</p>}{current.length > fleetPageSize && <nav className="lotacao-pagination" aria-label="Paginação de frotas"><button type="button" className="button" disabled={fleetPage <= 1} onClick={() => setFleetPage(page => page - 1)}>Anterior</button><span>Página {fleetPage} de {fleetPageCount}</span><button type="button" className="button" disabled={fleetPage >= fleetPageCount} onClick={() => setFleetPage(page => page + 1)}>Próxima</button></nav>}</div>}
    </details>

    {historyFleet && <section className="maintenance-panel"><h2>Histórico · {fleets.find(fleet => fleet.id === historyFleet)?.codigo}</h2><p>Datas finais são inclusivas. Períodos sem registro representam lotação desconhecida.</p><div className="maintenance-table-wrap"><table className="lotacao-table"><thead><tr><th>Obra</th><th>Início</th><th>Fim</th><th>Observada em</th><th>Última observação</th><th>Origem / evidência</th></tr></thead><tbody>
      {history.map(item => <tr key={item.id}><td>{workLabel(item.obra_id)}</td><td>{item.data_inicio}</td><td>{item.data_fim ?? 'Aberta'}</td><td>{item.data_observada}</td><td>{item.ultima_observacao}</td><td>{item.origem}<small>{item.data_efetiva_conhecida ? 'Data efetiva informada' : 'Início observado'}</small></td></tr>)}
    </tbody></table>{!history.length && <p>Sem histórico conhecido.</p>}</div></section>}

    {canPrepare && <section className="maintenance-panel lotacao-import-section">
      <h2>Importar mapa de equipamentos</h2>
      <p>Na DEMO, o fluxo usa uma amostra sintética local. Planilhas externas não são aceitas nem armazenadas.</p>
      <div className="maintenance-filters">
        <label>Data de referência do mapa<input type="date" required value={mapDate} onChange={event => setMapDate(event.target.value)} /></label>
        <button type="button" className="button button--primary" disabled={busy} onClick={analyzeDemoMap}>{busy ? 'Processando…' : 'Analisar amostra fictícia'}</button>
      </div>
      {busy && <p role="status">Processando solicitação…</p>}{error && <p className="maintenance-error" role="alert">{error}</p>}
    </section>}

    {preview && <section className="maintenance-panel lotacao-preview-section">
      <header className="lotacao-preview-heading"><div><h2>Prévia · {preview.arquivo_nome}</h2><p>{preview.data_referencia} · {preview.status === 'CONFIRMADA' ? 'Confirmada' : preview.status === 'CANCELADA' ? 'Cancelada' : 'Em revisão'}</p></div><div className="lotacao-heading-actions">
        {canPrepare && preview.status === 'EM_REVISAO' && <button className="button" disabled={busy} onClick={() => void refreshPreview()}>Atualizar prévia</button>}
        {isAdmin && preview.status === 'EM_REVISAO' && <button type="button" className="button button--primary" disabled={busy || preview.itens.some(row => !['NOVA', 'TRANSFERENCIA', 'SEM_ALTERACAO', 'IGNORADA'].includes(row.acao))} onClick={() => {
          if (!window.confirm(`Confirmar as alterações do mapa de ${preview.data_referencia}? Códigos ou obras pendentes bloqueiam a confirmação; frotas ausentes mantêm suas vigências.`)) return
          void run(async () => { setPreview((await api.post<Preview>(`/lotacoes/importacoes/${preview.id}/confirmar`)).data); await loadCurrent(); await loadImports(); setMessage('Mapa confirmado e histórico atualizado.') })
        }}>Confirmar mapa</button>}
      </div></header>
      <div className="lotacao-summary">{Object.entries(preview.resumo).map(([key, value]) => <span key={key}>{labels[key] ?? key}: <strong>{value}</strong></span>)}</div>
      <div className="lotacao-review-tools">
        {isAdmin && preview.status === 'EM_REVISAO' && <button type="button" className="button button--secondary" disabled={busy} onClick={() => { const item = imports.find(entry => entry.id === preview.id); if (item) setCancelTarget(item) }}>Cancelar prévia</button>}
        {canPrepare && preview.status === 'EM_REVISAO' && <div className="lotacao-bulk-tools">
          <label>Nome original pendente<select value={groupName} onChange={event => setGroupName(event.target.value)}><option value="">Selecione</option>{pendingNames.map(name => <option key={name}>{name}</option>)}</select></label>
          <label>Obra<select value={groupWork} onChange={event => setGroupWork(event.target.value)}><option value="">Selecione</option>{works.filter(work => work.status === 'ATIVA').map(work => <option key={work.id} value={work.id}>{work.codigo} · {work.nome}</option>)}</select></label>
          <button type="button" className="button" disabled={busy || !groupName || !groupWork} onClick={() => void review(preview.itens.filter(row => !row.obra_id && !row.ignorada && row.obra_original === groupName).map(row => ({ chave: row.chave, obra_id: groupWork })))}>Atribuir aos pendentes</button>
          {isAdmin && <button type="button" className="button" disabled={busy || !groupName || !groupWork} onClick={() => { if (window.confirm(`Memorizar "${groupName}" como ${workLabel(groupWork)} para futuras importações?`)) void run(async () => { await api.post('/lotacoes/aliases-obras', { nome_original: groupName, obra_id: groupWork }); setWorkAliases((await api.get<WorkAlias[]>('/lotacoes/aliases-obras')).data); setMessage('Alias cadastrado. Atualize a prévia para reavaliar os itens.') }) }}>Memorizar associação</button>}
        </div>}
        <div className="lotacao-map-filters">
          <label>Situação<select value={statusFilter} onChange={event => setStatusFilter(event.target.value)}><option value="TODOS">Todas</option><option value="PENDENTES">Pendentes</option><option value="CONFLITOS">Conflitos</option><option value="FROTAS">Frotas não identificadas</option><option value="OBRAS">Obras não identificadas</option></select></label>
          <label>Aba de origem<select value={sheetFilter} onChange={event => setSheetFilter(event.target.value)}><option value="">Todas</option>{sheets.map(sheet => <option key={sheet}>{sheet}</option>)}</select></label>
          <label>Grupo/contexto<select value={groupFilter} onChange={event => setGroupFilter(event.target.value)}><option value="">Todos</option>{groups.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
        </div>
        {canPrepare && preview.status === 'EM_REVISAO' && <div className="lotacao-bulk-tools">
          <label><input type="checkbox" checked={eligibleRows.length > 0 && eligibleRows.every(row => selection.includes(row.chave))} onChange={event => setSelection(event.target.checked ? [...new Set([...selection, ...eligibleRows.map(row => row.chave)])] : selection.filter(key => !eligibleRows.some(row => row.chave === key)))} />Selecionar elegíveis exibidos ({eligibleRows.length})</label>
          <span>{selection.length} selecionado(s)</span>
          <label>Frota<select value={bulkFleet} onChange={event => setBulkFleet(event.target.value)}><option value="">Sem alteração</option>{fleets.filter(fleet => fleet.status === 'ATIVO').map(fleet => <option key={fleet.id} value={fleet.id}>{fleet.codigo} · {fleet.descricao}</option>)}</select></label>
          <label>Obra<select value={bulkWork} onChange={event => setBulkWork(event.target.value)}><option value="">Sem alteração</option>{works.filter(work => work.status === 'ATIVA').map(work => <option key={work.id} value={work.id}>{work.codigo} · {work.nome}</option>)}</select></label>
          <button type="button" className="button button--primary" disabled={busy || !selection.length || (!bulkFleet && !bulkWork)} onClick={() => void applyBulk()}>Aplicar aos selecionados</button>
        </div>}
      </div>
      <div className="maintenance-table-wrap lotacao-preview-wrap"><table className="lotacao-table lotacao-preview"><thead><tr><th>Seleção</th><th>Origem</th><th>Código original</th><th>Frota identificada</th><th>Obra/contexto original</th><th>Obra selecionada</th><th>Situação / motivo</th><th>Ações</th></tr></thead><tbody>
        {visibleRows.map(row => <MapRow key={`${preview.id}:${row.chave}`} row={row} fleets={fleets} works={works} busy={busy || !canPrepare || preview.status !== 'EM_REVISAO'} readOnly={preview.status !== 'EM_REVISAO'} selectable={eligibleRows.some(item => item.chave === row.chave)} selected={selection.includes(row.chave)} onSelect={checked => setSelection(currentSelection => checked ? [...new Set([...currentSelection, row.chave])] : currentSelection.filter(key => key !== row.chave))} onSave={change => void review([change])} />)}
      </tbody></table>{!visibleRows.length && <p>Nenhum item corresponde aos filtros.</p>}</div>
      {preview.ausentes.length > 0 && <details><summary>Ausentes neste mapa ({preview.ausentes.length}) — vigências preservadas</summary><ul>{preview.ausentes.map(item => <li key={item.frota_id}>{item.codigo} · {workLabel(item.obra_id)}</li>)}</ul></details>}
    </section>}

    {isAdmin && <details className="maintenance-panel lotacao-history-section" onToggle={event => { if (event.currentTarget.open) void api.get<WorkAlias[]>('/lotacoes/aliases-obras').then(result => setWorkAliases(result.data)).catch(() => setError('Não foi possível carregar os aliases.')) }}><summary>Aliases de obras</summary>
      <form className="maintenance-filters" onSubmit={event => { event.preventDefault(); void run(async () => { const data = { nome_original: aliasName, obra_id: aliasWork, ativo: true }; if (aliasId) await api.patch(`/lotacoes/aliases-obras/${aliasId}`, data); else await api.post('/lotacoes/aliases-obras', data); setWorkAliases((await api.get<WorkAlias[]>('/lotacoes/aliases-obras')).data); setAliasName(''); setAliasWork(''); setAliasId('') }) }}>
        <label>Nome original<input required value={aliasName} onChange={event => setAliasName(event.target.value)} /></label><label>Obra<select required value={aliasWork} onChange={event => setAliasWork(event.target.value)}><option value="">Selecione</option>{works.filter(work => work.status === 'ATIVA').map(work => <option key={work.id} value={work.id}>{work.codigo} · {work.nome}</option>)}</select></label><button disabled={busy} className="button">{aliasId ? 'Salvar edição' : 'Cadastrar alias'}</button>
      </form><div className="maintenance-table-wrap"><table className="lotacao-table"><thead><tr><th>Nome original</th><th>Obra</th><th>Situação</th><th>Ações</th></tr></thead><tbody>{workAliases.map(alias => <tr key={alias.id}><td>{alias.nome_original}</td><td>{alias.obra_codigo} · {alias.obra_nome}</td><td>{alias.ativo ? 'Ativo' : 'Inativo'}</td><td><button type="button" className="button" disabled={busy} onClick={() => { setAliasName(alias.nome_original); setAliasWork(alias.obra_id); setAliasId(alias.id) }}>Editar</button>{alias.ativo && <button type="button" className="button" disabled={busy} onClick={() => { if (window.confirm(`Desativar o alias ${alias.nome_original}?`)) void run(async () => { await api.patch(`/lotacoes/aliases-obras/${alias.id}`, { nome_original: alias.nome_original, obra_id: alias.obra_id, ativo: false }); setWorkAliases((await api.get<WorkAlias[]>('/lotacoes/aliases-obras')).data) }) }}>Desativar</button>}</td></tr>)}</tbody></table></div>
    </details>}

    {isAdmin && <details className="maintenance-panel lotacao-manual-section"><summary>Transferência manual · ADMIN</summary><form onSubmit={event => {
      event.preventDefault(); if (!window.confirm(`Registrar transferência para ${workLabel(manualWork)} a partir de ${effective}?${retro ? ' Esta operação é uma correção retroativa explícita.' : ''}`)) return
      void run(async () => { await api.post('/lotacoes/transferencias', { frota_id: manualFleet, obra_id: manualWork, data_efetiva: effective, data_observada: observed, justificativa: justification, retroativo_confirmado: retro }); await loadCurrent(); setMessage('Transferência registrada com auditoria.'); if (historyFleet === manualFleet) setHistory((await api.get<History[]>(`/lotacoes/frotas/${manualFleet}/historico`)).data) })
    }}><h2>Transferência manual · ADMIN</h2><p>Correções retroativas só podem dividir a última vigência aberta; períodos anteriores não são sobrescritos.</p><div className="maintenance-filters">
      <label>Frota<select required value={manualFleet} onChange={event => setManualFleet(event.target.value)}><option value="">Selecione</option>{fleets.filter(fleet => fleet.status === 'ATIVO').map(fleet => <option key={fleet.id} value={fleet.id}>{fleet.codigo} · {fleet.descricao}</option>)}</select></label>
      <label>Obra<select required value={manualWork} onChange={event => setManualWork(event.target.value)}><option value="">Selecione</option>{works.filter(work => work.status === 'ATIVA').map(work => <option key={work.id} value={work.id}>{work.codigo} · {work.nome}</option>)}</select></label>
      <label>Data efetiva<input required type="date" value={effective} onChange={event => setEffective(event.target.value)} /></label><label>Observada em<input required type="date" value={observed} onChange={event => setObserved(event.target.value)} /></label>
      <label>Justificativa<input required minLength={5} value={justification} onChange={event => setJustification(event.target.value)} /></label><label className="lotacao-check"><input type="checkbox" checked={retro} onChange={event => setRetro(event.target.checked)} />Confirmo tratamento retroativo</label>
      <button className="button button--primary" disabled={busy || !manualFleet || !manualWork}>Registrar transferência</button>
    </div></form></details>}

    <details className="maintenance-panel lotacao-history-section"><summary>Histórico das importações</summary><div className="maintenance-table-wrap"><table className="lotacao-table"><thead><tr><th>Arquivo</th><th>Referência</th><th>Situação</th><th>Ações</th></tr></thead><tbody>
      {imports.map(item => <tr key={item.id}><td>{item.arquivo_nome}</td><td>{item.data_referencia}</td><td>{item.status === 'CONFIRMADA' ? 'Confirmada' : item.status === 'CANCELADA' ? 'Cancelada' : 'Em revisão'}</td><td><button className="button" disabled={busy} onClick={() => void run(async () => { setPreview((await api.get<Preview>(`/lotacoes/importacoes/${item.id}`)).data); setSelection([]) })}>Abrir prévia</button>{isAdmin && item.status === 'EM_REVISAO' && <button type="button" className="button button--secondary" disabled={busy} onClick={() => setCancelTarget(item)}>Cancelar</button>}</td></tr>)}
    </tbody></table>{!imports.length && <p>Nenhum mapa analisado.</p>}</div></details></div>
  </>
}

function MapRow({ row, fleets, works, busy, readOnly, selectable, selected, onSelect, onSave }: { row: Row; fleets: Fleet[]; works: Project[]; busy: boolean; readOnly: boolean; selectable: boolean; selected: boolean; onSelect: (checked: boolean) => void; onSave: (change: ReviewChange) => void }) {
  const [fleet, setFleet] = useState(row.frota_id ?? '')
  const [work, setWork] = useState(row.obra_id ?? '')
  const [date, setDate] = useState(row.data_efetiva ?? '')
  useEffect(() => { setFleet(row.frota_id ?? ''); setWork(row.obra_id ?? ''); setDate(row.data_efetiva ?? '') }, [row.frota_id, row.obra_id, row.data_efetiva])
  return <tr className={row.conflito_duplicidade ? 'lotacao-conflict-row' : undefined}>
    <td><input type="checkbox" aria-label={`Selecionar ${row.frota_original}`} disabled={busy || !selectable} checked={selected} onChange={event => onSelect(event.target.checked)} /></td>
    <td>{row.aba}<small>Linha {row.linha}, coluna {row.coluna}</small><small>{row.grupo_tipo}: {row.contexto_original}</small></td>
    <td><strong>{row.frota_original}</strong><small>{row.ocorrencias && row.ocorrencias.length > 1 ? `${row.ocorrencias.length} ocorrências consolidadas` : `${row.linha}:${row.coluna}`}</small>{row.ocorrencias && row.ocorrencias.length > 1 && <details><summary>Ver origens</summary><ul>{row.ocorrencias.map(item => <li key={item.chave}>{item.aba} · {item.linha}:{item.coluna} · {item.contexto_original}</li>)}</ul></details>}</td>
    <td>{readOnly ? <><strong>{fleets.find(item => item.id === row.frota_id)?.codigo || row.frota_original || 'Não identificada'}</strong><small>{row.frota_correspondencia === 'EXATA' ? 'Código exato' : row.frota_correspondencia === 'ALIAS' ? 'Alias cadastrado' : row.frota_correspondencia === 'MANUAL' ? 'Vínculo manual' : 'Requer identificação'}</small></> : <><select aria-label={`Frota ${row.chave}`} disabled={busy} value={fleet} onChange={event => setFleet(event.target.value)}><option value="">Não identificada</option>{fleets.filter(item => item.status === 'ATIVO').map(item => <option key={item.id} value={item.id}>{item.codigo} · {item.descricao}</option>)}</select><small>{row.frota_correspondencia === 'EXATA' ? 'Código exato' : row.frota_correspondencia === 'ALIAS' ? 'Alias cadastrado' : row.frota_correspondencia === 'MANUAL' ? 'Vínculo manual' : 'Requer identificação'}</small></>}</td>
    <td>{row.obra_original || row.contexto_original || 'Sem obra explícita'}<small>{row.obra_correspondencia === 'EXATA' ? 'Correspondência exata' : row.obra_correspondencia === 'ALIAS' ? 'Alias autorizado' : row.obra_correspondencia === 'MANUAL' ? 'Atribuição manual' : 'Requer identificação'}</small></td>
    <td>{readOnly ? <><strong>{works.find(item => item.id === row.obra_id)?.codigo || row.obra_original || row.contexto_original || 'Sem obra explícita'}</strong><small>Data da vigência: {row.data_efetiva || 'não informada'}</small></> : <><select aria-label={`Obra ${row.chave}`} disabled={busy} value={work} onChange={event => setWork(event.target.value)}><option value="">Não identificada</option>{works.filter(item => item.status === 'ATIVA').map(item => <option key={item.id} value={item.id}>{item.codigo} · {item.nome}</option>)}</select><input aria-label={`Data efetiva ${row.chave}`} type="date" disabled={busy} value={date} onChange={event => setDate(event.target.value)} /><small>Vazio usa a data do mapa como início observado.</small></>}</td>
    <td><strong>{row.acao}</strong>{row.motivo && <small>{row.motivo}</small>}{row.atual && <small>Atual: {row.atual.data_inicio} · {row.atual.data_fim ?? 'aberta'}</small>}</td>
    <td>{readOnly ? <span>Somente leitura</span> : <div className="lotacao-row-actions"><button type="button" className="button" disabled={busy} onClick={() => onSave({ chave: row.chave, ...(fleet ? { frota_id: fleet } : {}), ...(work ? { obra_id: work } : {}), data_efetiva: date || null })}>Salvar</button>{row.conflito_duplicidade && <button type="button" className="button" disabled={busy} onClick={() => onSave({ chave: row.chave, selecionar_ocorrencia: true })}>Usar esta ocorrência</button>}<button type="button" className="button" disabled={busy} onClick={() => onSave({ chave: row.chave, ignorada: !row.ignorada })}>{row.ignorada ? 'Reincluir linha' : 'Ignorar linha'}</button></div>}</td>
  </tr>
}
