// Vad appen hämtar från databasen, och hur mycket åt gången.
const DAY = 86400000
const PAGE = 1000 // Supabase lämnar högst så här många rader per fråga, resten försvinner tyst

// Kalendern växer hela tiden. Appen använder det senaste året (statistik, OB och övertid per månad),
// plus allt som upprepas. Exporten av all data tar fortfarande med allt.
export const KEEP_DAYS = 400
export function sinceFilter(table, now = Date.now()) {
  if (table !== 'events') return null
  const from = new Date(now - KEEP_DAYS * DAY).toISOString().slice(0, 10)
  return `rrule.not.is.null,starts_at.gte.${from},ends_at.gte.${from}`
}

// Hämtar alla sidor. query() ger en ny, sorterad fråga varje gång. När det blir flera sidor sorteras
// lika rader på id också, annars kan en rad hamna mellan två sidor.
export async function fetchAll(query) {
  const first = await query()
  if (first.error || !first.data || first.data.length < PAGE || !first.data[0].id) return first
  const all = []
  for (let i = 0; ; i += PAGE) {
    const { data, error } = await query().order('id').range(i, i + PAGE - 1)
    if (error) return { data: null, error }
    all.push(...data)
    if (data.length < PAGE) return { data: all, error: null }
  }
}
