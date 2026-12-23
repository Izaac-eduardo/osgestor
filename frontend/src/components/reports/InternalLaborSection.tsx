import React from 'react'
void React
import type { MaintenanceDetail } from '../../types/maintenance'
import { formatCurrency } from '../../utils/formatters'

type Execution = { inicio?: string | null; fim?: string | null; funcionario?: string | null; duracao_minutos?: number | null; status_horario?: string }
type Row = MaintenanceDetail & { problema?: string | null; data_fechamento?: string | null; execucoes?: Execution[] }
const Missing = () => <span className="labor-missing">Não disponível</span>
const dateTime = (value?: string | null) => {
  if (!value) return <Missing />
  const match = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(value)
  return match ? `${match[3]}/${match[2]}/${match[1]} ${match[4]}:${match[5]}` : <Missing />
}
const date = (value?: string | null) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value ?? '')
  return match ? `${match[3]}/${match[2]}/${match[1]}` : value || <Missing />
}
const duration = (minutes?: number | null) => minutes == null ? <Missing /> : `${Math.floor(minutes/60)}h ${String(minutes%60).padStart(2,'0')}min`

export function InternalLaborSection({ details }: { details: MaintenanceDetail[] }) {
  const groups = new Map<string, Row[]>()
  for (const item of details as Row[]) {
    const key = `${item.frota_id ?? item.frota ?? 'SEM_FROTA'}:${item.referencia}`
    groups.set(key, [...(groups.get(key) ?? []), item])
  }
  if (!groups.size) return <section className="maintenance-panel internal-labor"><h2>Detalhamento da mão de obra interna</h2><p>Nenhum serviço interno encontrado para os filtros aplicados.</p></section>
  return <section className="maintenance-panel internal-labor" aria-label="Detalhamento da mão de obra interna"><header><div><h2>Serviços internos por ordem de serviço</h2><p>Valores informativos. A mão de obra não integra o custo efetivo de manutenção.</p></div></header>
    {[...groups.entries()].map(([key, services]) => {
      const first=services[0] as Row
      const executions=services.flatMap(service=>service.execucoes ?? [])
      const valid=executions.filter(e=>e.duracao_minutos != null && e.status_horario==='VALIDO')
      const workMinutes=valid.reduce((sum,e)=>sum+(e.duracao_minutos ?? 0),0)
      return <article className="internal-labor__order" key={key}><header><div><h3>O.S. {first.referencia || <Missing />} <span>· {first.frota || 'Frota não disponível'}</span></h3><p>Obra: {first.obra_codigo ? `${first.obra_codigo} · ${first.obra_nome ?? ''}` : first.obra_nome || <Missing />}</p></div><strong>{formatCurrency(services.reduce((sum,s)=>sum+Number(s.valor||0),0))}<small>Valor informativo da O.S.</small></strong></header>
        <dl className="internal-labor__facts"><div><dt>Abertura</dt><dd>{date(first.data)}</dd></div><div><dt>Fechamento</dt><dd>{date(first.data_fechamento)}</dd></div><div><dt>Problema / observações</dt><dd>{first.problema || <Missing />}</dd></div></dl>
        <div className="internal-labor__services">{services.map((service,index)=>{const runs=(service as Row).execucoes ?? [];return <section className="internal-labor__service" key={service.registro_origem_id ?? index}><div className="internal-labor__service-head"><div><h4>{service.descricao || 'Serviço não disponível'}</h4><span>Serviço {index+1}</span></div><strong>{formatCurrency(Number(service.valor||0))}</strong></div>{runs.length===0?<p className="labor-missing">Execução não registrada</p>:<ul>{runs.map((run,i)=><li key={`${run.inicio}-${i}`}><span>{run.funcionario || 'Executor não disponível'}</span><span>Início: {dateTime(run.inicio)}</span><span>Término: {dateTime(run.fim)}</span><span>Duração: {duration(run.duracao_minutos)}</span>{run.status_horario && run.status_horario!=='VALIDO'&&<small className="labor-missing">Horário {run.status_horario==='INCOMPLETO'?'incompleto':'inconsistente'}</small>}</li>)}</ul>}</section>})}</div>
        <footer className="internal-labor__totals"><span>Horas de trabalho registradas <strong>{duration(workMinutes)}</strong></span></footer>
      </article>
    })}
  </section>
}
