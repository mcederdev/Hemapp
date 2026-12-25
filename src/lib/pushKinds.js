// Sorters notiser som var och en kan stänga av för sig själv (members.push_prefs.off).
// Servern jämför med samma id:n (payload.kind i send-reminders).
export const PUSH_KINDS = [
  ['events', 'Händelser i kalendern', 'en stund innan de börjar'],
  ['handover', 'Byten', 'kvällen före, med det som är bra att veta'],
  ['week', 'Söndagsgenomgången', 'söndag kväll'],
  ['family', 'Det andra gör', 'någon har handlat, gjort en syssla eller skrivit'],
  ['medicine', 'Medicin som tar slut', ''],
  ['reminders', 'Påminnelser och födelsedagar', ''],
  ['vab', 'VAB att anmäla', 'söndag kväll'],
  ['overtime', 'Övertid att lägga in', 'i slutet av månaden']
]
// Klockslaget för morgonnotisen: eget val, annars hushållets. null = ingen morgonnotis.
export const morningHour = (prefs, household) => (prefs && 'morning' in prefs ? prefs.morning : household?.morning_push_hour ?? 7)
export function toggleKind(prefs, kind) {
  const off = prefs?.off || []
  return { ...(prefs || {}), off: off.includes(kind) ? off.filter((x) => x !== kind) : [...off, kind] }
}
