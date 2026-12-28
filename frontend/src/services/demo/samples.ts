import { demoDate } from './dates'

export type DemoSampleKind = 'os' | 'contabilidade' | 'polifrota'
export const demoLotationRows = () => [
  { linha: 2, frota: 'CT32', obra: 'Linha Norte DEMO', contexto: 'Equipe DEMO A' },
  { linha: 3, frota: 'MC06', obra: 'Patio Central DEMO - Equipe B', contexto: 'Equipe DEMO B' },
  { linha: 4, frota: 'VN14', obra: 'Patio Central DEMO', contexto: 'Equipe DEMO B' },
]

const sampleNames: Record<DemoSampleKind, string> = {
  os: 'ordens-demo-ficticias.csv',
  contabilidade: 'contabilidade-demo-ficticia.csv',
  polifrota: 'abastecimentos-demo-ficticios.csv',
}

export function getDemoSampleText(kind: DemoSampleKind): string {
  const today = demoDate()
  if (kind === 'os') {
    return [
      'numero_os;data_abertura;natureza_os;categoria_servico;status;frota;obra;problema;servico;valor_servico;produto;quantidade_produto;valor_unitario_produto',
      `9001;${today};INTERNA;MECANICA;ABERTA;CT32;OBR001;Revisão preventiva fictícia;Inspeção sintética;250.00;Filtro demonstrativo;1;45.00`,
      `9002;${today};TERCEIRO;ELETRICA;FINALIZADA;MC06;OBR002;Reparo elétrico fictício;Diagnóstico externo demonstrativo;480.00;;;;`,
    ].join('\n')
  }
  if (kind === 'contabilidade') {
    return [
      'data_conta;controle;produto;subcentro;valor_total;identificacao',
      `${today};DOC-DEMO-001;Peças fictícias;OBR001;225.50;CT32`,
      `${today};DOC-DEMO-002;Serviço terceirizado fictício;OBR002;480.00;MC06`,
      `${today};DOC-DEMO-003;Despesa compartilhada fictícia;FROTAS DIVERSAS;350.00;`,
      `${today};DOC-DEMO-003;Despesa compartilhada repetida fictícia;FROTAS DIVERSAS;350.00;`,
      `${today};DOC-DEMO-004;Combustível fictício não classificado;OBR001;95.00;CT32`,
      `${today};DOC-DEMO-005;ARLA 32 fictício;OBR001;64.00;CT32`,
    ].join('\n')
  }
  return [
    'identificador_externo;data_hora;produto;identificacao;obra_codigo;tipo_destinatario;litros;valor_total;km_hr;horimetro;bico;frentista',
    `POLI-DEMO-001;${today}T08:15:00;DIESEL S10;CT32;OBR001;FROTA;120;690.00;12500;;BICO-DEMO-01;Operador DEMO`,
    `POLI-DEMO-002;${today}T09:30:00;DIESEL S10;MC06;OBRA-NAO-MAPEADA;FROTA;85;489.60;;820;BICO-DEMO-01;Operador DEMO`,
  ].join('\n')
}

export function createDemoSampleFile(kind: DemoSampleKind): File {
  return new File([getDemoSampleText(kind)], sampleNames[kind], { type: 'text/csv' })
}

export function isDemoSample(kind: DemoSampleKind, name: string, content: string): boolean {
  return name === sampleNames[kind] && content === getDemoSampleText(kind)
}
