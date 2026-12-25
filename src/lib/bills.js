// Räkningar: tolka belopp, ändra från en månad utan att äldre månader räknas om, och koppla abonnemang till fördelningen.
import { billMonths, hasEarlier, monthsBetween, subMonths } from './repeat.js'
import { addMonths, monthStart } from './dates.js'

// "1 234,50" -> 1234.5. Null om det inte är ett tal.
export function parseKr(v) {
  const s = String(v ?? '').replace(/[\s\u00a0]|kr$/gi, '').replace(',', '.')
  const n = Number(s)
  return s && Number.isFinite(n) ? n : null
}

// Finns räkningen i äldre månader sparas ändringen som en ny räkning från den här månaden. Svarar räkningens id, eller null om det inte gick.
export async function changeBill(bills, b, v, month, all = false) {
  if (all || !hasEarlier(b, month)) return (await bills.update(b.id, v)) ? b.id : null
  const made = await bills.insert({ name: b.name, amount: b.amount, paid_by: b.paid_by, kind: 'fixed', month, every_months: billMonths(b), ...(b.ended_month ? { ended_month: b.ended_month } : {}), ...v })
  if (!made?.[0] || !(await bills.update(b.id, { ended_month: month }))) return null
  return made[0].id
}
// Räkningen slutar från och med månaden (tas bort helt om den inte finns i någon äldre)
export const endBill = (bills, b, month) => (hasEarlier(b, month) ? bills.update(b.id, { ended_month: month }) : bills.remove(b.id))

// Nästa gång abonnemanget förnyas, från och med t. Datumet man skrev in rullar framåt med perioden.
export function nextRenewal(sub, t) {
  if (!sub.renews_on) return null
  const n = subMonths(sub)
  let d = sub.renews_on
  for (let k = 1; d < t && k < 1000; k++) d = addMonths(sub.renews_on, k * n)
  return d
}

// Räkningen som ett abonnemang blir i fördelningen. old = räkningen det redan har: utan förnyelsedatum behålls dess månader.
export function billOf(sub, t, old = null) {
  const n = subMonths(sub), now = monthStart(t)
  let month = now
  if (n > 1 && sub.renews_on) month = monthStart(nextRenewal(sub, now))
  else if (n > 1 && old?.month && billMonths(old) === n) { month = old.month; for (let k = 1; month < now; k++) month = addMonths(old.month, k * n) }
  return { name: sub.name, amount: Number(sub.amount), paid_by: sub.paid_by, kind: 'fixed', every_months: n, month }
}
// Håll räkningen i takt med abonnemanget: ändras något slutar den gamla räkningen den här månaden och en ny tar vid,
// så att månader som redan är betalda inte räknas om. Svarar nytt bill_id (null = inte med), undefined om något gick fel.
export async function syncSubBill(bills, sub, include, t) {
  const old = sub.bill_id && bills.rows.find((b) => b.id === sub.bill_id && !b.ended_month)
  const month = monthStart(t)
  if (!include) return old && (await endBill(bills, old, month)) === false ? undefined : null
  const v = billOf(sub, t, old)
  if (!old) return (await bills.insert(v))?.[0]?.id
  if (old.name === v.name && Number(old.amount) === v.amount && old.paid_by === v.paid_by && billMonths(old) === v.every_months
    && (v.every_months === 1 || monthsBetween(old.month, v.month) % v.every_months === 0)) return old.id
  if (!hasEarlier(old, month)) return (await bills.update(old.id, v)) ? old.id : undefined
  const made = await bills.insert(v)
  if (!made?.[0]) return undefined
  await bills.update(old.id, { ended_month: month })
  return made[0].id
}
