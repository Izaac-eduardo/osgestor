import * as XLSX from 'xlsx';
import { pool } from '../config/database.js';
import { normalizeFleetCode } from '../utils/frotas.js';
import { normalizeSearchText } from '../utils/text.js';
import { listExternalFleetIdentifiers, normalizeExternalFleetIdentifier, POLIFROTA_ORIGIN, POLI_ORIGIN, VEGA_ORIGIN, type ExternalFleetIdentifier } from '../services/frota-identificadores.service.js';
import { buildOsUpdateDiff, loadExistingOs, loadExistingOsUsing } from '../services/sincronizacao-os.service.js';
import type { OsUpdateDiff } from '../services/sincronizacao-os.service.js';
import { findValidNaturezaConfirmation } from '../services/natureza-confirmacoes.service.js';
import type { ClassificacaoOrigem, ClassificacaoServico } from '../types/servicos-os.js';
import {
  buildExecutionContentHash,
  buildExecutionContextFingerprint,
  buildItemContentHash,
  buildItemContextFingerprint,
  buildPoliImport,
  type PoliImport,
} from './poli-canonical.js';
import { resolvePoliItemCategory, type PoliItemCategoryResolution } from '../services/poli-item-categorization.service.js';
import { fleetCodesEquivalent } from '../services/frota-resolver.service.js';

