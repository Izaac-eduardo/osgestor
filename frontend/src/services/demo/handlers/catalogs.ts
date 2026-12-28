import type { Employee, EmployeePayload, EmployeeStatus } from '../../../types/employees'
import type { Fleet, FleetPayload, FleetStatus } from '../../../types/fleets'
import type { FleetPrefix, FleetPrefixPayload, FleetPrefixStatus } from '../../../types/fleetPrefixes'
import type { Project, ProjectPayload } from '../../../types/projects'
import { badRequest, conflict, date, notFound, objectBody, text } from '../errors'
import type { DemoState } from '../model'

export interface DemoRequest { method: string; path: string; query: Record<string, unknown>; body: unknown }
export interface DemoResult { data: unknown; status?: number; headers?: Record<string, string> }

const value = (query: Record<string, unknown>, key: string): string | undefined => query[key] === undefined ? undefined : String(query[key])
const validStatus = <T extends string>(input: unknown, values: readonly T[], field: string): T => {
  if (!values.includes(input as T)) badRequest(`${field} inválido.`)
  return input as T
}
const idFrom = (path: string, prefix: string): string => path.slice(prefix.length).split('/')[0] || ''
const optionalPayloadText = (body: Record<string, unknown>, field: string) => text(body[field], field)

function projectFields(input: unknown): ProjectPayload {
  const body = objectBody(input)
  const codigo = text(body.codigo, 'codigo', true)!
  const nome = text(body.nome, 'nome', true)!
  if (codigo.length > 50 || nome.length > 255) badRequest('Código ou nome excede o limite permitido.')
  const data_inicio = date(body.data_inicio, 'data_inicio')
  const data_fim = date(body.data_fim, 'data_fim')
  if (data_inicio && data_fim && data_fim < data_inicio) badRequest('data_fim não pode ser anterior a data_inicio.')
  return { codigo, nome, descricao: optionalPayloadText(body, 'descricao'), status: validStatus(body.status ?? 'ATIVA', ['ATIVA', 'INATIVA'], 'status'), data_inicio, data_fim, observacoes: optionalPayloadText(body, 'observacoes') }
}

function employeeFields(input: unknown): EmployeePayload {
  const body = objectBody(input)
  const nome = text(body.nome, 'nome', true)!
  if (nome.length > 255) badRequest('nome deve ter no máximo 255 caracteres.')
  return { nome, matricula: text(body.matricula, 'matricula'), cargo: text(body.cargo, 'cargo'), status: validStatus(body.status ?? 'ATIVO', ['ATIVO', 'INATIVO'], 'status') }
}

function fleetFields(input: unknown): FleetPayload {
  const body = objectBody(input)
  const codigo = text(body.codigo, 'codigo', true)!
  if (codigo.length > 50) badRequest('codigo deve ter no máximo 50 caracteres.')
  if (body.ano !== undefined && body.ano !== null && (!Number.isInteger(body.ano) || Number(body.ano) < 1900 || Number(body.ano) > 2200)) badRequest('ano inválido.')
  return { codigo, descricao: text(body.descricao, 'descricao'), placa: text(body.placa, 'placa'), modelo: text(body.modelo, 'modelo'), ano: body.ano === null || body.ano === undefined ? null : Number(body.ano), status: validStatus(body.status ?? 'ATIVO', ['ATIVO', 'INATIVO'], 'status') }
}

function prefixFields(input: unknown): FleetPrefixPayload {
  const body = objectBody(input)
  return { codigo: text(body.codigo, 'codigo', true)!, descricao: text(body.descricao, 'descricao'), status: validStatus(body.status ?? 'ATIVO', ['ATIVO', 'INATIVO'], 'status') }
}

