import type { DemoOrderMetric, DemoServiceOrder, DemoState } from './model'
import type { DemoFuelState } from './fuel-model'
import { demoDate, demoTimestamp } from './dates'

const date = (daysAgo: number) => demoDate(daysAgo)
const stamp = (daysAgo: number) => demoTimestamp(daysAgo)
const timestampAt = (dateValue: string) => `${dateValue}T10:00:00.000Z`

const projects = [
  { id: 'demo-obra-001', codigo: 'OBR001', nome: 'Pátio Central DEMO', descricao: 'Obra fictícia para demonstração', status: 'ATIVA', data_inicio: date(365), data_fim: null, observacoes: null, created_at: stamp(1), updated_at: stamp(1) },
  { id: 'demo-obra-002', codigo: 'OBR002', nome: 'Linha Norte DEMO', descricao: 'Frente fictícia de manutenção', status: 'ATIVA', data_inicio: date(300), data_fim: null, observacoes: 'Dados demonstrativos', created_at: stamp(2), updated_at: stamp(2) },
  { id: 'demo-obra-003', codigo: 'OBR003', nome: 'Expansão Industrial DEMO', descricao: 'Obra fictícia encerrada', status: 'INATIVA', data_inicio: date(500), data_fim: date(90), observacoes: null, created_at: stamp(3), updated_at: stamp(3) },
] as const

const employees = [
  { id: 'demo-func-001', nome: 'Ana Demonstrativa', matricula: 'DEMO001', cargo: 'Mecânica', status: 'ATIVO', created_at: stamp(1), updated_at: stamp(1) },
  { id: 'demo-func-002', nome: 'Beto Fictício', matricula: 'DEMO002', cargo: 'Eletricista', status: 'ATIVO', created_at: stamp(2), updated_at: stamp(2) },
  { id: 'demo-func-003', nome: 'Carla Exemplo', matricula: 'DEMO003', cargo: 'Supervisora', status: 'ATIVO', created_at: stamp(3), updated_at: stamp(3) },
  { id: 'demo-func-004', nome: 'Diego de Teste', matricula: 'DEMO004', cargo: 'Almoxarife', status: 'INATIVO', created_at: stamp(4), updated_at: stamp(4) },
] as const

const prefixes = [
  { id: 'demo-prefix-001', codigo: 'CT', descricao: 'Caminhão DEMO', status: 'ATIVO', created_at: stamp(1), updated_at: stamp(1) },
  { id: 'demo-prefix-002', codigo: 'MC', descricao: 'Máquina DEMO', status: 'ATIVO', created_at: stamp(2), updated_at: stamp(2) },
  { id: 'demo-prefix-003', codigo: 'VN', descricao: 'Van DEMO', status: 'ATIVO', created_at: stamp(3), updated_at: stamp(3) },
  { id: 'demo-prefix-004', codigo: 'GE', descricao: 'Gerador DEMO', status: 'INATIVO', created_at: stamp(4), updated_at: stamp(4) },
] as const

const fleets = [
  { id: 'demo-frota-001', codigo: 'CT32', descricao: 'Caminhão basculante DEMO', placa: 'DEM-0032', modelo: 'Modelo Fictício A', ano: 2024, status: 'ATIVO', prefixo_frota_id: 'demo-prefix-001', numero: '32', created_at: stamp(1), updated_at: stamp(1) },
  { id: 'demo-frota-002', codigo: 'MC06', descricao: 'Máquina carregadeira DEMO', placa: 'DEM-0006', modelo: 'Modelo Fictício B', ano: 2023, status: 'ATIVO', prefixo_frota_id: 'demo-prefix-002', numero: '06', created_at: stamp(2), updated_at: stamp(2) },
  { id: 'demo-frota-003', codigo: 'VN14', descricao: 'Van operacional DEMO', placa: 'DEM-0014', modelo: 'Modelo Fictício C', ano: 2022, status: 'ATIVO', prefixo_frota_id: 'demo-prefix-003', numero: '14', created_at: stamp(3), updated_at: stamp(3) },
  { id: 'demo-frota-004', codigo: 'GE01', descricao: 'Gerador demonstrativo', placa: null, modelo: 'Modelo Fictício D', ano: null, status: 'INATIVO', prefixo_frota_id: 'demo-prefix-004', numero: '01', created_at: stamp(4), updated_at: stamp(4) },
] as const

