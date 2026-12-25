// Infobanken om barnet: grupper och förslag på vad som är bra att ha samlat
export const INFO_KINDS = [['health', 'Hälsa', '❗'], ['size', 'Storlekar', '👕'], ['school', 'Skola och förskola', '🎒'], ['contact', 'Viktiga nummer', '📞'], ['other', 'Annat', '📌']]
export const INFO_IDEAS = [
  ['health', 'Allergier'], ['size', 'Klädstorlek'], ['size', 'Skostorlek'], ['school', 'Skola'], ['contact', 'Skolan, sjukanmälan'], ['contact', 'Vårdcentral'],
  ['contact', 'Tandläkare'], ['school', 'Lärare'], ['size', 'Mössa och vantar'], ['size', 'Längd och vikt'], ['contact', 'Kompisars föräldrar'], ['other', 'Försäkring'], ['health', 'Glasögon'], ['other', 'Favoritmat']
]
// Första telefonnumret i en text ("Skolan 08-123 456 78"), utan mellanslag och streck, eller null
export function phoneIn(text) {
  const m = String(text || '').match(/(?:^|[^\d-])((?:\+\d|0\d)[\d\s-]{5,}\d)/)
  const n = m && m[1].replace(/[\s-]/g, '')
  return n && n.replace('+', '').length >= 7 && n.length <= 15 ? n : null
}
