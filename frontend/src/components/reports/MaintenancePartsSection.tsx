import React, { useEffect, useRef, useState } from 'react'
import { Download } from 'lucide-react'
import { downloadMaintenance, getPartsRanking } from '../../services/maintenance'
import type { MaintenanceFilters, PartsRanking, PartsRankingOptions } from '../../types/maintenance'
import { formatCurrency } from '../../utils/formatters'

void React

type Props = { filters: MaintenanceFilters; initialRanking: PartsRanking }
const emptyMessages: Record<PartsRanking['estado'], string> = {
  PRONTO: '',
  SEM_PECAS: 'Nenhuma peça ou material elegível encontrado para os filtros aplicados.',
  NATUREZA_INCOMPATIVEL: 'A natureza selecionada não representa peças ou materiais. Selecione peças externas, materiais do almoxarifado ou todas as naturezas.',
  SELECIONE_UNIDADE: 'Selecione uma unidade para comparar o consumo. Litros, quilogramas e unidades não são comparados entre si.',
  SEM_CONSUMO_CONFIAVEL: 'Não há unidades e quantidades confirmadas para comparar consumo. Consulte custos e ocorrências em Maior custo.',
  SEM_RESULTADOS: 'Nenhum produto encontrado para a pesquisa e unidade selecionadas.',
}
const number = (value: string | number) => Number(value).toLocaleString('pt-BR', { maximumFractionDigits: 6 })