function handleProjects(request: DemoRequest, state: DemoState): DemoResult | null {
  if (!request.path.startsWith('/obras')) return null
  const suffix = request.path.slice('/obras'.length)
  if (request.method === 'GET' && suffix === '/proximo-codigo') {
    const numbers = state.projects.map(item => Number(/^OBR(\d+)$/i.exec(item.codigo)?.[1] || 0))
    return { data: { codigo: `OBR${String(Math.max(0, ...numbers) + 1).padStart(3, '0')}` } }
  }
  if (request.method === 'GET' && suffix === '') {
    const status = value(request.query, 'status'); if (status) validStatus(status, ['ATIVA', 'INATIVA'], 'status')
    const codigo = value(request.query, 'codigo')?.toLocaleLowerCase('pt-BR')
    const nome = value(request.query, 'nome')?.toLocaleLowerCase('pt-BR')
    return { data: state.projects.filter(item => (!status || item.status === status) && (!codigo || item.codigo.toLocaleLowerCase('pt-BR').includes(codigo)) && (!nome || item.nome.toLocaleLowerCase('pt-BR').includes(nome))) }
  }
  const id = idFrom(suffix, '/')
  if (request.method === 'GET') { const item = state.projects.find(project => project.id === id); return item ? { data: item } : notFound('Obra não encontrada.') }
  if (request.method === 'POST' && suffix === '') { const fields = projectFields(request.body); if (state.projects.some(item => item.codigo.toLocaleLowerCase() === fields.codigo.toLocaleLowerCase())) conflict('Já existe uma obra com este código.'); const item = { ...fields, id: `demo-obra-${Date.now()}`, created_at: new Date().toISOString(), updated_at: new Date().toISOString() } as Project; state.projects.push(item); return { data: item, status: 201 } }
  if (request.method === 'PUT') { const index = state.projects.findIndex(item => item.id === id); if (index < 0) return notFound('Obra não encontrada.'); const fields = projectFields(request.body); if (state.projects.some((item, current) => current !== index && item.codigo.toLocaleLowerCase() === fields.codigo.toLocaleLowerCase())) conflict('Já existe uma obra com este código.'); state.projects[index] = { ...state.projects[index]!, ...fields, updated_at: new Date().toISOString() }; return { data: state.projects[index] } }
  if (request.method === 'PATCH' && suffix.endsWith('/status')) { const itemId = suffix.split('/')[1]; const item = state.projects.find(project => project.id === itemId); if (!item) return notFound('Obra não encontrada.'); item.status = validStatus(objectBody(request.body).status, ['ATIVA', 'INATIVA'], 'status'); item.updated_at = new Date().toISOString(); return { data: item } }
  if (request.method === 'DELETE') { const index = state.projects.findIndex(item => item.id === id); if (index < 0) return notFound('Obra não encontrada.'); if (state.orders.some(order => order.obra_id === id)) conflict('Não é possível excluir esta obra porque ela está sendo utilizada.'); state.projects.splice(index, 1); return { data: null, status: 204 } }
  return null
}

