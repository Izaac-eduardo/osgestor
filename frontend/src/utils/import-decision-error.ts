type DecisionError = {
  response?: {
    data?: {
      message?: unknown
      bloqueios?: { mensagem?: unknown }[]
    }
  }
}

export function getImportDecisionErrorMessage(error: unknown, fallback: string): string {
  const data = (error as DecisionError | null)?.response?.data
  if (typeof data?.message === 'string' && data.message.trim()) return data.message
  const reasons = data?.bloqueios?.map(block => block.mensagem).filter((message): message is string => typeof message === 'string')
  if (reasons?.length) return reasons.join(' ')
  const status = (error as { response?: { status?: unknown } } | null)?.response?.status
  if (status === 502) return 'O servidor não conseguiu concluir a análise. A planilha pode ser incompatível ou exceder os limites seguros; verifique o arquivo e tente novamente.'
  if (typeof status === 'number' && status >= 500) return 'Ocorreu uma falha temporária no servidor durante a análise. Tente novamente ou use uma planilha menor.'
  return fallback
}
