import type { AdminRole, AdminStatus } from '../../adminUsers'
import { badRequest, conflict, notFound, objectBody, text, now } from '../errors'
import type { DemoRequest, DemoResult } from './catalogs'
import type { DemoState, DemoUser } from '../model'

const roles: readonly AdminRole[] = ['ADMIN', 'OPERADOR', 'GESTOR']
const statuses: readonly AdminStatus[] = ['ATIVO', 'INATIVO']
const query = (request: DemoRequest, key: string) => request.query[key] === undefined ? '' : String(request.query[key]).toLocaleLowerCase('pt-BR')

function identity(body: Record<string, unknown>, partial = false): { username: string; email: string } {
  const username = text(body.username, 'username', !partial)
  const email = text(body.email, 'email', !partial)
  if (username !== null && (username.length < 3 || username.length > 80)) badRequest('username deve ter entre 3 e 80 caracteres.')
  if (email !== null && !/^\S+@\S+\.\S+$/.test(email)) badRequest('email inválido.')
  return { username: username || '', email: email || '' }
}

function validateRoleStatus(body: Record<string, unknown>, partial = false): { role?: AdminRole; status?: AdminStatus } {
  const role = body.role === undefined && partial ? undefined : body.role
  const status = body.status === undefined && partial ? undefined : body.status
  if (role !== undefined && !roles.includes(role as AdminRole)) badRequest('Role inválida.')
  if (status !== undefined && !statuses.includes(status as AdminStatus)) badRequest('Status inválido.')
  return { role: role as AdminRole | undefined, status: status as AdminStatus | undefined }
}

const publicUser = (user: DemoUser): DemoUser => ({ ...user })

export function handleAdmin(request: DemoRequest, state: DemoState): DemoResult | null {
  if (!request.path.startsWith('/admin/usuarios')) return null
  const suffix = request.path.slice('/admin/usuarios'.length)
  if (request.method === 'GET' && suffix === '') {
    const username = query(request, 'username'); const role = query(request, 'role'); const status = query(request, 'status')
    if (role && !roles.includes(role.toUpperCase() as AdminRole)) badRequest('Role inválida.')
    if (status && !statuses.includes(status.toUpperCase() as AdminStatus)) badRequest('Status inválido.')
    const filtered = state.users.filter(user => (!username || user.username.toLocaleLowerCase('pt-BR').includes(username)) && (!role || user.role === role.toUpperCase()) && (!status || user.status === status.toUpperCase()))
    const offset = Math.max(Number(request.query.offset || 0), 0); const limit = Math.min(Math.max(Number(request.query.limit || 50), 1), 100)
    return { data: { items: filtered.slice(offset, offset + limit).map(publicUser), total: filtered.length } }
  }
  const match = /^\/([^/]+)(?:\/(status|reset-password))?$/.exec(suffix)
  if (request.method === 'GET' && match?.[1]) { const user = state.users.find(item => item.id === match[1]); return user ? { data: publicUser(user) } : notFound('Usuário não encontrado.') }
  if (!match?.[1]) {
    if (request.method !== 'POST') return null
    const body = objectBody(request.body); const id = `demo-user-${Date.now()}`; const { username, email } = identity(body); const selected = validateRoleStatus(body)
    if (state.users.some(user => user.username.toLocaleLowerCase() === username.toLocaleLowerCase() || user.email.toLocaleLowerCase() === email.toLocaleLowerCase())) conflict('Username ou e-mail já cadastrado.')
    const password = text(body.password, 'password', true)!; if (password.length < 8 || password.length > 1024) badRequest('A senha deve ter entre 8 e 1024 caracteres.')
    const user: DemoUser = { id, username, email, role: selected.role!, status: selected.status!, created_at: now(), updated_at: now(), last_login_at: null, must_change_password: true }
    state.users.push(user); return { data: publicUser(user), status: 201 }
  }
  const user = state.users.find(item => item.id === match[1]); if (!user) return notFound('Usuário não encontrado.')
  if (match[2] === 'reset-password' && request.method === 'POST') { const body = objectBody(request.body); const password = text(body.password, 'password', true)!; if (password.length < 8 || password.length > 1024) badRequest('A senha deve ter entre 8 e 1024 caracteres.'); user.must_change_password = true; user.updated_at = now(); return { data: null, status: 204 } }
  if (request.method === 'PATCH') {
    const body = objectBody(request.body); const partial = identity(body, true); const selected = validateRoleStatus(body, true)
    const username = partial.username || user.username; const email = partial.email || user.email
    if (state.users.some(item => item.id !== user.id && (item.username.toLocaleLowerCase() === username.toLocaleLowerCase() || item.email.toLocaleLowerCase() === email.toLocaleLowerCase()))) conflict('Username ou e-mail já cadastrado.')
    if (selected.role === undefined && selected.status === undefined && !partial.username && !partial.email) badRequest('Nenhuma alteração informada.')
    user.username = username; user.email = email; if (selected.role) user.role = selected.role; if (selected.status) user.status = selected.status; user.updated_at = now(); return { data: publicUser(user) }
  }
  return null
}