export type PreviewStatus = 'PRONTA' | 'REQUER_REVISAO' | 'JA_CADASTRADA' | 'ATUALIZACAO_DISPONIVEL' | 'SEM_ALTERACOES' | 'NOVA' | 'ERRO';
export type Natureza = 'INTERNA' | 'MATERIAL' | 'TERCEIRO';
export type StatusOrigem = 'AUTOMATICO' | 'MANUAL';
export interface ParsedItem { codigo?: string; codigo_poli?: string; descricao: string; quantidade: number; valorUnitario: number; desconto?: number; total: number; unidade: string; tipo: 'SERVICO' | 'PRODUTO'; tecnicoOriginal?: string; tecnicoCodigoOriginal?: string; funcionarioId?: string; classificacao_servico?: ClassificacaoServico; classificacao_servico_original?: ClassificacaoServico; classificacao_origem?: ClassificacaoOrigem; categoria_gerencial?: string | null; subcategoria_gerencial?: string | null; origem_classificacao?: string; origemLinha?: number; sequenciaImportacao?: number; fingerprintContexto?: string; hashConteudo?: string; }
export interface ParsedExecucao { funcionarioOriginal: string; inicio: string; fim: string | null; funcionarioId?: string; serviceItemIndex?: number; origemLinha?: number; sequenciaImportacao?: number; servicoSequenciaImportacao?: number; fingerprintContexto?: string; hashConteudo?: string; }
export interface ParsedExecucaoInconsistencia { tipo: 'INCOMPLETA' | 'ORFA' | 'AMBIGUA'; textoOriginal: string; funcionarioOriginal?: string; funcionarioCodigoOriginal?: string; inicio?: string; fim?: string; serviceItemIndex?: number; origemLinha?: number; motivo: string; }
export interface ManualResolution { campo:'frotaId'|'obraId'; valorOrigem:string|null; identificadorOriginal:string|null; valorSelecionado:string; arquivoOrigem:string; importacaoId:string; numeroOs:number; decisao:'APROVAR'; decididoEm:string; decididoPor:string|null; }
export interface ParsedOs { numeroOs:number; data:string; dataFechamento?:string|null; cliente:string|null; frotaOriginal:string|null; frotaId?:string; frotaAliasOrigem?:string|null; parecerOriginal:string|null; obraId?:string; funcionarioAbertura:string|null; funcionarioAberturaCodigo?:string|null; funcionarioAberturaNome?:string|null; problema:string|null; natureza?:Natureza; categoriaServico?:string|null; status?:string; statusOriginal:string|null; statusOrigem:StatusOrigem|null; prestadorTerceiro?:string; itens:ParsedItem[]; execucoes:ParsedExecucao[]; inconsistenciasExecucao?:ParsedExecucaoInconsistencia[]; totalOrigem?:number; statusPreview:PreviewStatus; pendencias:string[]; origem:string; importacaoId?:string; manualResolucoes?:ManualResolution[]; diff?:OsUpdateDiff; confirmacaoNatureza?: { id:string; estado:'ATIVA'; confirmadoEm:string; reutilizada:true }; }
const norm=normalizeSearchText;
const num=(v:unknown)=>{if(typeof v==='number')return Number.isFinite(v)?v:0;const n=Number(String(v??'').trim().replace(/\./g,'').replace(',','.'));return Number.isFinite(n)?n:0};
const dateOnly=(v:unknown)=>{if(typeof v==='number'&&Number.isFinite(v)){const parsed=XLSX.SSF.parse_date_code(v);if(parsed)return `${String(parsed.y).padStart(4,'0')}-${String(parsed.m).padStart(2,'0')}-${String(parsed.d).padStart(2,'0')}`;}const value=String(v??'').trim();const m=/(\d{2})\/(\d{2})\/(\d{4})/.exec(value);if(m)return `${m[3]}-${m[2]}-${m[1]}`;const iso=/^(\d{4})-(\d{2})-(\d{2})(?:T|$)/.exec(value);return iso?`${iso[1]}-${iso[2]}-${iso[3]}`:value};
const localDateTime=(d:string,t:string)=>{const m=/(\d{2})\/(\d{2})\/(\d{4})/.exec(d);return m?`${m[3]}-${m[2]}-${m[1]}T${t}:00`:d+'T'+t+':00'};
type VegaAnnotation = { kind: 'PROBLEMA' | 'PARECER'; value: string };
const annotationFromRow=(row:unknown[]):VegaAnnotation|undefined=>{
  const cells=row.map((value,index)=>({index,text:String(value??'').replace(/\s+/g,' ').trim()})).filter(value=>value.text);
  const match=cells.find(value=>/^(?:PROBLEMA|PARECER(?:\s+TECNICO)?(?:\.\.\.)?)\s*:/i.test(norm(value.text)));
  if(!match)return undefined;
  // A different column is allowed, but item rows must not be treated as annotations.
  if(match.index!==0 && ((row[3]!==null&&row[3]!==undefined&&String(row[3]).trim()!=='') || (row[5]!==null&&row[5]!==undefined&&String(row[5]).trim()!=='') || num(row[0])>0))return undefined;
  const separator=match.text.indexOf(':');
  return { kind: /^PROBLEMA\s*:/i.test(norm(match.text))?'PROBLEMA':'PARECER', value: match.text.slice(separator+1).trim() };
};
export const normalizePlate=(v:unknown)=>norm(v).replace(/[\s-]/g,'');
export const normalizeModel=(v:unknown)=>norm(v).replace(/[\s-]/g,'');
export function matchObraId(obraText:string|null,obras:Array<{id:string;codigo:string;nome:string}>){const key=norm(obraText);if(!key)return undefined;const matches=obras.filter(x=>norm(x.codigo)===key||norm(x.nome)===key);return matches.length===1?matches[0]!.id:undefined;}
export function isMensalidadePedagio(description:string):boolean { return norm(description)==='MENSALIDADE PEDAGIO'; }
export function isPassagemPedagio(description:string):boolean { return norm(description)==='PASSAGEM PEDAGIO'; }
export function classifyNatureza(problem:string|null, _technician:string|null, text:string, hasService=false, hasProducts=false, status?:string, hasExecutions=false, serviceTechnicians:string[]=[]):Natureza|undefined { const p=norm(problem); const normalizedText=norm(text); if(!hasProducts&&!hasService&&!hasExecutions&&norm(status)==='FINALIZADA'&&/^(?:RETIRAR|RETIRADA|MATERIAL)\b/.test(p)) return 'MATERIAL'; if(hasProducts&&!hasService&&/^RETIRAR\b/.test(p)) return 'MATERIAL'; if(norm(status)==='FINALIZADA'&&hasProducts&&!hasService&&!hasExecutions) return 'MATERIAL'; if(hasService&&normalizedText.includes('MENSALIDADE PEDAGIO')) return 'TERCEIRO'; if(serviceTechnicians.some((value)=>norm(value)==='IZAAC EDUARDO')||/\bTERCEIRO(S)?\b/.test(normalizedText)) return 'TERCEIRO'; return problem||text?'INTERNA':undefined; }
export function isRastreamentoDeFrota(description:string):boolean { return norm(description)==='RASTREAMENTO DE FROTA'; }
const preventiveReviewPattern = /\b(?:PREVENTIVA|PERIODICA)\b|\d+(?:[.,]\s*\d+|\s+\d+)*\s*(?:KM|KMS|H|HR|HRS|HORA|HORAS|HORIMETRO)\b/;
export function isPreventiveReviewService(description:string):boolean {
 const normalized=norm(description);
 return /^REVISAO\b/.test(normalized)&&preventiveReviewPattern.test(normalized);
}
export function mapStatus(v:unknown):string|undefined { const s=norm(v); if(s==='ABERTA')return 'ABERTA'; if(s==='FINALIZADA')return 'FINALIZADA'; if(s==='CANCELADA'||s==='CANCELADO'||s==='ENCERRADA POR CANCELAMENTO'||s==='NAO FATURAR NESSE CADASTRO')return 'CANCELADA'; if(/^ENCERRADA|^FECHADA/.test(s))return 'FINALIZADA'; return undefined; }
export function resolveManualStatus(item: ParsedOs, status: string): boolean {
  const pending = item.pendencias.some(value => value.startsWith('STATUS_PENDENTE'));
  if (!pending || item.status === status) return false;
  item.status = status;
  item.statusOrigem = 'MANUAL';
  item.pendencias = item.pendencias.filter(value => !value.startsWith('STATUS_PENDENTE'));
  return true;
}
const ocorrencias = 'ocorr' + String.fromCharCode(234) + 'ncia';
export function addPending(pendencias:string[],code:string){if(code==='FORNECEDOR_PENDENTE')return;const index=pendencias.findIndex(x=>x===code||x.startsWith(`${code} (`));if(index<0){pendencias.push(code);return}const match=new RegExp(`\\((\\d+) ${ocorrencias}s?\\)$`).exec(pendencias[index]!);const count=(match?Number(match[1]):1)+1;pendencias[index]=`${code} (${count} ${ocorrencias}${count===1?'':'s'})`;}
export function findFleetId(original:string|null,fleets:Array<{id:string;codigo:string;placa:string|null}>){if(!original)return undefined;const key=normalizeFleetCode(original);const matches=fleets.filter(x=>fleetCodesEquivalent(original,x.codigo)||normalizeFleetCode(x.placa??'')===key);return matches.length===1?matches[0]!.id:undefined;}
export function findFleetIdWithAliases(original:string|null,fleets:Array<{id:string;codigo:string;placa:string|null}>,aliases:ExternalFleetIdentifier[],origem=POLIFROTA_ORIGIN){
 if(!original)return undefined;
 const directKey=normalizeFleetCode(original),externalKey=normalizeExternalFleetIdentifier(original);
 const candidates=new Set<string>();
 for(const fleet of fleets) if(fleetCodesEquivalent(original,fleet.codigo)||normalizeFleetCode(fleet.placa??'')===directKey)candidates.add(fleet.id);
 for(const alias of aliases) if(alias.origem===origem&&alias.identificador_normalizado===externalKey)candidates.add(alias.frota_id);
 return candidates.size===1?[...candidates][0]:undefined;
}
type FleetMatchCandidate = { id:string; aliasOrigin?:string };
type FleetForMatching = { id:string; codigo:string; placa:string|null; status?:string };
const isActiveFleet = (fleet:FleetForMatching) => fleet.status === undefined || fleet.status === 'ATIVO';
export function findFleetMatchWithAliasPrecedence(original:string|null,fleets:FleetForMatching[],aliases:ExternalFleetIdentifier[],origins=[VEGA_ORIGIN,POLIFROTA_ORIGIN]):FleetMatchCandidate|undefined{
 if(!original)return undefined;
 const directKey=normalizeFleetCode(original),externalKey=normalizeExternalFleetIdentifier(original);
 const direct=new Set<string>();
 const activeFleetIds=new Set(fleets.filter(isActiveFleet).map(fleet=>fleet.id));
 for(const fleet of fleets) if(isActiveFleet(fleet)&&(fleetCodesEquivalent(original, fleet.codigo)||normalizeFleetCode(fleet.placa??'')===directKey))direct.add(fleet.id);
 const matches=origins.flatMap(origem=>aliases.filter(alias=>alias.origem===origem&&alias.identificador_normalizado===externalKey));
 if(matches.some(alias=>!activeFleetIds.has(alias.frota_id)))return undefined;
 const candidates=new Set([...direct,...matches.map(alias=>alias.frota_id)]);
 if(candidates.size>1)return undefined;
 if(candidates.size===1)return { id:[...candidates][0]!, aliasOrigin:matches[0]?.origem };
 return direct.size===1?{ id:[...direct][0]! }:undefined;
}
export function findFleetIdWithAliasPrecedence(original:string|null,fleets:FleetForMatching[],aliases:ExternalFleetIdentifier[],origins=[VEGA_ORIGIN,POLIFROTA_ORIGIN]){
 return findFleetMatchWithAliasPrecedence(original,fleets,aliases,origins)?.id;
}
export function compatibleFleetAliasOrigins(origemSistema?:string):string[]{
 if(origemSistema===POLI_ORIGIN)return [POLI_ORIGIN,POLIFROTA_ORIGIN];
 if(origemSistema===VEGA_ORIGIN)return [VEGA_ORIGIN];
 if(origemSistema===POLIFROTA_ORIGIN)return [POLIFROTA_ORIGIN];
 return [VEGA_ORIGIN,POLIFROTA_ORIGIN];
}
export function productUnit(description:string){ return /^OLEO(\s|$)/i.test(norm(description))?'L':'UN'; }
const serviceDescriptionRules = /^(?:FRETE|ALINHAR(?:\/BALANCEAR)?|ALINHAMENTO|BALANCEAMENTO|SOCORRO|MAO DE OBRA|MANUTENCAO|SERVICO|GUINCHO|SOLDA|BORRACHARIA|CHAVEIRO|AFERICAO|DESLOCAMENTO|INSTALACAO)\b/;
/**
 * A planilha não traz uma coluna de tipo. Sem execução ou regra explícita de
 * serviço, o item permanece produto; o catálogo gerencial não é sobrescrito.
 */
