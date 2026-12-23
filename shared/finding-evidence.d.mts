export interface EvidenceCandidate {
  discoveryOnly?: boolean;
}

export declare function isHeadlineOnlyFinding(
  finding: { sourceIndexes: number[] },
  candidates: EvidenceCandidate[],
): boolean;

export declare function applyHeadlineOnlyPolicy<T extends { sourceIndexes: number[] }>(
  finding: T,
  candidates: EvidenceCandidate[],
): T;

export declare const DROPPABLE_FINDING_REASONS: Set<string>;
export declare function summarizeInvalidFindings(reasons: string[]): string;
export declare function supportsHigherToll(
  current: { killed: number; injured: number },
  next: { killed: number | null; injured: number | null },
  texts: string[],
): boolean;
export declare function consequenceReports<T extends { title: string; text: string; discoveryOnly?: boolean }>(
  candidates: T[],
): T[];
