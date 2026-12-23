interface ConsolidationIncident {
  id: string;
  date?: string;
  scope?: string;
  district: string;
  summary: string | null;
  killed: number;
  injured: number;
  casualtiesKnown: boolean;
  sources: Array<string | { url: string }>;
}
export const CARRY_OVER_WINDOW_DAYS: number;
export function shiftDate(date: string, days: number): string;
export function incidentObjectKinds(text: unknown): Set<string>;
export function consolidateIncidents<T extends ConsolidationIncident>(incidents: T[]): T[];
export function matchingIncident<T extends ConsolidationIncident>(
  finding: Omit<ConsolidationIncident, 'id'>,
  existing: T[],
): T | null;
export function withoutRepeatedTolls<T extends {
  date: string; scope: string; killed: number; injured: number; urls: string[];
}>(attacks: T[]): T[];
export function dayCasualties(
  attack: { killed: number; injured: number } | undefined,
  incidents: Array<Pick<ConsolidationIncident, 'killed' | 'injured' | 'casualtiesKnown'>>,
): { killed: number; injured: number };
