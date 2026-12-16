import type { Request, Response } from 'express';
import { listContabilidadePreviews, getContabilidadePreview, cancelContabilidadePreview, analisarContabilidade, ContabilidadeImportError, confirmarContabilidade, decidirDespesaCompartilhada, revisarDuplicidadeContabil, revisarDuplicidadesContabil, revisarItemContabil, atribuirFrotaContabilidade, getContabilidadeImport, listContabilidadeImports, listContabilidadeItems, updateContabilidadeItem, listContabilidadeHistory, getContabilidadeHistory } from '../services/contabilidade-import.service.js';
import { serializeContabilidadeError } from '../imports/contabilidade-error-response.js';
import { confirmarContabilidadeProntos } from '../services/contabilidade-import.service.js';
import { atribuirObraContabilidade } from '../services/contabilidade-import.service.js';

export async function assignWork(request: Request, response: Response): Promise<void> {
  try { response.json(await atribuirObraContabilidade(previewToken(request.params.id),request.body ?? {},request.authUser)); } catch(error){ sendError(response,error); }
}

export async function confirmReady(request: Request, response: Response): Promise<void> {
  try { response.json(await confirmarContabilidadeProntos(previewToken(request.params.id), request.authUser)); } catch (error) { sendError(response, error); }
}

const occurrenceSelector=(value:string|string[]|undefined):string|number=>{if(typeof value!=='string')throw new ContabilidadeImportError(400,'Identificador de ocorrência inválido.');if(/^aba-\d+-linha-\d+$/.test(value))return value;const line=Number(value);if(!Number.isInteger(line)||line<1)throw new ContabilidadeImportError(400,'linha_original inválida.');return line;};
export async function reviewItem(request: Request, response: Response): Promise<void> { try { const selector = occurrenceSelector(request.params.linhaOriginal); response.json(await revisarItemContabil(previewToken(request.params.id), selector, request.body ?? {}, request.authUser)); } catch (error) { sendError(response, error); } }

const previewToken = (value: string | string[] | undefined): string => { if (typeof value !== 'string' || !/^[0-9a-f]{64}$/i.test(value)) throw new ContabilidadeImportError(400, 'token de prévia inválido.'); return value; };

const sendError = (response: Response, error: unknown): void => { if (error instanceof ContabilidadeImportError) { const serialized = serializeContabilidadeError(error); response.status(serialized.status).json(serialized.body); return; } console.error('Erro interno na importação contábil.'); response.status(500).json({ code: 'INTERNAL_ERROR', message: 'Erro interno do servidor.' }); };
const id = (value: string | string[] | undefined): string => { if (typeof value !== 'string' || !/^[0-9a-f-]{36}$/i.test(value)) throw new ContabilidadeImportError(400, 'id inválido.'); return value; };

export async function analyze(request: Request, response: Response): Promise<void> { try { const file = (request as Request & { file?: { buffer: Buffer; originalname: string } }).file; if (!file) { response.status(400).json({ message: 'Envie um arquivo XLS ou XLSX no campo arquivo.' }); return; } response.status(200).json(await analisarContabilidade(file.buffer, file.originalname, { inicio: request.body?.periodo_inicio, fim: request.body?.periodo_fim }, request.authUser)); } catch (error) { sendError(response, error); } }
export async function confirm(request: Request, response: Response): Promise<void> { try { response.status(201).json(await confirmarContabilidade(previewToken(request.params.id), request.authUser)); } catch (error) { sendError(response, error); } }
export async function list(_request: Request, response: Response): Promise<void> { try { response.json(await listContabilidadeImports()); } catch (error) { sendError(response, error); } }
export async function listHistory(_request: Request, response: Response): Promise<void> { try { response.json(await listContabilidadeHistory()); } catch (error) { sendError(response, error); } }
const historyId = (value: string | string[] | undefined): string => { if (typeof value !== 'string' || !/^(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-f]{64})$/i.test(value)) throw new ContabilidadeImportError(400, 'id histórico inválido.'); return value; };
export async function getHistory(request: Request, response: Response): Promise<void> { try { response.json(await getContabilidadeHistory(historyId(request.params.id))); } catch (error) { sendError(response, error); } }
export async function get(request: Request, response: Response): Promise<void> { try { const importacaoId = id(request.params.id); response.json({ importacao: await getContabilidadeImport(importacaoId), itens: await listContabilidadeItems(importacaoId) }); } catch (error) { sendError(response, error); } }
export async function update(request: Request, response: Response): Promise<void> { try { response.json(await updateContabilidadeItem(id(request.params.itemId), request.body ?? {}, request.authUser)); } catch (error) { sendError(response, error); } }
export async function decideShared(request: Request, response: Response): Promise<void> { try { const line = occurrenceSelector(request.params.linhaOriginal); const decision = request.body?.decisao; if (!['APROVAR', 'DESCONSIDERAR', 'AGUARDAR'].includes(decision)) throw new ContabilidadeImportError(400, 'Decisão inválida.'); const frotaId = typeof request.body?.frota_id === 'string' ? request.body.frota_id : null; response.json(await decidirDespesaCompartilhada(previewToken(request.params.id), line, decision, frotaId, request.authUser)); } catch (error) { sendError(response, error); } }

