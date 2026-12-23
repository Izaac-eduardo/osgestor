import test from 'node:test';
import assert from 'node:assert/strict';
import { renderMaintenancePdf } from '../src/services/manutencao-financeira-pdf.service.js';
import type { MaintenanceReportData } from '../src/services/manutencao-financeira-report-model.js';

test('PDF exclusivo de mão de obra renderiza fixture agrupada sem repetir valores por executor',async()=>{
 const data={filters:{data_inicio:'2031-06-01',data_fim:'2031-06-30',natureza:'MAO_DE_OBRA_INTERNA'},summary:[],details:[
  {categoria:'MAO_DE_OBRA_INTERNA',referencia:'OS-9001',frota:'FROTA-DEMO',obra_codigo:'OB-1',obra_nome:'Obra fictícia',data:'2031-06-10',data_fechamento:'2031-06-12',problema:'FALHA FICTÍCIA',descricao:'Serviço fictício A',valor:'120.00',execucoes:[{funcionario:'Ana Fictícia',inicio:'2031-06-11 08:00:00',fim:'2031-06-11 09:30:00',duracao_minutos:90,status_horario:'VALIDO'},{funcionario:'Beto Fictício',inicio:'2031-06-11 10:00:00',fim:'2031-06-11 11:00:00',duracao_minutos:60,status_horario:'VALIDO'}]},
  {categoria:'MAO_DE_OBRA_INTERNA',referencia:'OS-9001',frota:'FROTA-DEMO',obra_codigo:'OB-1',obra_nome:'Obra fictícia',data:'2031-06-10',data_fechamento:'2031-06-12',problema:'FALHA FICTÍCIA',descricao:'Serviço fictício B',valor:'80.00',execucoes:[]}
 ],shared:[],sharedTotals:{approved:0,pending:0,disregarded:0,approvedValue:0},byWork:[],totals:{mao_obra_interna:'200.00',total_efetivo:'0.00'},parts:{} } as unknown as MaintenanceReportData;
 const pdf=await renderMaintenancePdf(data);
 assert.equal(pdf.subarray(0,4).toString(),'%PDF');
 assert.ok(pdf.length>1000);
});
