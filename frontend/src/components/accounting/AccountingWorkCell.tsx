import { useEffect, useState } from 'react'
import type { Project } from '../../types/projects'
import { formatDate } from '../../utils/formatters'

export type AccountingWorkItem = { identificador_ocorrencia?: string; linha_original: number; obra_id?: string | null; origem_vinculo_obra?: string | null; data_referencia_obra?: string | null; data_referencia_obra_estimada?: boolean; evidencia_vinculo_obra?: { situacao: string; janela_inicio?: string; janela_fim?: string; evidencias?: Array<{origem:string;registro_id:string;obra_id:string;data:string}> }; importado_em?: string; obra_obrigatoria?: boolean; fornecedor_original?: string | null; nota_original?: string | null }
export function AccountingWorkCell({ item, projects, busy, closed, onSave }: { item: AccountingWorkItem; projects: Project[]; busy: boolean; closed: boolean; onSave: (lines: string[], work?: string, date?: string, lookup?: boolean) => Promise<void> }) {
  const [work,setWork]=useState(item.obra_id ?? '')
  const [date,setDate]=useState(item.data_referencia_obra ?? '')
  useEffect(()=>{setWork(item.obra_id ?? '');setDate(item.data_referencia_obra ?? '')},[item.obra_id,item.data_referencia_obra])
  const disabled=busy || closed || Boolean(item.importado_em) || item.obra_obrigatoria === false
  return <div className="accounting-work-cell">
    <span>{item.obra_id ? (() => { const project = projects.find(p=>p.id===item.obra_id); return project ? `${project.codigo} — ${project.nome}` : item.obra_id })() : (item.obra_obrigatoria===false?'Não aplicável':'Sem obra')}</span>
    <small>{item.origem_vinculo_obra || (item.evidencia_vinculo_obra?.situacao==='CONFLITO'?'Conflito entre evidências':'Sem histórico')} · {item.data_referencia_obra_estimada?'Data estimada pela competência':'Data informada'}</small>
    <details><summary>Obra e referência</summary>
      {item.evidencia_vinculo_obra?.janela_inicio && <small>Janela: {formatDate(item.evidencia_vinculo_obra.janela_inicio)} a {formatDate(item.evidencia_vinculo_obra.janela_fim)}</small>}
      {item.evidencia_vinculo_obra?.evidencias?.map(e=><small key={`${e.origem}:${e.registro_id}`}>{e.origem} · {formatDate(e.data)} · {projects.find(p=>p.id===e.obra_id)?.codigo ?? e.obra_id}</small>)}
      <label>Obra<select aria-label={`Obra da linha ${item.linha_original}`} disabled={disabled} value={work} onChange={e=>setWork(e.target.value)}><option value="">Selecione</option>{projects.map(p=><option key={p.id} value={p.id}>{p.codigo} · {p.nome}</option>)}</select></label>
      <label>Data efetiva / referência<input aria-label={`Referência da linha ${item.linha_original}`} type="date" disabled={disabled} value={date} onChange={e=>setDate(e.target.value)} /></label>
      <div><button className="button button--primary" type="button" disabled={disabled || !work} onClick={()=>void onSave([item.identificador_ocorrencia || `aba-0-linha-${item.linha_original}`],work,date && date!==item.data_referencia_obra ? date : undefined)}>Atribuir obra</button><button className="button button--secondary" type="button" disabled={disabled || !date} onClick={()=>void onSave([item.identificador_ocorrencia || `aba-0-linha-${item.linha_original}`],undefined,date!==item.data_referencia_obra ? date : undefined,true)}>Consultar histórico</button></div>
    </details>
  </div>
}