export async function reviewDuplicate(request: Request, response: Response): Promise<void> { try { const line = occurrenceSelector(request.params.linhaOriginal); response.json(await revisarDuplicidadeContabil(previewToken(request.params.id), line, request.body?.decisao, typeof request.body?.frota_id === 'string' ? request.body.frota_id : null, request.authUser)); } catch (error) { sendError(response, error); } }

export async function reviewDuplicatesBulk(request: Request, response: Response): Promise<void> {
  try {
    const values = request.body?.identificadores_ocorrencia ?? request.body?.linhas_originais;
    if (!Array.isArray(values) || values.length === 0 || values.some((value: unknown) => typeof value === 'string' ? !/^aba-\d+-linha-\d+$/.test(value) : !Number.isInteger(value) || Number(value) < 1)) throw new ContabilidadeImportError(400, 'Informe identificadores de ocorrência válidos.');
    const selectors = values as Array<string | number>;
    response.json(await revisarDuplicidadesContabil(previewToken(request.params.id), [...new Set(selectors)], request.body?.decisao, request.authUser));
  } catch (error) { sendError(response, error); }
}

export async function assignFleet(request: Request, response: Response): Promise<void> {
  try {
    const lines = request.body?.identificadores_ocorrencia ?? request.body?.linhas_originais;
    if (!Array.isArray(lines) || lines.some((value: unknown) => typeof value === 'string' ? !/^aba-\d+-linha-\d+$/.test(value) : !Number.isInteger(value) || Number(value) < 1)) throw new ContabilidadeImportError(400, 'Informe identificadores de ocorrência ou linhas originais válidas.');
    if (typeof request.body?.frota_id !== 'string' || !request.body.frota_id) throw new ContabilidadeImportError(400, 'frota_id é obrigatório.');
    response.json(await atribuirFrotaContabilidade(previewToken(request.params.id), lines as Array<string | number>, request.body.frota_id, request.authUser));
  } catch (error) { sendError(response, error); }
}

export async function listPreviews(request: Request, response: Response): Promise<void> {
  try {
    if (!request.authUser) { response.status(401).json({ message: 'Autenticacao necessaria.' }); return; }
    response.json(await listContabilidadePreviews(request.authUser));
  } catch (error) { sendError(response, error); }
}

export async function getPreview(request: Request, response: Response): Promise<void> {
  try {
    if (!request.authUser) { response.status(401).json({ message: 'Autenticacao necessaria.' }); return; }
    response.json(await getContabilidadePreview(previewToken(request.params.id), request.authUser));
  } catch (error) { sendError(response, error); }
}

export async function cancelPreview(request: Request, response: Response): Promise<void> {
  try {
    response.json(await cancelContabilidadePreview(previewToken(request.params.id), request.authUser));
  } catch (error) { sendError(response, error); }
}