export function classifyItemType(description:string, hasExecution=false):'SERVICO'|'PRODUTO' {
  return hasExecution || isPreventiveReviewService(description) || isRastreamentoDeFrota(description) || isMensalidadePedagio(description) || isPassagemPedagio(description) || serviceDescriptionRules.test(norm(description)) ? 'SERVICO' : 'PRODUTO';
}
export const CODIGOS_SERVICOS_INTERNOS = new Set(['1919', '1916', '2654', '1902', '2257', '1943']);
const normalizeServiceCode = (value: unknown): string | undefined => {
  const code = String(value ?? '').trim();
  return /^\d+$/.test(code) ? code : undefined;
};
export function classifyImportedService(code: unknown): Pick<ParsedItem, 'classificacao_servico' | 'classificacao_origem'> {
  const normalizedCode = normalizeServiceCode(code);
  if (!normalizedCode) return { classificacao_servico: 'INDETERMINADO', classificacao_origem: 'IMPORTACAO' };
  return {
    classificacao_servico: CODIGOS_SERVICOS_INTERNOS.has(normalizedCode) ? 'INTERNO' : 'TERCEIRO',
    classificacao_origem: 'IMPORTACAO',
  };
}
export function classifyImportedServiceForDescription(description:string, code:unknown): Pick<ParsedItem, 'classificacao_servico' | 'classificacao_origem'> {
 return isPreventiveReviewService(description) ? { classificacao_servico: 'TERCEIRO', classificacao_origem: 'IMPORTACAO' } : classifyImportedService(code);
}
export function classifyPoliItem(item: Pick<ParsedItem, 'codigo_poli' | 'codigo' | 'tipo'>): PoliItemCategoryResolution { return resolvePoliItemCategory(item); }
export function importedServiceOrigin(item: Pick<ParsedItem, 'classificacao_servico' | 'classificacao_servico_original'>): 'IMPORTACAO' | 'REVISAO' {
  return item.classificacao_servico === (item.classificacao_servico_original ?? item.classificacao_servico) ? 'IMPORTACAO' : 'REVISAO';
}
export function naturezaExclusivaDosServicos(items: Pick<ParsedItem, 'tipo' | 'classificacao_servico'>[]): Natureza|undefined {
 const services=items.filter(item=>item.tipo==='SERVICO');
 if(!services.length||items.some(item=>item.tipo==='PRODUTO')) return undefined;
 if(services.every(item=>item.classificacao_servico==='TERCEIRO')) return 'TERCEIRO';
 if(services.every(item=>item.classificacao_servico==='INTERNO')) return 'INTERNA';
 return undefined;
}
export function refreshNaturezaFromServiceClassifications(item: Pick<ParsedOs, 'itens'|'natureza'|'execucoes'>): void {
 const natureza=naturezaExclusivaDosServicos(item.itens);
 if(natureza==='TERCEIRO'&&item.execucoes.length) return;
 if(natureza) item.natureza=natureza;
}
export function unresolvedServiceCount(items: ParsedItem[]): number {
  return items.filter(item => item.tipo === 'SERVICO' && item.classificacao_servico === 'INDETERMINADO').length;
}
export function validateServiceClassificationsForConfirmation(items: ParsedItem[]): void {
  const invalid = items.find(item => item.tipo === 'SERVICO' && (!['INTERNO', 'TERCEIRO'].includes(item.classificacao_servico ?? '') || !item.classificacao_servico));
  if (invalid) throw new Error(`Serviço sem classificação resolvida: ${invalid.descricao}.`);
}
export function refreshServiceClassificationPending(pendencias: string[], items: ParsedItem[]): void {
  for (let index = pendencias.length - 1; index >= 0; index--) {
    if (pendencias[index]!.startsWith('CLASSIFICACAO_SERVICO_PENDENTE')) pendencias.splice(index, 1);
  }
  const count = unresolvedServiceCount(items);
  if (count > 0) addPending(pendencias, `CLASSIFICACAO_SERVICO_PENDENTE (${count} servico${count === 1 ? '' : 's'})`);
}
const categoryRules:Array<[RegExp,string]>= [[/^MAO DE OBRA (?:LAVADOR|LAVAGEM)\b/,'LAVAGEM'],[/^MAO DE OBRA SOLDADOR\b/,'SOLDAGEM'],[/^MAO DE OBRA MECANICO\b/,'MECANICA'],[/^MAO DE OBRA FUNILEIRO\b/,'FUNILARIA'],[/^(?:SERVICO|SERVIÇO) BORRACHARIA\b/,'BORRACHARIA'],[/^MAO DE OBRA LUBRIFIC(?:ADOR|AR)\b/,'LUBRIFICACAO']]; export function classifyCategory(descriptions:string[]){const categories=descriptions.map(d=>{const s=norm(d);return categoryRules.find(([pattern])=>pattern.test(s))?.[1]});if(!categories.length||categories.some(value=>!value)||new Set(categories).size!==1)return null;return categories[0]!;}
export function classifyCategoryWithNatureza(descriptions:string[], natureza?:Natureza){
 const categories=descriptions.map(d=>{const s=norm(d);if(natureza==='TERCEIRO'&&/^MAO DE OBRA(?:\s*-\s*|\s+)ELETRICISTA\b/.test(s))return 'ELETRICA' as string;return undefined}).filter((x):x is string=>Boolean(x));
 return categories.length&&new Set(categories).size===1?categories[0]!:null;
}
export interface VegaLayout { clienteColumn:number; veiculoColumn:number; placaColumn:number; launcherCodeColumn:number; launcherNameColumn:number; technicianCodeColumn:number; technicianNameColumn:number; quantityColumn:number; unitValueColumn:number; discountColumn:number; totalColumn:number; fechamentoColumn?:number; }
const textAt=(row:unknown[],column:number)=>String(row[column]??'').trim();
const headerColumn=(rows:unknown[][],label:string)=>{const expected=norm(label);for(const row of rows){const column=row.findIndex(value=>norm(value)===expected);if(column>=0)return column;}return undefined;};
const headerColumnStarting=(rows:unknown[][],label:string)=>{const expected=norm(label);for(const row of rows){const column=row.findIndex(value=>norm(value).startsWith(expected));if(column>=0)return column;}return undefined;};
export const detectVegaLayout=(rows:unknown[][]):VegaLayout=>{const launcher=headerColumn(rows,'FUNCIONARIO ABRIU O.S.'),technician=headerColumn(rows,'TECNICO/OPERADOR'),client=headerColumn(rows,'CLIENTE'),vehicle=headerColumn(rows,'VEICULO'),plate=headerColumn(rows,'PLACA'),quantity=headerColumn(rows,'QTDE'),unitValue=headerColumnStarting(rows,'VLR. UNIT.'),discount=headerColumnStarting(rows,'DES'),total=headerColumnStarting(rows,'TOTAL ITEM'),fechamento=headerColumn(rows,'DATA FECHAMENTO')??headerColumn(rows,'DATA DE FECHAMENTO')??headerColumn(rows,'DATA ENCERRAMENTO')??headerColumn(rows,'DATA DE ENCERRAMENTO')??headerColumn(rows,'FECHAMENTO');return {clienteColumn:client===undefined?16:client+4,veiculoColumn:vehicle??29,placaColumn:plate??30,launcherCodeColumn:launcher===undefined?34:launcher+2,launcherNameColumn:launcher===undefined?36:launcher+4,technicianCodeColumn:technician===undefined?24:technician+2,technicianNameColumn:technician===undefined?26:technician+4,quantityColumn:quantity??30,unitValueColumn:unitValue??32,discountColumn:discount??37,totalColumn:total??38,fechamentoColumn:fechamento};};
const executionTextFromRow=(row:unknown[])=>row.map(value=>String(value??'').replace(/\s+/g,' ').trim()).find(value=>/INICIO EM \d{2}\/\d{2}\/\d{4} \d{2}:\d{2}/.test(norm(value)))??'';
const executionFromText=(text:string)=>{const complete=/Inicio em (\d{2}\/\d{2}\/\d{4}) (\d{2}:\d{2}) Termino em (\d{2}\/\d{2}\/\d{4}) (\d{2}:\d{2})/i.exec(norm(text));if(complete)return {inicio:localDateTime(complete[1]!,complete[2]!),fim:localDateTime(complete[3]!,complete[4]!)};const start=/Inicio em (\d{2}\/\d{2}\/\d{4}) (\d{2}:\d{2})/i.exec(norm(text));return start?{inicio:localDateTime(start[1]!,start[2]!),fim:undefined}:undefined;};
const isOsRow=(row:unknown[])=>num(row[0])>0&&textAt(row,6)!=='';
export interface PoliParserOptions {
  resolveDatabase?: boolean;
  origemSistema?: string;
}

