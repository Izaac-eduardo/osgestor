export type ExecutionRecord = { inicio: string | null; fim: string | null; funcionario: string | null };
export function normalizeExecutions(records: ExecutionRecord[] = []) {
  return records.map(record => {
    const start = record.inicio ? new Date(record.inicio.replace(' ', 'T')) : null;
    const end = record.fim ? new Date(record.fim.replace(' ', 'T')) : null;
    const valid = Boolean(start && end && Number.isFinite(start.getTime()) && Number.isFinite(end.getTime()) && end > start);
    const minutes = valid ? Math.round((end!.getTime() - start!.getTime()) / 60000) : null;
    return { ...record, duracao_minutos: minutes, status_horario: valid ? 'VALIDO' : !record.inicio || !record.fim ? 'INCOMPLETO' : 'INCONSISTENTE' };
  });
}
