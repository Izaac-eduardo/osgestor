import React, { useEffect, useState } from 'react'
import { getProjects } from '../../services/projects'
import { getFleets } from '../../services/fleets'
import { responseArray } from '../../services/response-shapes'
import type { MaintenanceFilters } from '../../types/maintenance'
import type { Project } from '../../types/projects'
import type { Fleet } from '../../types/fleets'

void React

type Scope = Pick<MaintenanceFilters, 'obra_id' | 'sem_obra' | 'frota_id' | 'frota_codigo' | 'despesas_compartilhadas'>
export function MaintenanceScopeFilters({ filters, onChange, resetKey = 0 }: { filters: Scope; onChange: (filters: Scope) => void; resetKey?: number }) {
  const [works, setWorks] = useState<Project[]>([])
  const [fleets, setFleets] = useState<Fleet[]>([])
  const [search, setSearch] = useState('')
  const [error, setError] = useState(false)
  useEffect(() => {
    let active = true
    Promise.all([getProjects(), getFleets()]).then(([projects, vehicles]) => {
      if (!active) return
      setWorks(responseArray<Project>(projects, 'obras'))
      setFleets(responseArray<Fleet>(vehicles, 'frotas'))
    }).catch(() => { if (active) setError(true) })
    return () => { active = false }
  }, [])
  useEffect(() => { const selected = works.find(work => work.id === filters.obra_id); setSearch(filters.sem_obra ? 'Sem obra vinculada' : selected ? `${selected.codigo} — ${selected.nome}` : '') }, [works, filters.obra_id, filters.sem_obra])
  useEffect(() => { if (resetKey) setSearch('') }, [resetKey])
  const chooseWork = (value: string) => {
    if (value === 'Todas as obras' || value === '') { setSearch(''); onChange({ ...filters, obra_id: undefined, sem_obra: undefined }); return }
    if (value === 'Sem obra vinculada') { setSearch(value); onChange({ ...filters, obra_id: undefined, sem_obra: true }); return }
    const selected = works.find(work => `${work.codigo} — ${work.nome}` === value)
    setSearch(value)
    if (selected) onChange({ ...filters, obra_id: selected.id, sem_obra: undefined })
  }
  const clearWork = () => chooseWork('')
  return <>
    <label className="maintenance-work-filter">Obra<input type="search" aria-label="Pesquisar obra" list="maintenance-work-options" placeholder="Pesquisar código ou nome" value={search} onChange={event => chooseWork(event.target.value)} /><datalist id="maintenance-work-options"><option value="Todas as obras" /><option value="Sem obra vinculada" />{works.map(work => <option key={work.id} value={`${work.codigo} — ${work.nome}`} />)}</datalist><button type="button" aria-label="Limpar obra" className="button-link" onClick={clearWork}>Limpar</button>
    </label>
    <label className="maintenance-fleet-filter">Frota<select value={filters.despesas_compartilhadas ? 'SHARED' : filters.frota_id || ''} onChange={event => onChange({ ...filters, frota_codigo: undefined, frota_id: event.target.value && event.target.value !== 'SHARED' ? event.target.value : undefined, despesas_compartilhadas: event.target.value === 'SHARED' || undefined })}>
      <option value="">Todas as frotas</option><option value="SHARED">Despesas compartilhadas</option>
      {fleets.map(fleet => <option key={fleet.id} value={fleet.id}>{fleet.codigo}{fleet.placa ? ` — ${fleet.placa}` : ''}</option>)}
    </select></label>
    {error && <p role="alert">Não foi possível carregar as opções de obra e frota. Atualize a página para tentar novamente.</p>}
  </>
}
