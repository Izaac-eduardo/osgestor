import type {
  AbastecimentoBico,
  AbastecimentoHistoricoItem,
  AbastecimentoProduto,
  DestinacaoEspecial,
  Entrada,
  FrotaTerceira,
  IdentificacaoTerceiro,
  ImportacaoCounts,
  PoliFrotaPreviewItem,
  PontoOperacional,
  Terceiro,
} from '../../types/abastecimentos'

export interface DemoFuelImport {
  id: string
  arquivo_nome: string
  arquivo_sha256: string
  status: 'EM_ANDAMENTO' | 'CONFIRMADA' | 'CANCELADA'
  created_at: string
  counts: ImportacaoCounts
  items: PoliFrotaPreviewItem[]
}

export interface DemoFuelSubstitution {
  abastecimento_id: string
  identificador_externo: string
  identificador_principal: string
}

export interface DemoFuelState {
  products: AbastecimentoProduto[]
  points: PontoOperacional[]
  pumps: AbastecimentoBico[]
  thirdParties: Terceiro[]
  thirdPartyFleets: FrotaTerceira[]
  thirdPartyIdentifiers: IdentificacaoTerceiro[]
  specialDestinations: DestinacaoEspecial[]
  entries: Entrada[]
  history: AbastecimentoHistoricoItem[]
  imports: DemoFuelImport[]
  substitutions?: DemoFuelSubstitution[]
}
