type CasualtyStatus = 'unknown' | 'reported' | 'confirmed' | 'final';

export interface TollFinding {
  sourceIndexes: number[];
  attackKilled: number | null;
  attackInjured: number | null;
  attackCasualtyStatus: CasualtyStatus;
  incidentKilled: number | null;
  incidentInjured: number | null;
  incidentCasualtyStatus: CasualtyStatus;
}

export function statesDeaths(text: string, killed: number): boolean;
export function statesInjuries(text: string, injured: number): boolean;
export function supportedToll(
  toll: { killed: number | null; injured: number | null },
  texts: string[],
): { killed: number; injured: number } | null;
export function applyStatedTollPolicy<T extends TollFinding>(
  finding: T,
  candidates: Array<{ title: string; text: string; discoveryOnly?: boolean }>,
): T;
