// Det som det andra hemmet behöver veta inför ett byte: medicin, sjukdagar, väskan och veckans aktiviteter.
// Samma fil används av servern (kvällen före) och av rutan "Inför bytet" i appen.
const TZ = 'Europe/Stockholm'
const day = (d) => d.toLocaleDateString('sv-SE', { timeZone: TZ, weekday: 'short' }).replace('.', '')
const time = (d) => d.toLocaleTimeString('sv-SE', { timeZone: TZ, hour: '2-digit', minute: '2-digit' })
const num = (x) => String(x ?? '').replace('.', ',')
const list = (a, max) => a.slice(0, max).join(', ') + (a.length > max ? ` och ${a.length - max} till` : '')
const date = (s) => new Date(`${s}T12:00:00Z`).toLocaleDateString('sv-SE', { timeZone: TZ, day: 'numeric', month: 'short' }).replace('.', '')

// meds: hemmets mediciner till barnet. vab: rader i vab_days de senaste två veckorna. pack: packlistan (rader med packed_for).
// leave: dagen för bytet. events: tillfällen { start: Date, title, all_day, category } veckan efter bytet.
export function handoverSummary({ meds = [], vab = [], pack = [], leave, events = [] }) {
  const out = []
  const m = meds.filter((x) => Number(x.dose) > 0 || x.times?.length).map((x) => {
    const at = (x.times || []).filter((y) => y.time)
    return `${x.name} ${at.length ? at.map((y) => `${num(y.amount)} ${x.unit === 'doser' ? 'dos' : x.unit} kl ${y.time}`).join(' och ') : `${num(x.dose)} ${x.unit === 'doser' ? 'dos' : x.unit}, ${num(x.doses_per_day)} gånger om dagen`}`
  })
  if (m.length) out.push({ id: 'med', icon: '💊', label: 'Medicin', text: list(m, 4) })
  const sick = [...new Set(vab.filter((x) => (x.kind || 'vab') === 'vab').map((x) => x.day))].sort()
  if (sick.length) out.push({ id: 'vab', icon: '🤒', label: 'Sjuk', text: `${sick.length} ${sick.length === 1 ? 'dag' : 'dagar'} de senaste två veckorna, senast ${date(sick.at(-1))}` })
  if (pack.length) {
    const left = pack.filter((x) => x.packed_for !== leave)
    out.push({ id: 'pack', icon: '🎒', label: 'Väskan', text: left.length ? `inte packat än: ${list(left.map((x) => x.title), 4)}` : 'allt är packat' })
  }
  // Skolan är samma i båda hemmen och skulle bara fylla ut
  const act = events.filter((e) => e.category !== 'skola' && !/^(för)?skola|fritids/i.test(e.title || '')).sort((a, b) => a.start - b.start)
  if (act.length) out.push({ id: 'week', icon: '📅', label: 'Veckan', text: list(act.map((e) => `${day(e.start)} ${e.all_day ? '' : `${time(e.start)} `}${e.title}`), 5) })
  return out
}
