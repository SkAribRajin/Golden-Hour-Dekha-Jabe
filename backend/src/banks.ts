export const BANK_NAMES = {
  BCB: 'Byte City Bank',
  DOEL: 'Doel Wallet',
  NEON: 'Neon Bank',
  OHB: 'Old Harbour Bank',
  SKY: 'Skyline Bank',
} as const;

export type BankId = keyof typeof BANK_NAMES;

/** City Notice 1: only the five banks and the City Banking Office can make rules. */
export const RULE_MAKERS: readonly string[] = [...Object.keys(BANK_NAMES), 'CITY'];

export function bankName(id: string): string {
  return BANK_NAMES[id as BankId] ?? id;
}
