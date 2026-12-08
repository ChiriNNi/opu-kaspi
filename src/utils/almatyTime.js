// Дата и время по Алматы для фото, которые проверяющий добавляет к уже отправленному отчёту:
// дата всегда берётся из отчёта, время выбирает проверяющий. Смещение берётся у самой зоны (Intl),
// а не числом: в 2024 Казахстан сменил часовой пояс. Та же формула стоит в бэкенде (pst.js).

export const TIME_OF_DAY_RE = /^([01]\d|2[0-3]):([0-5]\d)$/

function almatyParts(date) {
  return Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Almaty', hourCycle: 'h23',
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  }).formatToParts(date).map(p => [p.type, p.value]))
}

function parseDate(value) {
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

/** День по Алматы «YYYY-MM-DD», или '' если дата некорректна. */
export function almatyDateOf(value) {
  const date = parseDate(value)
  if (!date) return ''
  const p = almatyParts(date)
  return `${p.year}-${p.month}-${p.day}`
}

/** Время по Алматы «ЧЧ:ММ», или '' если дата некорректна. */
export function almatyTimeOf(value) {
  const date = parseDate(value)
  if (!date) return ''
  const p = almatyParts(date)
  return `${p.hour}:${p.minute}`
}

/** «DD.MM.YYYY» из «YYYY-MM-DD». */
export function formatDayRu(dateStr) {
  const [yyyy, mm, dd] = String(dateStr || '').split('-')
  return yyyy && mm && dd ? `${dd}.${mm}.${yyyy}` : ''
}

/** Момент времени (ISO, UTC) для «ЧЧ:ММ по Алматы» в день «YYYY-MM-DD». */
export function almatyTimeToIso(dateStr, timeOfDay) {
  const [yyyy, mm, dd] = dateStr.split('-').map(Number)
  const [hh, min] = timeOfDay.split(':').map(Number)
  const asIfUtc = Date.UTC(yyyy, mm - 1, dd, hh, min)
  const p = almatyParts(new Date(asIfUtc))
  const almatyAsIfUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute)
  return new Date(asIfUtc - (almatyAsIfUtc - asIfUtc)).toISOString()
}
