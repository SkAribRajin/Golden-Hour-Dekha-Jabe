import { createContext, useContext } from 'react';
import type { Person } from '../../../backend/src/portal/shapes.ts';

/** A run's own number, `newest` to follow the latest run, or `all`. */
export type RunChoice = number | 'newest' | 'all';

/** Which half of the product is open. Both halves share pages, and differ in address and rights. */
export interface Area {
  name: 'admin' | 'bank';
  person: Person;
  runChoice: RunChoice;
  chooseRun(choice: RunChoice): void;
}

export const AreaContext = createContext<Area | null>(null);

export function useArea(): Area {
  const area = useContext(AreaContext);
  if (!area) throw new Error('useArea needs an AreaContext around it');
  return area;
}