export function MaintenancePartsSection({ filters, initialRanking }: Props) {
  const [ranking, setRanking] = useState(initialRanking)
  const [search, setSearch] = useState(initialRanking.filtros.busca)
  const [loading, setLoading] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [error, setError] = useState('')
  const controller = useRef<AbortController | null>(null)
  const requested = useRef<PartsRankingOptions>(initialRanking.filtros)
  useEffect(() => {
    controller.current?.abort()
    setRanking(initialRanking); setSearch(initialRanking.filtros.busca); setLoading(false); setError('')
    requested.current = initialRanking.filtros
    return () => controller.current?.abort()
  }, [initialRanking])
  const load = async (options: PartsRankingOptions) => {
    requested.current = options
    controller.current?.abort()
    const current = new AbortController(); controller.current = current
    setLoading(true); setError('')
    try {
      const result = await getPartsRanking(filters, options, current.signal)
      if (!current.signal.aborted) setRanking(result)
    } catch {
      if (!current.signal.aborted) setError('Não foi possível atualizar a análise de peças. Tente novamente.')
    } finally {
      if (!current.signal.aborted) setLoading(false)
    }
  }
  const change = (options: PartsRankingOptions) => void load({ ...ranking.filtros, ...options, pagina: options.pagina ?? 1 })
  const mode = (value: 'custo' | 'consumo') => {
    const unit = value === 'consumo' && ranking.filtros.unidade === 'SEM_UNIDADE' ? undefined : ranking.filtros.unidade
    change({ modo: value, unidade: unit })
  }
  const download = async (format: 'pdf' | 'xlsx') => {
    setExporting(true); setError('')
    try { await downloadMaintenance(format, filters, ranking.filtros) }
    catch { setError('Não foi possível exportar a análise de peças. Tente novamente.') }
    finally { setExporting(false) }
  }
  const busy = loading || exporting
  const maximum = Math.max(0, ...ranking.itens.map(item => Math.abs(Number(ranking.filtros.modo === 'custo' ? item.custo_total : item.quantidade_consumida))))
  const first = (ranking.filtros.pagina - 1) * ranking.filtros.limite + 1
  return <section className="maintenance-panel maintenance-parts" aria-label="Análise de peças">
    <header><div><h2>Análise de peças e materiais</h2><p>Consumo e custo dos lançamentos elegíveis para os filtros aplicados ao relatório.</p></div>
      <div className="maintenance-parts__exports"><button type="button" className="button button--secondary" disabled={busy || Boolean(error)} onClick={() => void download('pdf')}><Download size={16} />PDF com análise</button><button type="button" className="button button--secondary" disabled={busy || Boolean(error)} onClick={() => void download('xlsx')}><Download size={16} />Excel com análise</button></div></header>
    <div className="maintenance-parts__mode" role="group" aria-label="Modalidade do ranking">
      <button type="button" className={ranking.filtros.modo === 'custo' ? 'button button--primary' : 'button button--secondary'} aria-pressed={ranking.filtros.modo === 'custo'} disabled={busy} onClick={() => mode('custo')}>Maior custo</button>
      <button type="button" className={ranking.filtros.modo === 'consumo' ? 'button button--primary' : 'button button--secondary'} aria-pressed={ranking.filtros.modo === 'consumo'} disabled={busy} onClick={() => mode('consumo')}>Maior consumo</button>
    </div>
    <form className="maintenance-parts__filters" onSubmit={event => { event.preventDefault(); change({ busca: search }) }}>
      <label>Pesquisar produto<input type="search" placeholder="Código ou descrição" value={search} onChange={event => setSearch(event.target.value)} /></label>
      <label>Unidade de medida<select value={ranking.filtros.unidade ?? ''} disabled={busy} onChange={event => change({ unidade: event.target.value || undefined })}>
        <option value="">{ranking.filtros.modo === 'consumo' ? 'Selecione uma unidade' : 'Todas as unidades'}</option>
        {ranking.unidades_disponiveis.map(unit => <option key={unit} value={unit}>{unit}</option>)}
        {ranking.filtros.modo === 'custo' && ranking.ocorrencias_sem_unidade > 0 && <option value="SEM_UNIDADE">Sem unidade confirmada</option>}
      </select></label>
      <label>Ordenação<select value={ranking.filtros.ordem} disabled={busy} onChange={event => change({ ordem: event.target.value as 'asc' | 'desc' })}><option value="desc">Decrescente</option><option value="asc">Crescente</option></select></label>
      <label>Resultados por página<select value={ranking.filtros.limite} disabled={busy} onChange={event => change({ limite: Number(event.target.value) })}>{[10, 25, 50, 100].map(limit => <option key={limit} value={limit}>{limit}</option>)}</select></label>
      <button className="button button--primary" disabled={busy}>Pesquisar</button>
      <button type="button" className="button button--secondary" disabled={busy} onClick={() => { setSearch(''); change({ busca: '', unidade: undefined, ordem: 'desc', limite: 10 }) }}>Limpar análise</button>
    </form>
    <div className="maintenance-parts__metrics"><article><span>Custo total de peças elegíveis</span><strong>{formatCurrency(Number(ranking.custo_total_elegivel))}</strong></article><article><span>Produtos distintos elegíveis</span><strong>{ranking.produtos_distintos}</strong></article><article><span>Custo dos resultados filtrados</span><strong>{formatCurrency(Number(ranking.custo_filtrado))}</strong></article><article><span>Produtos distintos filtrados</span><strong>{ranking.produtos_distintos_filtrados}</strong></article></div>
    <p className="maintenance-parts__note">Ocorrências são lançamentos, não quantidades consumidas. A participação usa o custo total de peças elegíveis, antes da pesquisa e do filtro de unidade.</p>
    {ranking.avisos.map(warning => <p className="maintenance-parts__note" key={warning}>{warning}</p>)}
    {loading && <p role="status">Atualizando análise de peças...</p>}
    {error && <p role="alert">{error}<button type="button" className="button button--secondary" disabled={busy} onClick={() => void load(requested.current)}>Tentar novamente</button></p>}
    {!loading && !error && ranking.estado !== 'PRONTO' && <p className="maintenance-parts__empty" role="status">{emptyMessages[ranking.estado]}</p>}
    {!loading && !error && ranking.estado === 'PRONTO' && <>
      <div className="maintenance-parts__chart" role="img" aria-label={ranking.filtros.modo === 'custo' ? 'Gráfico horizontal de custo por produto' : 'Gráfico horizontal de consumo por produto na mesma unidade'}>
        {ranking.itens.map(item => {
          const value = ranking.filtros.modo === 'custo' ? item.custo_total : item.quantidade_consumida!
          const label = ranking.filtros.modo === 'custo' ? formatCurrency(Number(value)) : number(value) + ' ' + item.unidade
          return <div className="maintenance-parts__bar-row" key={item.chave}><span title={item.descricao ?? ''}>{item.codigo_produto ? item.codigo_produto + ' — ' : ''}{item.descricao || 'Descrição não informada'}<small>{item.origem === 'OS' ? 'O.S.' : 'Contabilidade'}</small></span><div className="maintenance-parts__track"><div style={{ width: (maximum ? Math.abs(Number(value)) / maximum * 100 : 0) + '%' }} /></div><strong>{label}</strong></div>
        })}
      </div>
      <div className="maintenance-parts__table-wrap"><table><thead><tr><th>Código</th><th>Produto / origem</th><th>Quantidade consumida</th><th>Unidade</th><th>Ocorrências</th><th>Custo efetivo</th><th>Participação</th></tr></thead><tbody>{ranking.itens.map(item => <tr key={item.chave}><td>{item.codigo_produto || '—'}</td><td title={item.descricoes.join('\n')}>{item.descricao || 'Descrição não informada'}<small>{item.origem === 'OS' ? 'O.S.' : 'Contabilidade'}{item.descricoes.length > 1 ? ' · ' + item.descricoes.length + ' descrições' : ''}</small></td><td>{item.quantidade_consumida === null ? 'Não confirmada' : number(item.quantidade_consumida)}</td><td title={item.unidades_informadas.length ? 'Unidade cadastrada na origem: ' + item.unidades_informadas.join(', ') : undefined}>{item.unidade || 'Não confirmada'}</td><td>{item.ocorrencias}</td><td>{formatCurrency(Number(item.custo_total))}</td><td>{item.participacao_percentual.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%</td></tr>)}</tbody></table></div>
      <footer className="maintenance-parts__pagination"><span>{first}–{Math.min(first + ranking.itens.length - 1, ranking.total)} de {ranking.total} grupos de produtos · Página {ranking.filtros.pagina} de {ranking.paginas}</span><div><button type="button" className="button button--secondary" disabled={busy || ranking.filtros.pagina <= 1} onClick={() => change({ pagina: ranking.filtros.pagina - 1 })}>Anterior</button><button type="button" className="button button--secondary" disabled={busy || ranking.filtros.pagina >= ranking.paginas} onClick={() => change({ pagina: ranking.filtros.pagina + 1 })}>Próxima</button></div></footer>
    </>}
    <p className="maintenance-parts__note">As exportações com análise incluem a página e a ordenação exibidas acima, além das seções tradicionais do relatório.</p>
  </section>
}