function handleEmployees(request: DemoRequest, state: DemoState): DemoResult | null {
  if (!request.path.startsWith('/funcionarios')) return null
  const suffix = request.path.slice('/funcionarios'.length)
  if (request.method === 'GET' && suffix === '') { const status = value(request.query, 'status'); if (status) validStatus(status, ['ATIVO', 'INATIVO'], 'status'); const filters = ['nome', 'matricula', 'cargo'].map(key => [key, value(request.query, key)?.toLocaleLowerCase('pt-BR')] as const); return { data: state.employees.filter(item => (!status || item.status === status) && filters.every(([key, filter]) => !filter || String(item[key as keyof Employee] || '').toLocaleLowerCase('pt-BR').includes(filter))).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')) } }
  const id = idFrom(suffix, '/')
  if (request.method === 'GET') { const item = state.employees.find(employee => employee.id === id); return item ? { data: item } : notFound('Funcionário não encontrado.') }
  if (request.method === 'POST' && suffix === '') { const fields = employeeFields(request.body); if (fields.matricula && state.employees.some(item => item.matricula?.toLocaleLowerCase() === fields.matricula?.toLocaleLowerCase())) conflict('Já existe um funcionário com esta matrícula.'); const item = { ...fields, id: `demo-func-${Date.now()}`, created_at: new Date().toISOString(), updated_at: new Date().toISOString() } as Employee; state.employees.push(item); return { data: item, status: 201 } }
  if (request.method === 'PUT') { const index = state.employees.findIndex(item => item.id === id); if (index < 0) return notFound('Funcionário não encontrado.'); const fields = employeeFields(request.body); if (fields.matricula && state.employees.some((item, current) => current !== index && item.matricula?.toLocaleLowerCase() === fields.matricula?.toLocaleLowerCase())) conflict('Já existe um funcionário com esta matrícula.'); state.employees[index] = { ...state.employees[index]!, ...fields, updated_at: new Date().toISOString() }; return { data: state.employees[index] } }
  if (request.method === 'PATCH' && suffix.endsWith('/status')) { const itemId = suffix.split('/')[1]; const item = state.employees.find(employee => employee.id === itemId); if (!item) return notFound('Funcionário não encontrado.'); item.status = validStatus(objectBody(request.body).status, ['ATIVO', 'INATIVO'], 'status') as EmployeeStatus; item.updated_at = new Date().toISOString(); return { data: item } }
  if (request.method === 'DELETE') { const index = state.employees.findIndex(item => item.id === id); if (index < 0) return notFound('Funcionário não encontrado.'); if (state.orders.some(order => order.horas.some(hour => hour.funcionario === state.employees[index]!.nome))) conflict('Não é possível excluir este funcionário porque ele está sendo utilizado.'); state.employees.splice(index, 1); return { data: null, status: 204 } }
  return null
}

function handleFleets(request: DemoRequest, state: DemoState): DemoResult | null {
  if (!request.path.startsWith('/frotas')) return null
  const suffix = request.path.slice('/frotas'.length)
  if (request.method === 'GET' && suffix === '') { const status = value(request.query, 'status'); if (status) validStatus(status, ['ATIVO', 'INATIVO'], 'status'); const filters = ['busca', 'placa', 'modelo'].map(key => [key, value(request.query, key)?.toLocaleLowerCase('pt-BR')] as const); return { data: state.fleets.filter(item => (!status || item.status === status) && filters.every(([key, filter]) => !filter || String(key === 'busca' ? `${item.codigo} ${item.descricao || ''} ${item.placa || ''} ${item.modelo || ''}` : item[key as keyof Fleet] || '').toLocaleLowerCase('pt-BR').includes(filter))) } }
  const id = idFrom(suffix, '/')
  if (request.method === 'GET') { const item = state.fleets.find(fleet => fleet.id === id); return item ? { data: item } : notFound('Frota não encontrada.') }
  if (request.method === 'POST' && suffix === '') { const fields = fleetFields(request.body); if (state.fleets.some(item => item.codigo.toLocaleLowerCase() === fields.codigo.toLocaleLowerCase())) conflict('Já existe uma frota com este código.'); const item = { ...fields, id: `demo-frota-${Date.now()}`, prefixo_frota_id: state.prefixes.find(prefix => prefix.status === 'ATIVO')?.id || '', numero: fields.codigo.replace(/^[^0-9]*/, ''), created_at: new Date().toISOString(), updated_at: new Date().toISOString() } as Fleet; state.fleets.push(item); return { data: item, status: 201 } }
  if (request.method === 'PUT') { const index = state.fleets.findIndex(item => item.id === id); if (index < 0) return notFound('Frota não encontrada.'); const fields = fleetFields(request.body); if (state.fleets.some((item, current) => current !== index && item.codigo.toLocaleLowerCase() === fields.codigo.toLocaleLowerCase())) conflict('Já existe uma frota com este código.'); state.fleets[index] = { ...state.fleets[index]!, ...fields, updated_at: new Date().toISOString() }; return { data: state.fleets[index] } }
  if (request.method === 'PATCH' && suffix.endsWith('/status')) { const itemId = suffix.split('/')[1]; const item = state.fleets.find(fleet => fleet.id === itemId); if (!item) return notFound('Frota não encontrada.'); item.status = validStatus(objectBody(request.body).status, ['ATIVO', 'INATIVO'], 'status') as FleetStatus; item.updated_at = new Date().toISOString(); return { data: item } }
  if (request.method === 'DELETE') { const index = state.fleets.findIndex(item => item.id === id); if (index < 0) return notFound('Frota não encontrada.'); if (state.orders.some(order => order.frota_codigo === state.fleets[index]!.codigo)) conflict('Não é possível excluir esta frota porque ela está sendo utilizada.'); state.fleets.splice(index, 1); return { data: null, status: 204 } }
  return null
}

function handlePrefixes(request: DemoRequest, state: DemoState): DemoResult | null {
  if (!request.path.startsWith('/prefixos-frota')) return null
  const suffix = request.path.slice('/prefixos-frota'.length)
  if (request.method === 'GET' && suffix === '') { const status = value(request.query, 'status'); if (status) validStatus(status, ['ATIVO', 'INATIVO'], 'status'); const codigo = value(request.query, 'codigo')?.toLocaleLowerCase('pt-BR'); const descricao = value(request.query, 'descricao')?.toLocaleLowerCase('pt-BR'); return { data: state.prefixes.filter(item => (!status || item.status === status) && (!codigo || item.codigo.toLocaleLowerCase('pt-BR').includes(codigo)) && (!descricao || (item.descricao || '').toLocaleLowerCase('pt-BR').includes(descricao))) } }
  const id = idFrom(suffix, '/')
  if (request.method === 'GET') { const item = state.prefixes.find(prefix => prefix.id === id); return item ? { data: item } : notFound('Prefixo não encontrado.') }
  if (request.method === 'POST' && suffix === '') { const fields = prefixFields(request.body); if (state.prefixes.some(item => item.codigo.toLocaleLowerCase() === fields.codigo.toLocaleLowerCase())) conflict('Já existe um prefixo com este código.'); const item = { ...fields, id: `demo-prefix-${Date.now()}`, created_at: new Date().toISOString(), updated_at: new Date().toISOString() } as FleetPrefix; state.prefixes.push(item); return { data: item, status: 201 } }
  if (request.method === 'PUT') { const index = state.prefixes.findIndex(item => item.id === id); if (index < 0) return notFound('Prefixo não encontrado.'); const fields = prefixFields(request.body); if (state.prefixes.some((item, current) => current !== index && item.codigo.toLocaleLowerCase() === fields.codigo.toLocaleLowerCase())) conflict('Já existe um prefixo com este código.'); state.prefixes[index] = { ...state.prefixes[index]!, ...fields, updated_at: new Date().toISOString() }; return { data: state.prefixes[index] } }
  if (request.method === 'PATCH' && suffix.endsWith('/status')) { const itemId = suffix.split('/')[1]; const item = state.prefixes.find(prefix => prefix.id === itemId); if (!item) return notFound('Prefixo não encontrado.'); item.status = validStatus(objectBody(request.body).status, ['ATIVO', 'INATIVO'], 'status') as FleetPrefixStatus; item.updated_at = new Date().toISOString(); return { data: item } }
  if (request.method === 'DELETE') { const index = state.prefixes.findIndex(item => item.id === id); if (index < 0) return notFound('Prefixo não encontrado.'); if (state.fleets.some(fleet => fleet.prefixo_frota_id === id)) conflict('Não é possível excluir este prefixo porque ele está sendo utilizado.'); state.prefixes.splice(index, 1); return { data: null, status: 204 } }
  return null
}

export function handleCatalogs(request: DemoRequest, state: DemoState): DemoResult | null {
  return handleProjects(request, state) || handleEmployees(request, state) || handleFleets(request, state) || handlePrefixes(request, state)
}
