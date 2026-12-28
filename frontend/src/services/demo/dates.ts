export function demoDate(daysAgo = 0): string {
  const date = new Date()
  date.setHours(12, 0, 0, 0)
  date.setDate(date.getDate() - daysAgo)
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function demoTimestamp(daysAgo = 0, hour = 10): string {
  return `${demoDate(daysAgo)}T${String(hour).padStart(2, '0')}:00:00.000Z`
}
