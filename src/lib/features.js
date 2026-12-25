// Det nya i databasändring 049 visas först när den är körd: hushållets rad har då kolumnen pickup_pattern.
export const has049 = (household) => !!household && 'pickup_pattern' in household
