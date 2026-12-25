// Databasens och nätets felmeddelanden på svenska. Den tekniska texten hamnar i konsolen.
const TEXT = [
  [/schema cache|could not find the .* column|PGRST204/i, 'Appens databas behöver uppdateras innan det här går att spara.'],
  [/fetch|network|load failed|timeout/i, 'Det gick inte att nå servern. Kolla nätet och försök igen.'],
  [/jwt|not authenticated|invalid claim|refresh token/i, 'Du verkar vara utloggad. Logga in igen och försök en gång till.'],
  [/row-level security|permission denied|42501/i, 'Du har inte behörighet att ändra det här.'],
  [/duplicate key|23505/i, 'Det finns redan en likadan.'],
  [/foreign key|23503/i, 'Något som det här hör ihop med har tagits bort. Ladda om sidan och försök igen.'],
  [/null value|not-null|23502/i, 'Något fält saknas. Kolla att allt är ifyllt.'],
  [/invalid input|out of range|22P02|22003|22007/i, 'Något av värdena går inte att spara. Kolla siffror och datum.'],
  [/too large|payload/i, 'Filen är för stor.']
]
export function errorText(error) {
  const raw = `${error?.code || ''} ${error?.message || error || ''}`
  if (typeof console !== 'undefined') console.warn('Fel:', raw)
  // Egna meddelanden från databasens funktioner (raise exception) är redan på svenska
  if (error?.code === 'P0001' || /[åäö]/i.test(error?.message || '')) return error.message
  return TEXT.find(([re]) => re.test(raw))?.[1] || 'Det gick inte att spara. Försök igen om en stund.'
}
export const alertError = (error) => alert(errorText(error))