export function isInformationalExecutionPending(value: string): boolean {
  return value.startsWith('EXECUCAO_INCOMPLETA');
}

export function hasBlockingPoliPending(item: Pick<ParsedOs, 'pendencias'>): boolean {
  return item.pendencias.some(value => !isInformationalExecutionPending(value));
}

export function refreshPoliPreviewStatus(item: ParsedOs): void {
  if (item.statusPreview === 'JA_CADASTRADA') return;
  item.statusPreview = hasBlockingPoliPending(item) ? 'REQUER_REVISAO' : 'PRONTA';
}

export function parsePoliOs(buffer:Buffer,filename:string,importMetadata: PoliImport = buildPoliImport(buffer, filename), options: PoliParserOptions = {}):ParsedOs[]{
  const wb=XLSX.read(buffer,{type:'buffer',cellDates:false,raw:true}),out:ParsedOs[]=[];
 for(const sn of wb.SheetNames){const sheet=wb.Sheets[sn]!,rows=XLSX.utils.sheet_to_json(sheet,{header:1,raw:true,defval:null}) as unknown[][],layout=detectVegaLayout(rows);let o:ParsedOs|null=null,last:ParsedItem|undefined;
  for(let rowIndex=0;rowIndex<rows.length;rowIndex++){const row=rows[rowIndex]!;if(isOsRow(row)){if(o)out.push(o);const launcherCode=textAt(row,layout.launcherCodeColumn)||null,launcherName=textAt(row,layout.launcherNameColumn)||null,fechamento=layout.fechamentoColumn===undefined?undefined:(dateOnly(row[layout.fechamentoColumn])||null);o={numeroOs:num(row[0]),data:dateOnly(row[6]),dataFechamento:fechamento,cliente:textAt(row,layout.clienteColumn)||null,frotaOriginal:textAt(row,layout.placaColumn)||textAt(row,layout.veiculoColumn)||null,parecerOriginal:null,funcionarioAbertura:launcherCode,funcionarioAberturaCodigo:launcherCode,funcionarioAberturaNome:launcherName,problema:null,status:undefined,statusOriginal:null,statusOrigem:null,itens:[],execucoes:[],statusPreview:'REQUER_REVISAO',pendencias:[],origem:filename};last=undefined;continue}if(!o)continue;
   const statusOriginal=String(row[8]??'');if(statusOriginal.trim()){o.statusOriginal=statusOriginal.trim();const mappedStatus=mapStatus(statusOriginal);o.status=mappedStatus;o.statusOrigem=mappedStatus?'AUTOMATICO':null;}
   const description=textAt(row,5),code=textAt(row,3),executionText=executionTextFromRow(row),parsedExecution=executionFromText(executionText),hasExecution=Boolean(executionText);let currentServiceIndex=o.itens.length-1;
   if(description){const technicianName=textAt(row,layout.technicianNameColumn)||undefined,technicianCode=technicianName?textAt(row,layout.technicianCodeColumn)||undefined:undefined,tipo=classifyItemType(description,hasExecution),classification=tipo==='SERVICO'?classifyImportedServiceForDescription(description,code):undefined;const managerCategory=classifyPoliItem({ codigo_poli: code||undefined, tipo });const sequenciaImportacao=o.itens.length+1;last={codigo:code||undefined,codigo_poli:code||undefined,descricao:description,quantidade:num(row[layout.quantityColumn])||1,valorUnitario:num(row[layout.unitValueColumn]),desconto:num(row[layout.discountColumn]),total:num(row[layout.totalColumn]),unidade:tipo==='SERVICO'?'UN':productUnit(description),tipo,tecnicoOriginal:technicianName,tecnicoCodigoOriginal:technicianCode,origemLinha:rowIndex+1,sequenciaImportacao,...classification,classificacao_servico_original:classification?.classificacao_servico,categoria_gerencial:managerCategory.categoria_gerencial,subcategoria_gerencial:managerCategory.subcategoria_gerencial,origem_classificacao:managerCategory.origem_classificacao};last.fingerprintContexto=buildItemContextFingerprint(importMetadata,o.numeroOs,tipo,sequenciaImportacao);last.hashConteudo=buildItemContentHash(last);o.itens.push(last);currentServiceIndex=o.itens.length-1;}
   if(parsedExecution&&last?.tipo==='SERVICO'){
    const currentTechnician=textAt(row,layout.technicianNameColumn)||'';
    const technicianName=currentTechnician||(parsedExecution.fim&&!description?last.tecnicoOriginal||'':'');
    const technicianCode=textAt(row,layout.technicianCodeColumn)||undefined;
    const serviceItemIndex=currentServiceIndex;
    if(parsedExecution.fim&&technicianName&&norm(technicianName)!=='IZAAC EDUARDO'){
      const classification=classifyImportedService(last.codigo); last.classificacao_servico=classification.classificacao_servico; last.classificacao_servico_original=classification.classificacao_servico; last.classificacao_origem=classification.classificacao_origem;
      const sequenciaImportacao=o.execucoes.length+1; const servicoSequenciaImportacao=last.sequenciaImportacao ?? serviceItemIndex+1;
      const execution:ParsedExecucao={funcionarioOriginal:technicianName,inicio:parsedExecution.inicio,fim:parsedExecution.fim,serviceItemIndex,origemLinha:rowIndex+1,sequenciaImportacao,servicoSequenciaImportacao}; execution.fingerprintContexto=buildExecutionContextFingerprint(importMetadata,o.numeroOs,sequenciaImportacao,servicoSequenciaImportacao); execution.hashConteudo=buildExecutionContentHash(execution); o.execucoes.push(execution);
    } else if(!parsedExecution.fim&&technicianName&&norm(technicianName)!=='IZAAC EDUARDO'){
      const sequenciaImportacao=o.execucoes.length+1; const servicoSequenciaImportacao=last.sequenciaImportacao ?? serviceItemIndex+1;
      const execution:ParsedExecucao={funcionarioOriginal:technicianName,inicio:parsedExecution.inicio,fim:null,serviceItemIndex,origemLinha:rowIndex+1,sequenciaImportacao,servicoSequenciaImportacao}; execution.fingerprintContexto=buildExecutionContextFingerprint(importMetadata,o.numeroOs,sequenciaImportacao,servicoSequenciaImportacao); execution.hashConteudo=buildExecutionContentHash(execution); o.execucoes.push(execution);
      o.inconsistenciasExecucao??=[]; o.inconsistenciasExecucao.push({tipo:'INCOMPLETA',textoOriginal:executionText,funcionarioOriginal:technicianName,funcionarioCodigoOriginal:technicianCode,inicio:parsedExecution.inicio,serviceItemIndex,origemLinha:rowIndex+1,motivo:'Horário de execução sem término; duração desconhecida.'}); addPending(o.pendencias,'EXECUCAO_INCOMPLETA');
    } else { o.inconsistenciasExecucao??=[]; o.inconsistenciasExecucao.push({tipo:parsedExecution.fim?'ORFA':'INCOMPLETA',textoOriginal:executionText,funcionarioOriginal:technicianName||undefined,funcionarioCodigoOriginal:technicianCode,inicio:parsedExecution.inicio,fim:parsedExecution.fim,serviceItemIndex,origemLinha:rowIndex+1,motivo:parsedExecution.fim?'Executor sem identificação suficiente para associação.':'Horário de execução sem término; duração desconhecida.'}); addPending(o.pendencias,parsedExecution.fim?'EXECUCAO_ORFA':'EXECUCAO_INCOMPLETA'); }
   }
   const annotation=annotationFromRow(row);if(annotation?.kind==='PROBLEMA'){const problem=annotation.value;if(!/^\d{2}\/\d{2}\/\d{4}(?:\s+\d{2}:\d{2})+(?:\s+\d{2}\/\d{2}\/\d{4}(?:\s+\d{2}:\d{2})+)?$/.test(problem))o.problema=o.problema?o.problema+'\n'+problem:problem;}else if(annotation?.kind==='PARECER')o.parecerOriginal=annotation.value;if(/^TOTAL ORDEM/i.test(norm(row.map(value=>String(value??'')).join(' '))))o.totalOrigem=num(row[layout.totalColumn]);
  }if(o)out.push(o);
 }
 for(const item of out){item.categoriaServico=classifyCategory(item.itens.filter(x=>x.tipo==='SERVICO').map(x=>x.descricao));item.natureza=item.itens.some(x=>x.tipo==='SERVICO'&&isRastreamentoDeFrota(x.descricao))?'TERCEIRO':classifyNatureza(item.problema,item.execucoes[0]?.funcionarioOriginal??null,item.itens.map(x=>x.descricao).join(' '),item.itens.some(x=>x.tipo==='SERVICO'),item.itens.some(x=>x.tipo==='PRODUTO'),item.status,item.execucoes.length>0,item.itens.filter(x=>x.tipo==='SERVICO').map(x=>x.tecnicoOriginal??''));refreshNaturezaFromServiceClassifications(item);const electricianCategory=classifyCategoryWithNatureza(item.itens.filter(x=>x.tipo==='SERVICO').map(x=>x.descricao),item.natureza);if(electricianCategory==='ELETRICA')item.categoriaServico=electricianCategory;}return out;
}
export async function matchPreview(items:ParsedOs[], options: PoliParserOptions & { readOnly?: boolean } = {}){
 let fleets:{id:string;codigo:string;placa:string|null;status:string}[]=[];
 try{fleets=(await pool.query<{id:string;codigo:string;placa:string|null;status:string}>('SELECT id,codigo,placa,status FROM frotas')).rows;}catch{}
 let externalFleetIdentifiers:ExternalFleetIdentifier[]=[];
 const aliasOrigins = compatibleFleetAliasOrigins(options.origemSistema);
 try {
  externalFleetIdentifiers=(await Promise.all(aliasOrigins.map(origem=>listExternalFleetIdentifiers(origem)))).flat();
 }catch{}
 const obras=(await pool.query<{id:string;codigo:string;nome:string}>("SELECT id,codigo,nome FROM obras WHERE status='ATIVA'")).rows;
 let employees:{id:string;nome:string}[]=[];
 try{employees=(await pool.query<{id:string;nome:string}>('SELECT id,nome FROM funcionarios')).rows;}catch{}
 for(const o of items){
   o.pendencias=[];
   if(o.inconsistenciasExecucao?.length) for(const inconsistency of o.inconsistenciasExecucao) addPending(o.pendencias, `EXECUCAO_${inconsistency.tipo}`);
  refreshServiceClassificationPending(o.pendencias,o.itens);
  if(!o.status)addPending(o.pendencias,'STATUS_PENDENTE');
  if(!o.frotaId){const fleetMatch=findFleetMatchWithAliasPrecedence(o.frotaOriginal,fleets,externalFleetIdentifiers,aliasOrigins);if(fleetMatch){o.frotaId=fleetMatch.id;o.frotaAliasOrigem=fleetMatch.aliasOrigin??null;}}
  if(!o.frotaId)addPending(o.pendencias,'FROTA_PENDENTE');
  if(!o.obraId)o.obraId=matchObraId(o.parecerOriginal,obras);
  if(!o.obraId)addPending(o.pendencias,'OBRA_PENDENTE');
  for(const e of o.execucoes){const h=employees.filter(x=>norm(x.nome)===norm(e.funcionarioOriginal));if(h.length===1)e.funcionarioId=e.funcionarioId??h[0]!.id;else addPending(o.pendencias,h.length?'FUNCIONARIO_AMBIGUO':'FUNCIONARIO_PENDENTE');}
  o.natureza=o.natureza??classifyNatureza(o.problema,o.execucoes[0]?.funcionarioOriginal??null,o.itens.map(x=>x.descricao).join(' '),o.itens.some(x=>x.tipo==='SERVICO'),o.itens.some(x=>x.tipo==='PRODUTO'),o.status,o.execucoes.length>0,o.itens.filter(x=>x.tipo==='SERVICO').map(x=>x.tecnicoOriginal??''));

  refreshNaturezaFromServiceClassifications(o);
  if (options.readOnly && !o.itens.length && o.status !== 'FINALIZADA'
      && /^(?:RETIRAR|RETIRADA|MATERIAL)\b/.test(norm(o.problema))) {
    o.natureza = undefined;
  }
  if(!o.natureza)addPending(o.pendencias,'NATUREZA_PENDENTE');
  if(!o.problema&&!o.itens.length)addPending(o.pendencias,'DADOS_INCOMPLETOS');
  if (options.resolveDatabase !== false) {
   try{const existing=options.readOnly?await loadExistingOsUsing(pool,o.numeroOs,{forUpdate:false}):await loadExistingOs(o.numeroOs);if(existing){o.obraId=existing.obraId??undefined;o.pendencias=o.pendencias.filter(value=>value!=='OBRA_PENDENTE');let diff=buildOsUpdateDiff(o,existing);const naturezaConfirmation=diff.divergencias.includes('NATUREZA_SEM_EVIDENCIA_FORTE')?await findValidNaturezaConfirmation(o,existing,options.origemSistema ?? 'POLI'):null;if(naturezaConfirmation){diff=buildOsUpdateDiff(o,existing,{naturezaConfirmada:true});o.confirmacaoNatureza={id:naturezaConfirmation.id,estado:'ATIVA',confirmadoEm:naturezaConfirmation.confirmadoEm,reutilizada:true};}o.diff=diff;const blockingPendencias=o.pendencias.filter(value=>!(value.startsWith('FROTA_PENDENTE')&&existing.frotaId)&&value!=='OBRA_PENDENTE'&&!isInformationalExecutionPending(value));o.statusPreview=blockingPendencias.length?'REQUER_REVISAO':o.diff.estado;}else o.statusPreview=hasBlockingPoliPending(o)?'REQUER_REVISAO':'PRONTA';}catch{o.statusPreview='REQUER_REVISAO';}
  }
 }
 return items;
}
