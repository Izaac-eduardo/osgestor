const safeText = (value: unknown) =>
  String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7E]/g, '?')

export function csvExport(filename: string, rows: unknown[][]) {
  const content = `\uFEFF${rows.map(row => row.map(value => `"${String(value ?? '').replace(/"/g, '""')}"`).join(';')).join('\r\n')}`
  return {
    data: new Blob([content], { type: 'text/csv;charset=utf-8' }),
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="${filename}"`,
    },
  }
}

export function pdfExport(filename: string, lines: string[]) {
  const normalizedLines = lines.flatMap(line => {
    const text = safeText(line)
    return text.match(/.{1,90}/g) || ['']
  })
  const truncated = normalizedLines.length > 50
  const normalized = truncated
    ? [...normalizedLines.slice(0, 49), 'Conteudo truncado: exporte CSV para o relatorio completo.']
    : normalizedLines
  const stream = `BT\n/F1 9 Tf\n40 800 Td\n14 TL\n${normalized.map(line => `(${line.replace(/[\\()]/g, '\\$&')}) Tj\nT*`).join('\n')}\nET`
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
  ]
  let document = '%PDF-1.4\n'
  const offsets = [0]
  objects.forEach((object, index) => {
    offsets.push(document.length)
    document += `${index + 1} 0 obj\n${object}\nendobj\n`
  })
  const xrefOffset = document.length
  document += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  for (const offset of offsets.slice(1)) document += `${String(offset).padStart(10, '0')} 00000 n \n`
  document += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`
  return {
    data: new Blob([document], { type: 'application/pdf' }),
    headers: {
      'content-type': 'application/pdf',
      'content-disposition': `attachment; filename="${filename}"`,
    },
  }
}
