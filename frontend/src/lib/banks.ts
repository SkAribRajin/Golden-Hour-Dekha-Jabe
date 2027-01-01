export const BANKS = [
  { id: 'BCB', name: 'Byte City Bank' },
  { id: 'DOEL', name: 'Doel Wallet' },
  { id: 'NEON', name: 'Neon Bank' },
  { id: 'OHB', name: 'Old Harbour Bank' },
  { id: 'SKY', name: 'Skyline Bank' },
] as const;

/** Only the five banks and the City Banking Office can make rules. Clio ignores papers from anyone else. */
export function canMakeRules(issuer: string): boolean {
  return issuer === 'CITY' || BANKS.some((bank) => bank.id === issuer);
}

/** Also names the City Banking Office, which issues documents but has no customers. */
export function bankName(id: string): string {
  if (id === 'CITY') return 'City Banking Office';
  return BANKS.find((bank) => bank.id === id)?.name ?? id;
}
