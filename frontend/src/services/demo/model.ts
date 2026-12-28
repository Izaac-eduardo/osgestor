import type { AdminRole, AdminStatus, AdminUser } from '../adminUsers'
import type { Employee } from '../../types/employees'
import type { Fleet } from '../../types/fleets'
import type { FleetPrefix } from '../../types/fleetPrefixes'
import type { Project } from '../../types/projects'
import type { DemoAccountingState } from './accounting-model'
import type { DemoFuelState } from './fuel-model'
import type { DemoLotationState } from './lotation-model'
import type { ImportOrder } from '../../types/imports'

export interface DemoOrderMetric {
  id: string
  data_abertura: string
  status: string
  natureza_os: 'INTERNA' | 'MATERIAL' | 'TERCEIRO'
  categoria_servico: string | null
  obra_id: string | null
  frota_codigo: string | null
  total_produtos: number
  total_mao_obra_interna: number
  total_servicos_terceiros: number
  classificacoes: Array<{ classificacao: string; valor: number }>
  horas: Array<{ funcionario: string; minutos: number }>
}

export interface DemoOrderEmployee { id: string; nome: string; matricula: string | null; cargo: string | null; status: 'ATIVO' | 'INATIVO' }
export interface DemoOrderExecution { id: string; servico_os_id: string; funcionario_id: string; funcionario_nome: string; inicio: string; fim: string; duracao_minutos: number; created_at: string; updated_at: string }
export interface DemoOrderService { id: string; ordem_servico_id: string; descricao: string; valor: number; classificacao_servico: 'INTERNO' | 'TERCEIRO' | 'INDETERMINADO'; classificacao_origem: 'LEGADO' | 'IMPORTACAO' | 'MANUAL' | 'REVISAO'; categoria_gerencial: string | null; subcategoria_gerencial: string | null; execucoes: DemoOrderExecution[]; created_at: string; updated_at: string }
export interface DemoOrderProduct { id: string; ordem_servico_id: string; descricao: string; quantidade: number; unidade: string; valor_unitario: number; valor_total: number; valor_total_original: number | null; created_at: string; updated_at: string }
export interface DemoServiceOrder extends DemoOrderMetric {
  numero_os: string; obra_codigo: string | null; obra_nome: string | null; frota_id: string | null; prefixo_frota_id: string | null; frota_prefixo: string | null; frota_numero: number | null; natureza_os: 'INTERNA' | 'MATERIAL' | 'TERCEIRO'; prestador_terceiro: string | null; data_fechamento: string | null; observacoes: string | null; created_at: string; updated_at: string; funcionarios: DemoOrderEmployee[]; servicos: DemoOrderService[]; produtos: DemoOrderProduct[]
}

export interface DemoImportPreview { token: string; items: ImportOrder[]; arquivo: string; criadoEm: string }

export interface DemoUser extends AdminUser {
  role: AdminRole
  status: AdminStatus
}

export interface DemoState {
  version: 2
  projects: Project[]
  employees: Employee[]
  fleets: Fleet[]
  prefixes: FleetPrefix[]
  users: DemoUser[]
  orders: DemoOrderMetric[]
  serviceOrders: DemoServiceOrder[]
  imports: DemoImportPreview[]
  accounting: DemoAccountingState
  fuel: DemoFuelState
  lotations: DemoLotationState
  naturezaConfirmations: Array<{ id: string; token: string; numeroOs: number; motivo: string | null; estado: 'ATIVA' | 'INVALIDADA' | 'REVOGADA'; criadoEm: string }>
}
