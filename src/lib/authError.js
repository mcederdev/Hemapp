// Supabase svarar på engelska. Det här är vad som visas i stället.
const TEXT = {
  invalid_credentials: 'Fel e-post eller lösenord.',
  user_already_exists: 'Det finns redan ett konto med den adressen. Logga in i stället.',
  email_exists: 'Det finns redan ett konto med den adressen. Logga in i stället.',
  email_not_confirmed: 'Bekräfta kontot via länken i mejlet först.',
  email_address_invalid: 'E-postadressen ser inte rätt ut.',
  validation_failed: 'E-postadressen ser inte rätt ut.',
  weak_password: 'Lösenordet är för enkelt. Välj ett längre.',
  same_password: 'Det nya lösenordet måste skilja sig från det gamla.',
  over_email_send_rate_limit: 'För många mejl har skickats. Vänta en stund och försök igen.',
  over_request_rate_limit: 'För många försök. Vänta en stund och försök igen.',
  email_address_not_authorized: 'Appen kan inte skicka mejl till den adressen än. Hör av dig till den som bjöd in dig.',
  otp_expired: 'Länken har gått ut eller redan använts. Begär en ny.',
  session_not_found: 'Du har loggats ut. Logga in igen.',
  signup_disabled: 'Det går inte att skapa nya konton just nu.'
}
const BY_MESSAGE = [[/invalid login credentials/i, 'invalid_credentials'], [/already registered/i, 'user_already_exists'], [/not confirmed/i, 'email_not_confirmed'], [/rate limit/i, 'over_request_rate_limit'], [/session missing/i, 'session_not_found']]

export function authError(error) {
  if (!error) return ''
  const msg = error.message || ''
  const code = TEXT[error.code] ? error.code : BY_MESSAGE.find(([re]) => re.test(msg))?.[1]
  if (code) return TEXT[code]
  if (/fetch|network|load failed/i.test(msg)) return 'Ingen kontakt med servern. Kolla nätet och försök igen.'
  return 'Något gick fel. Försök igen om en stund.'
}

// Vad länken i återställningsmejlet säger: 'recovery', 'expired' eller null
export function linkState(hash) {
  const q = new URLSearchParams(String(hash || '').replace(/^#/, ''))
  if (q.get('type') === 'recovery') return 'recovery'
  if (q.get('error_code') || q.get('error')) return 'expired'
  return null
}