const users = [
  { id: 'demo-user-001', username: 'admin.demo', email: 'admin.demo@osgestor.demo', role: 'ADMIN', status: 'ATIVO', created_at: stamp(1), updated_at: stamp(1), last_login_at: stamp(18), must_change_password: false },
  { id: 'demo-user-002', username: 'gestao.demo', email: 'gestao.demo@osgestor.demo', role: 'GESTOR', status: 'ATIVO', created_at: stamp(2), updated_at: stamp(2), last_login_at: stamp(17), must_change_password: false },
  { id: 'demo-user-003', username: 'operacao.demo', email: 'operacao.demo@osgestor.demo', role: 'OPERADOR', status: 'ATIVO', created_at: stamp(3), updated_at: stamp(3), last_login_at: null, must_change_password: false },
  { id: 'demo-user-004', username: 'inativo.demo', email: 'inativo.demo@osgestor.demo', role: 'OPERADOR', status: 'INATIVO', created_at: stamp(4), updated_at: stamp(4), last_login_at: null, must_change_password: false },
] as const

const orders: DemoOrderMetric[] = [
  { id: 'demo-os-001', data_abertura: date(4), status: 'FINALIZADA', natureza_os: 'INTERNA', categoria_servico: 'MECANICA', obra_id: 'demo-obra-001', frota_codigo: 'CT32', total_produtos: 480, total_mao_obra_interna: 720, total_servicos_terceiros: 0, classificacoes: [{ classificacao: 'INTERNO', valor: 720 }], horas: [{ funcionario: 'Ana Demonstrativa', minutos: 120 }] },
  { id: 'demo-os-002', data_abertura: date(5), status: 'EM_ANDAMENTO', natureza_os: 'INTERNA', categoria_servico: 'HIDRAULICA', obra_id: 'demo-obra-002', frota_codigo: 'MC06', total_produtos: 310, total_mao_obra_interna: 540, total_servicos_terceiros: 0, classificacoes: [{ classificacao: 'INTERNO', valor: 540 }], horas: [{ funcionario: 'Beto Fictício', minutos: 90 }] },
  { id: 'demo-os-003', data_abertura: date(6), status: 'FINALIZADA', natureza_os: 'TERCEIRO', categoria_servico: 'BORRACHARIA', obra_id: 'demo-obra-001', frota_codigo: 'VN14', total_produtos: 0, total_mao_obra_interna: 0, total_servicos_terceiros: 1250, classificacoes: [{ classificacao: 'TERCEIRO', valor: 1250 }], horas: [] },
  { id: 'demo-os-004', data_abertura: date(8), status: 'ABERTA', natureza_os: 'MATERIAL', categoria_servico: null, obra_id: 'demo-obra-002', frota_codigo: 'CT32', total_produtos: 860, total_mao_obra_interna: 0, total_servicos_terceiros: 0, classificacoes: [], horas: [] },
  { id: 'demo-os-005', data_abertura: date(10), status: 'AGUARDANDO_PECA', natureza_os: 'INTERNA', categoria_servico: 'AUTO_ELETRICA', obra_id: null, frota_codigo: 'MC06', total_produtos: 220, total_mao_obra_interna: 380, total_servicos_terceiros: 0, classificacoes: [{ classificacao: 'INTERNO', valor: 380 }], horas: [{ funcionario: 'Ana Demonstrativa', minutos: 60 }] },
  { id: 'demo-os-006', data_abertura: date(12), status: 'CANCELADA', natureza_os: 'MATERIAL', categoria_servico: null, obra_id: 'demo-obra-003', frota_codigo: 'GE01', total_produtos: 0, total_mao_obra_interna: 0, total_servicos_terceiros: 0, classificacoes: [], horas: [] },
  { id: 'demo-os-007', data_abertura: date(14), status: 'FINALIZADA', natureza_os: 'INTERNA', categoria_servico: 'LUBRIFICACAO', obra_id: 'demo-obra-001', frota_codigo: 'CT32', total_produtos: 140, total_mao_obra_interna: 260, total_servicos_terceiros: 0, classificacoes: [{ classificacao: 'INDETERMINADO', valor: 260 }], horas: [{ funcionario: 'Carla Exemplo', minutos: 45 }] },
  { id: 'demo-os-008', data_abertura: date(16), status: 'FINALIZADA', natureza_os: 'TERCEIRO', categoria_servico: 'ELETRICA', obra_id: 'demo-obra-002', frota_codigo: 'VN14', total_produtos: 0, total_mao_obra_interna: 0, total_servicos_terceiros: 910, classificacoes: [{ classificacao: 'TERCEIRO', valor: 910 }], horas: [] },
  { id: 'demo-os-009', data_abertura: date(17), status: 'ABERTA', natureza_os: 'INTERNA', categoria_servico: 'MECANICA', obra_id: 'demo-obra-001', frota_codigo: 'CT32', total_produtos: 120, total_mao_obra_interna: 0, total_servicos_terceiros: 0, classificacoes: [], horas: [] },
  { id: 'demo-os-010', data_abertura: date(18), status: 'EM_ANDAMENTO', natureza_os: 'INTERNA', categoria_servico: 'SOLDAGEM', obra_id: 'demo-obra-002', frota_codigo: 'MC06', total_produtos: 300, total_mao_obra_interna: 410, total_servicos_terceiros: 0, classificacoes: [{ classificacao: 'INTERNO', valor: 410 }], horas: [{ funcionario: 'Beto Fictício', minutos: 75 }] },
]

