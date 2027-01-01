import type { Role } from '../../../backend/src/portal/shapes.ts';

/** The records use fixed codes, such as HOLDS_STOLEN_MONEY. People should read words. */
export function plain(text: string): string {
  return text.replace(/\b[A-Z]+(?:_[A-Z]+)+\b/g, (code) => code.toLowerCase().replaceAll('_', ' '))
    .replace(/(^|: )(THEFT|UNSURE|RELEASE|KEEP|RECOVERED|PARTIAL|LOST|REJECTED|DUPLICATE|RELEASED)\b/g, (_, before: string, code: string) => before + code.toLowerCase())
    .replace(/: HONEST\b/g, ': honest').replace(/: UNSURE\b/g, ': unsure');
}

export type Tone = 'urgent' | 'unsure' | 'frozen' | 'clio' | 'plain';

const OUTCOMES: Record<string, { word: string; tone: Tone }> = {
  RECOVERED: { word: 'Recovered', tone: 'frozen' },
  PARTIAL: { word: 'Partly recovered', tone: 'unsure' },
  LOST: { word: 'Lost', tone: 'urgent' },
  REJECTED: { word: 'No freeze needed', tone: 'plain' },
  DUPLICATE: { word: 'Duplicate', tone: 'plain' },
  RELEASED: { word: 'Money released', tone: 'plain' },
  RELEASE_REFUSED: { word: 'Release refused', tone: 'plain' },
};

/** An open case in a run that is over will never be finished, so "in progress" would be wrong. */
export function outcome(code: string | null, isRunOver: boolean): { word: string; tone: Tone } {
  if (!code && isRunOver) return { word: 'Not finished', tone: 'urgent' };
  return code ? OUTCOMES[code] ?? { word: plain(code), tone: 'plain' } : { word: 'In progress', tone: 'clio' };
}

const VERDICTS: Record<string, string> = {
  THEFT: 'This was theft', NOT_THEFT: 'This was not theft', RELEASE: 'The money should be released', KEEP: 'The freeze should stay', UNSURE: 'Not sure',
};

export function verdict(code: string): string {
  return VERDICTS[code] ?? plain(code);
}

const ROLES: Record<Role, { word: string; tone: Tone }> = {
  HOLDS_STOLEN_MONEY: { word: 'Holds stolen money', tone: 'urgent' },
  HONEST: { word: 'Honest', tone: 'plain' },
  UNSURE: { word: 'Unsure', tone: 'unsure' },
  VICTIM: { word: 'Victim', tone: 'plain' },
  CASH: { word: 'Taken as cash', tone: 'urgent' },
  NOT_JUDGED: { word: 'Not judged', tone: 'plain' },
};

export function role(code: Role): { word: string; tone: Tone } {
  return ROLES[code];
}
