// Evidence policy applied to normalized research findings.
//
// A Google News RSS item is a headline plus a redirect link; the publisher
// article is never read. Per the project's research rules, search snippets and
// headlines are not sufficient evidence for a physical incident or casualty
// count. A finding supported only by such discovery-only candidates may still
// confirm that an attack happened, but it cannot create an incident or set
// casualties. (Production 21 Nov 2026: headline-only findings produced six
// city-level duplicates, one of them a misdated 19 Nov embassy report.)

export function isHeadlineOnlyFinding(finding, candidates) {
  const indexes = Array.isArray(finding?.sourceIndexes) ? finding.sourceIndexes : [];
  if (!indexes.length) return false;
  return indexes.every((index) => candidates[index]?.discoveryOnly === true);
}

export function applyHeadlineOnlyPolicy(finding, candidates) {
  if (!isHeadlineOnlyFinding(finding, candidates)) return finding;
  return {
    ...finding,
    attackKilled: null,
    attackInjured: null,
    attackCasualtyStatus: 'unknown',
    hasIncident: false,
    incidentKey: '',
    publicLocationText: '',
    publicLocationSpecificity: 'none',
    incidentSummary: '',
    incidentKilled: null,
    incidentInjured: null,
    incidentCasualtyStatus: 'unknown',
    damage: [],
    confidence: 'low',
  };
}

// Classifies why a raw model finding was rejected. "drop" reasons carry no
// usable fact (an empty non-incident entry, or no valid supporting source,
// which the extraction rules already forbid, or an event on another date in a
// historical job), so the rest of the batch can be
// kept. Any other reason aborts the scan so the date is retried instead of
// silently losing an incident.
// 'event-date-mismatch' only occurs in historical research: a finding about a
// different date is outside that date's job and is researched on its own date.
export const DROPPABLE_FINDING_REASONS = new Set(['empty-finding', 'no-valid-source', 'event-date-mismatch']);

export function summarizeInvalidFindings(reasons) {
  const counts = new Map();
  for (const reason of reasons) counts.set(reason, (counts.get(reason) ?? 0) + 1);
  return [...counts.entries()].map(([reason, count]) => `${reason}×${count}`).join(', ');
}

// Tolls rise while rescue work continues, so the first reported number must be
// replaceable (22 Nov 2026 stayed at 2 deaths while the official count reached
// 14). A higher number is accepted only when a supporting article states it
// next to the matching word; the model alone cannot raise a public death toll.
const DEATHS = 'загин|загибл|жертв|вбит|помер|killed|dead|death|died';
const INJURIES = 'поран|постражд|травм|injur|wounded|hurt';

function statesCount(text, count, words) {
  const number = String.raw`(?<![\d.,:])${count}(?![\d:]|[.,]\d)`;
  const gap = String.raw`[^.!?\n]{0,60}`;
  return new RegExp(`${number}${gap}(?:${words})`, 'iu').test(text)
    || new RegExp(`(?:${words})${gap}${number}`, 'iu').test(text);
}

export function supportsHigherToll(current, next, texts) {
  const killed = Number(next.killed);
  const injured = Number(next.injured);
  if (next.killed === null || next.injured === null) return false;
  if (killed < current.killed || injured < current.injured) return false;
  if (killed === current.killed && injured === current.injured) return false;
  return (killed === current.killed || texts.some((text) => statesCount(text, killed, DEATHS)))
    && (injured === current.injured || texts.some((text) => statesCount(text, injured, INJURIES)));
}

const LOCAL_AREAS = [
  /(?:дарницьк|деснянськ|дніпровськ|голосіївськ|оболонськ)\p{L}*\s+район/iu,
  /(?:печерськ|подільськ|шевченківськ|солом['’ʼ]?янськ|святошинськ)\p{L}*\s+район/iu,
  /(?:білоцерківськ|бориспільськ|броварськ|бучанськ)\p{L}*\s+район/iu,
  /(?:фастівськ|обухівськ|вишгородськ)\p{L}*\s+район/iu,
];
const CONSEQUENCE = /(?:уламк|влуч|пошкод|зруйн|пожеж|загорян|загин|поран|постражд)/iu;

/**
 * Sources that name a district or raion and a consequence in one sentence. An
 * empty extraction from them is suspicious rather than evidence of a quiet day.
 */
export function consequenceReports(candidates) {
  return candidates.filter((candidate) => candidate.discoveryOnly !== true
    && `${candidate.title}\n${candidate.text}`.split(/(?<=[.!?])\s+|\n+/u)
      .some((sentence) => LOCAL_AREAS.some((area) => area.test(sentence)) && CONSEQUENCE.test(sentence)));
}