function monthDate(monthsAgo: number, day: number): string {
  const value = new Date()
  value.setHours(12, 0, 0, 0)
  value.setDate(1)
  value.setMonth(value.getMonth() - monthsAgo)
  const lastDay = new Date(value.getFullYear(), value.getMonth() + 1, 0).getDate()
  value.setDate(Math.min(day, lastDay))
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`
}

const historicalOrders: DemoOrderMetric[] = Array.from({ length: 11 * 3 }, (_, index) => {
  const monthsAgo = 11 - Math.floor(index / 3)
  const slot = index % 3
  const natureza = (slot === 0 ? 'INTERNA' : slot === 1 ? 'TERCEIRO' : 'MATERIAL') as DemoOrderMetric['natureza_os']
  const status = (slot === 0 ? 'FINALIZADA' : slot === 1 ? 'AGUARDANDO_PECA' : 'EM_ANDAMENTO') as DemoOrderMetric['status']
  const categoria = slot === 2 ? null : (slot === 0 ? 'MECANICA' : 'BORRACHARIA') as DemoOrderMetric['categoria_servico']
  const products = natureza === 'MATERIAL' ? 260 + (monthsAgo * 17) : 80 + (monthsAgo * 9)
  const service = natureza === 'INTERNA' ? 240 + (monthsAgo * 13) : natureza === 'TERCEIRO' ? 420 + (monthsAgo * 21) : 0
  const fleet = ['CT32', 'MC06', 'VN14'][monthsAgo % 3]!
  const funcionario = ['Ana Demonstrativa', 'Beto Ficticio', 'Carla Exemplo'][monthsAgo % 3]!
  return {
    id: `demo-os-historica-${monthsAgo}-${slot + 1}`,
    data_abertura: monthDate(monthsAgo, 6 + slot * 7), status, natureza_os: natureza, categoria_servico: categoria,
    obra_id: slot === 2 && monthsAgo % 4 === 0 ? null : `demo-obra-00${(monthsAgo % 3) + 1}`,
    frota_codigo: fleet, total_produtos: products,
    total_mao_obra_interna: natureza === 'INTERNA' ? service : 0,
    total_servicos_terceiros: natureza === 'TERCEIRO' ? service : 0,
    classificacoes: natureza === 'INTERNA' ? [{ classificacao: 'INTERNO', valor: service }] : natureza === 'TERCEIRO' ? [{ classificacao: 'TERCEIRO', valor: service }] : [],
    horas: natureza === 'INTERNA' ? [{ funcionario, minutos: 60 + (monthsAgo % 4) * 30 }] : [],
  }
})

// Mantém os registros recentes legados e adiciona três registros por mês anterior.
const allOrders: DemoOrderMetric[] = [...orders, ...historicalOrders]

const fuelProducts = [
  { id: 'demo-combustivel-diesel', codigo: 'DS10', nome: 'Diesel S10 DEMO', tipo: 'DIESEL', permite_entrada: true, permite_distribuicao: true, permite_abastecimento: true, status: 'ATIVO' },
  { id: 'demo-combustivel-gasolina', codigo: 'GAS', nome: 'Gasolina DEMO', tipo: 'GASOLINA', permite_entrada: true, permite_distribuicao: true, permite_abastecimento: true, status: 'ATIVO' },
  { id: 'demo-combustivel-arla', codigo: 'ARLA', nome: 'Arla 32 DEMO', tipo: 'ARLA_32', permite_entrada: true, permite_distribuicao: true, permite_abastecimento: false, status: 'ATIVO' },
] as const

const fuelState: DemoFuelState = {
  products: fuelProducts.map(product => ({ ...product })),
  points: [
    { id: 'demo-ponto-001', codigo: 'COM-DEMO', nome: 'Comboio DEMO', tipo: 'COMBOIO', frota_id: null, status: 'ATIVO', observacoes: 'Ponto e capacidade fictícios', compatibilidades: [fuelProducts[0], fuelProducts[1]].map(product => ({ ...product })) },
    { id: 'demo-ponto-002', codigo: 'TQ-DEMO', nome: 'Tanque DEMO', tipo: 'OUTRO', frota_id: null, status: 'ATIVO', observacoes: 'Estrutura demonstrativa', compatibilidades: [fuelProducts[0]].map(product => ({ ...product })) },
  ],
  pumps: [
    { id: 'demo-bico-001', ponto_id: 'demo-ponto-001', codigo: 'BICO-DEMO-01', descricao: 'Bico de demonstração 01', produto_id: 'demo-combustivel-diesel', status: 'ATIVO' },
    { id: 'demo-bico-002', ponto_id: 'demo-ponto-001', codigo: 'BICO-DEMO-02', descricao: 'Bico de demonstração 02', produto_id: 'demo-combustivel-gasolina', status: 'ATIVO' },
  ],
  thirdParties: [
    { id: 'demo-terceiro-001', codigo: 'TDEMO', nome: 'Transportadora Exemplo DEMO', documento: null, status: 'ATIVO', observacoes: 'Cadastro fictício' },
  ],
  thirdPartyFleets: [
    { id: 'demo-frota-ext-001', identificacao: 'EXT-DEMO-01', identificacao_normalizada: 'EXTDEMO01', tipo: 'EQUIPAMENTO', terceiro_id: 'demo-terceiro-001', terceiro_nome: 'Transportadora Exemplo DEMO', status: 'ATIVO', observacoes: 'Equipamento fictício', created_at: stamp(2), updated_at: stamp(2) },
  ],
  thirdPartyIdentifiers: [
    { id: 'demo-identificacao-001', terceiro_id: 'demo-terceiro-001', identificacao: 'EXT-DEMO-01', identificacao_normalizada: 'EXTDEMO01', tipo: 'FROTA_EXTERNA', status: 'ATIVO', observacoes: 'Identificação demonstrativa' },
  ],
  specialDestinations: [
    { id: 'demo-destinacao-001', codigo: 'GER-DEMO', nome: 'Gerador DEMO', descricao: 'Destino fictício para demonstração', status: 'ATIVO', observacoes: null },
  ],
  entries: [
    {
      id: 'demo-entrada-001', data_entrada: date(3), numero_nf: 'NF-DEMO-001', produto_id: 'demo-combustivel-diesel',
      produto: { id: fuelProducts[0].id, codigo: fuelProducts[0].codigo, nome: fuelProducts[0].nome },
      litros_nf: 600, valor_total_nf: 3450, total_distribuido: 180, observacoes: 'Entrada fictícia DEMO',
      destinos: [{ id: 'demo-destino-001', tipo_destino: 'PONTO', ponto_id: 'demo-ponto-001', ponto_codigo: 'COM-DEMO', ponto_nome: 'Comboio DEMO', frota_id: null, litros: 180, observacoes: 'Distribuição fictícia', abastecimento: null }],
      created_at: stamp(3), updated_at: stamp(3),
    },
  ],
  history: [
    { id: 'demo-abast-001', data_hora: stamp(1), produto_id: fuelProducts[0].id, obra_id: projects[0].id, frota_id: fleets[0].id, terceiro_id: null, destinacao_especial_id: null, tipo_destinatario: 'FROTA', destinatario: 'CT32 — Caminhão basculante DEMO', placa: 'DEM-0032', produto_codigo: fuelProducts[0].codigo, litros: 120, valor_total: 690, km_hr: 12500, horimetro: null, bico_codigo_original: 'BICO-DEMO-01', bico_descricao_original: 'Bico de demonstração 01', frentista_original: 'Operador DEMO', identificador_externo: 'ABAST-DEMO-001', identificacao_original: 'CT32', origem_sistema: 'DEMO', obra_nome: projects[0].nome },
    { id: 'demo-abast-002', data_hora: stamp(3), produto_id: fuelProducts[0].id, obra_id: projects[1].id, frota_id: fleets[1].id, terceiro_id: null, destinacao_especial_id: null, tipo_destinatario: 'FROTA', destinatario: 'MC06 — Máquina carregadeira DEMO', placa: 'DEM-0006', produto_codigo: fuelProducts[0].codigo, litros: 85, valor_total: 489.6, km_hr: null, horimetro: 820, bico_codigo_original: 'BICO-DEMO-01', bico_descricao_original: 'Bico de demonstração 01', frentista_original: 'Operador DEMO', identificador_externo: 'ABAST-DEMO-002', identificacao_original: 'MC06', origem_sistema: 'DEMO', obra_nome: projects[1].nome },
    { id: 'demo-abast-003', data_hora: stamp(6), produto_id: fuelProducts[1].id, obra_id: projects[0].id, frota_id: fleets[2].id, terceiro_id: null, destinacao_especial_id: null, tipo_destinatario: 'FROTA', destinatario: 'VN14 — Van operacional DEMO', placa: 'DEM-0014', produto_codigo: fuelProducts[1].codigo, litros: 42, valor_total: 252, km_hr: 4330, horimetro: null, bico_codigo_original: 'BICO-DEMO-02', bico_descricao_original: 'Bico de demonstração 02', frentista_original: 'Operador DEMO', identificador_externo: 'ABAST-DEMO-003', identificacao_original: 'VN14', origem_sistema: 'DEMO', obra_nome: projects[0].nome },
    { id: 'demo-abast-004', data_hora: stamp(8), produto_id: fuelProducts[0].id, obra_id: projects[1].id, frota_id: null, terceiro_id: 'demo-terceiro-001', destinacao_especial_id: null, tipo_destinatario: 'TERCEIRO', destinatario: 'Transportadora Exemplo DEMO', placa: null, produto_codigo: fuelProducts[0].codigo, litros: 60, valor_total: 348, km_hr: null, horimetro: null, bico_codigo_original: 'BICO-DEMO-01', bico_descricao_original: 'Bico de demonstração 01', frentista_original: 'Operador DEMO', identificador_externo: 'ABAST-DEMO-004', identificacao_original: 'EXT-DEMO-01', origem_sistema: 'DEMO', obra_nome: projects[1].nome },
  ],
  imports: [],
  substitutions: [],
}

for (let monthsAgo = 0; monthsAgo < 12; monthsAgo += 1) {
  const data = monthDate(monthsAgo, Math.min(20, 5 + (monthsAgo % 4) * 4))
  const fleet = fleets[monthsAgo % 3]!
  const obra = projects[monthsAgo % 2]!
  fuelState.history.push({
    id: `demo-abast-historico-${monthsAgo + 1}`, data_hora: timestampAt(data), produto_id: fuelProducts[0].id,
    obra_id: obra.id, frota_id: fleet.id, terceiro_id: null, destinacao_especial_id: null, tipo_destinatario: 'FROTA',
    destinatario: `${fleet.codigo} — ${fleet.descricao}`, placa: fleet.placa, produto_codigo: fuelProducts[0].codigo,
    litros: 70 + (monthsAgo * 7), valor_total: (70 + (monthsAgo * 7)) * 5.75, km_hr: 12000 + monthsAgo * 260,
    horimetro: null, bico_codigo_original: 'BICO-DEMO-01', bico_descricao_original: 'Bico demonstrativo DEMO 01',
    frentista_original: 'Operador DEMO', identificador_externo: `ABAST-HIST-${monthsAgo + 1}`,
    identificacao_original: fleet.codigo, origem_sistema: 'DEMO', obra_nome: obra.nome,
  })
}

const accountingState: DemoState['accounting'] = {
  imports: [],
  entries: [
    { id: 'demo-fin-001', data: date(2), referencia: 'CT-DEMO-001', categoria: 'PECAS_EXTERNAS', descricao: 'Peças fictícias para manutenção', quantidade: 2, unidade: 'UN', valor: 480, origem: 'ORDEM_SERVICO_DEMO', frota_id: fleets[0].id, prestador: null, funcionario: null, compartilhada: false, status_compartilhada: 'NAO_COMPARTILHADA', fora_custo_manutencao: false, motivo_fora_custo_manutencao: null, subcentro_original: 'OBR001', nota_original: null, controle_original: null, decidido_por: null },
    { id: 'demo-fin-002', data: date(4), referencia: 'CT-DEMO-002', categoria: 'MAO_DE_OBRA_INTERNA', descricao: 'Mão de obra fictícia', quantidade: 2, unidade: 'H', valor: 720, origem: 'ORDEM_SERVICO_DEMO', frota_id: fleets[0].id, prestador: null, funcionario: 'Ana Demonstrativa', compartilhada: false, status_compartilhada: 'NAO_COMPARTILHADA', fora_custo_manutencao: false, motivo_fora_custo_manutencao: null, subcentro_original: 'OBR001', nota_original: null, controle_original: null, decidido_por: null },
    { id: 'demo-fin-003', data: date(6), referencia: 'CT-DEMO-003', categoria: 'SERVICOS_TERCEIRIZADOS', descricao: 'Serviço externo fictício', quantidade: 1, unidade: 'SV', valor: 1250, origem: 'ORDEM_SERVICO_DEMO', frota_id: fleets[2].id, prestador: 'Fornecedor Exemplo DEMO', funcionario: null, compartilhada: false, status_compartilhada: 'NAO_COMPARTILHADA', fora_custo_manutencao: false, motivo_fora_custo_manutencao: null, subcentro_original: 'OBR001', nota_original: null, controle_original: null, decidido_por: null },
    { id: 'demo-fin-004', data: date(8), referencia: 'CT-DEMO-004', categoria: 'MATERIAIS_ALMOXARIFADO', descricao: 'Material de almoxarifado fictício', quantidade: 4, unidade: 'UN', valor: 860, origem: 'ORDEM_SERVICO_DEMO', frota_id: fleets[0].id, prestador: null, funcionario: null, compartilhada: false, status_compartilhada: 'NAO_COMPARTILHADA', fora_custo_manutencao: false, motivo_fora_custo_manutencao: null, subcentro_original: 'OBR002', nota_original: null, controle_original: null, decidido_por: null },
    { id: 'demo-fin-005', data: date(3), referencia: 'CT-DEMO-005', categoria: 'PECAS_EXTERNAS', descricao: 'Despesa compartilhada fictícia', quantidade: 1, unidade: 'UN', valor: 350, origem: 'CONTABILIDADE_DEMO', frota_id: null, prestador: null, funcionario: null, compartilhada: true, status_compartilhada: 'AGUARDANDO_DECISAO', fora_custo_manutencao: false, motivo_fora_custo_manutencao: null, subcentro_original: 'FROTAS DIVERSAS', nota_original: 'DOC-DEMO', controle_original: 'DEMO', decidido_por: null },
    { id: 'demo-fin-006', data: date(5), referencia: 'CT-DEMO-006', categoria: 'PECAS_EXTERNAS', descricao: 'Pedágio fictício (fora do custo de manutenção)', quantidade: 1, unidade: 'UN', valor: 45, origem: 'CONTABILIDADE_DEMO', frota_id: fleets[1].id, prestador: null, funcionario: null, compartilhada: false, status_compartilhada: 'NAO_COMPARTILHADA', fora_custo_manutencao: true, motivo_fora_custo_manutencao: 'PEDAGIO', subcentro_original: 'OBR002', nota_original: 'DOC-DEMO-006', controle_original: 'DEMO', decidido_por: null },
  ],
}

// Completa a trilha financeira das OS antigas sem duplicar os quatro lançamentos
// legados já presentes na fixture original.
for (const [index, order] of allOrders.entries()) {
  if (index < orders.length && [0, 2, 3, 5].includes(index)) continue
  const value = order.total_produtos + order.total_mao_obra_interna + order.total_servicos_terceiros
  if (!value || order.status === 'CANCELADA') continue
  const category = order.natureza_os === 'INTERNA' ? 'MAO_DE_OBRA_INTERNA' : order.natureza_os === 'TERCEIRO' ? 'SERVICOS_TERCEIRIZADOS' : 'MATERIAIS_ALMOXARIFADO'
  accountingState.entries.push({
    id: `demo-fin-os-${order.id}`, data: order.data_abertura, referencia: `OS-${1001 + index}`,
    categoria: category, descricao: `Custo vinculado ${order.id}`, quantidade: 1, unidade: 'UN', valor: value,
    origem: 'ORDEM_SERVICO_DEMO', frota_id: fleets.find(fleet => fleet.codigo === order.frota_codigo)?.id || null,
    prestador: order.natureza_os === 'TERCEIRO' ? 'Fornecedor Exemplo DEMO' : null,
    funcionario: order.natureza_os === 'INTERNA' ? order.horas[0]?.funcionario || null : null,
    compartilhada: false, status_compartilhada: 'NAO_COMPARTILHADA', fora_custo_manutencao: false,
    motivo_fora_custo_manutencao: null, subcentro_original: order.obra_id || 'SEM_OBRA', nota_original: null,
    controle_original: order.id, decidido_por: null,
  })
}

const lotationState: DemoState['lotations'] = {
  history: [
    { id: 'demo-lotacao-001', frota_id: fleets[0].id, obra_id: projects[0].id, data_inicio: date(60), data_fim: null, data_observada: date(60), ultima_observacao: date(0), origem: 'DEMO', data_efetiva_conhecida: true, justificativa: 'Histórico sintético da frota CT32', importacao_id: null },
    { id: 'demo-lotacao-002', frota_id: fleets[1].id, obra_id: projects[1].id, data_inicio: date(45), data_fim: null, data_observada: date(45), ultima_observacao: date(0), origem: 'DEMO', data_efetiva_conhecida: true, justificativa: 'Histórico sintético da frota MC06', importacao_id: null },
    { id: 'demo-lotacao-003', frota_id: fleets[2].id, obra_id: projects[0].id, data_inicio: date(35), data_fim: null, data_observada: date(35), ultima_observacao: date(0), origem: 'DEMO', data_efetiva_conhecida: true, justificativa: 'Histórico sintético da frota VN14', importacao_id: null },
  ],
  imports: [],
  aliases: [
    { id: 'demo-alias-001', nome_original: 'Patio Central DEMO - Equipe B', obra_id: projects[0].id, ativo: true },
    { id: 'demo-alias-002', nome_original: 'Linha Norte DEMO', obra_id: projects[1].id, ativo: true },
  ],
}

export function initialDemoState(): DemoState {
  const serviceOrders: DemoServiceOrder[] = allOrders.map((item, index) => ({
    ...item,
    numero_os: String(1001 + index), obra_codigo: projects.find(project => project.id === item.obra_id)?.codigo || null, obra_nome: projects.find(project => project.id === item.obra_id)?.nome || null,
    frota_id: fleets.find(fleet => fleet.codigo === item.frota_codigo)?.id || null, prefixo_frota_id: fleets.find(fleet => fleet.codigo === item.frota_codigo)?.prefixo_frota_id || null, frota_prefixo: prefixes.find(prefix => prefix.id === fleets.find(fleet => fleet.codigo === item.frota_codigo)?.prefixo_frota_id)?.codigo || null, frota_numero: Number(fleets.find(fleet => fleet.codigo === item.frota_codigo)?.numero || 0) || null,
    prestador_terceiro: item.natureza_os === 'TERCEIRO' ? 'Fornecedor DEMO' : null, data_fechamento: item.status === 'FINALIZADA' ? item.data_abertura : null, observacoes: 'Registro fictício da DEMO', created_at: timestampAt(item.data_abertura), updated_at: timestampAt(item.data_abertura),
    funcionarios: item.horas.map((hour, employeeIndex) => ({ id: `demo-link-${index}-${employeeIndex}`, nome: hour.funcionario, matricula: null, cargo: null, status: 'ATIVO' as const })),
    servicos: item.total_mao_obra_interna + item.total_servicos_terceiros > 0 ? [{ id: `demo-servico-${index + 1}`, ordem_servico_id: item.id, descricao: item.categoria_servico ? `Serviço ${item.categoria_servico}` : 'Serviço demonstrativo', valor: item.total_mao_obra_interna + item.total_servicos_terceiros, classificacao_servico: item.classificacoes[0]?.classificacao as 'INTERNO' | 'TERCEIRO' | 'INDETERMINADO' || 'INDETERMINADO', classificacao_origem: 'LEGADO', categoria_gerencial: null, subcategoria_gerencial: null, execucoes: [], created_at: timestampAt(item.data_abertura), updated_at: timestampAt(item.data_abertura) }] : [],
    produtos: item.total_produtos > 0 ? [{ id: `demo-produto-${index + 1}`, ordem_servico_id: item.id, descricao: 'Material fictício DEMO', quantidade: 1, unidade: 'UN', valor_unitario: item.total_produtos, valor_total: item.total_produtos, valor_total_original: null, created_at: timestampAt(item.data_abertura), updated_at: timestampAt(item.data_abertura) }] : [],
  }))
  return {
    version: 2,
    projects: projects.map(item => ({ ...item })),
    employees: employees.map(item => ({ ...item })),
    fleets: fleets.map(item => ({ ...item })),
    prefixes: prefixes.map(item => ({ ...item })),
    users: users.map(item => ({ ...item })),
    orders: allOrders.map(item => ({ ...item, classificacoes: item.classificacoes.map(value => ({ ...value })), horas: item.horas.map(value => ({ ...value })) })),
    serviceOrders,
    imports: [],
    accounting: accountingState,
    fuel: fuelState,
    lotations: lotationState,
    naturezaConfirmations: [],
  }
}
