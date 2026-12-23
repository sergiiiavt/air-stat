// Decides when several automated incident rows describe one physical event.
//
// The recent window is rescanned about 24 times per publication day, and the
// model words the same consequence differently each time ("kindergarten
// damaged", "debris fell on a kindergarten"). Row identity used to depend on
// that wording, so one event could become 5-16 rows, and every copy added its
// casualties to the area totals (22 Nov 2026: area rows summed to 132 killed).
//
// Rule: rows of the same date and scope that cite a common source and name the
// same kind of object in the same area are one incident. This is deliberately
// conservative: two objects of the same kind, in one district, from one source,
// count once unless the text distinguishes them (for example 9 vs 25 storeys).
// Curated records are never merged.

import { areaLevel, canonicalAreaName } from './area-identity.mjs';

const isAutomated = (incident) => String(incident.id).startsWith('auto-incident-');

/** Neighbouring days whose rows must be loaded to recognise a carried-over report. */
export const CARRY_OVER_WINDOW_DAYS = 2;
const CARRY_OVER_DAYS = [2, 1];

export function shiftDate(date, days) {
  const value = new Date(`${date}T12:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

/** Object kinds, English and Ukrainian. A kind may have several patterns; order is irrelevant. */
const OBJECT_KINDS = [
  ['education', /kindergarten|school|educational|child ?care|academy|universit|садоч|садк|дитсад|школ|навчальн|освітн|академі|університет/iu],
  ['medical', /medical|hospital|clinic|pharmacy|ambulance|лікарн|медич|поліклін|аптек|швидк[аоу]/iu],
  ['retail', /\bstores?\b|\bshops?\b|supermarket|\bmall\b|trade cent|shopping|grocery|магазин|супермаркет|торгов/iu],
  ['warehouse', /warehouse|storage|logistic|склад(?!н)|складськ|логіст/iu],
  ['fuel', /petrol|gas station|filling station|азс|автозаправ/iu],
  ['office', /administrative|\boffice|business cent|адмін|офіс|бізнес-центр/iu],
  ['private-house', /\bprivate (?:residential|sector|house|home)|(?<![-\w])houses?\b/iu],
  ['private-house', /приватн|садиб/iu],
  ['apartment', /high-?rise|apartment|dormitory|gurto|(?:five|nine)-stor/iu],
  ['apartment', /(?<!non-)(?<!non)residential (?:building|complex|area)/iu],
  ['apartment', /\d-?(?:stor(?:e?y|ied)|поверх)/iu],
  ['apartment', /багатоповерх|багатоквартир|гуртожит|квартир/iu],
  ['apartment', /(?<!не)житлов\p{L}{0,4} (?:будин|комплекс)/iu],
  ['non-residential', /non-?residential|нежитлов/iu],
  ['industrial', /industrial|manufactur|enterprise|factory|\bplant\b|промисл|підприємств|завод|промзон/iu],
  ['bridge', /bridge|(?<!\p{L})(?:міст|мост[уаиі]?)(?!\p{L})/iu],
  ['infrastructure', /infrastructure|power|electric|energy|heat|water facility|інфраструктур|енергет|електр|водопост/iu],
  ['transport', /metro|railway|station near|transport|метро|залізнич|вокзал|транспорт/iu],
  ['vehicle', /\bcars?\b|vehicle|parking|truck|car park|автомоб|(?<!\p{L})авто(?!\p{L})|вантажів|паркінг|парков/iu],
  ['open-ground', /open (?:territory|area)|\broad\b|\briver\b|відкрит|дорог|річк/iu],
];

export function incidentObjectKinds(text) {
  const value = String(text ?? '').replace(/warehouses?/giu, 'storage');
  const kinds = new Set();
  for (const [kind, pattern] of OBJECT_KINDS) if (pattern.test(value)) kinds.add(kind);
  // "Private residential house" and "3-storey non-residential building" are
  // one object each, not a house plus an apartment block.
  if (kinds.has('apartment') && (kinds.has('non-residential') || kinds.has('private-house') || kinds.has('education'))
    && !/high-?rise|apartment|багатоповерх|багатоквартир|dormitory|гуртожит/iu.test(value)) kinds.delete('apartment');
  return kinds;
}

function storeys(text) {
  const found = /(?<!\d)(\d{1,2})-?(?:stor(?:e?y|ied)|поверх)/iu.exec(String(text ?? ''));
  if (found) return Number(found[1]);
  if (/five-stor/iu.test(String(text))) return 5;
  if (/nine-stor/iu.test(String(text))) return 9;
  return null;
}

function sourceKeys(sources) {
  return new Set((sources ?? []).map((source) => (typeof source === 'string' ? source : source?.url)).filter(Boolean));
}

const sharedCount = (a, b) => [...a].filter((value) => b.has(value)).length;
const intersects = (a, b) => sharedCount(a, b) > 0;

function describe(incident) {
  const area = canonicalAreaName(incident.district);
  const kinds = incidentObjectKinds(incident.summary);
  return {
    incident,
    area,
    broad: ['city', 'oblast'].includes(areaLevel(area) ?? ''),
    kinds,
    storeys: storeys(incident.summary),
    sources: sourceKeys(incident.sources),
    killed: incident.casualtiesKnown ? Number(incident.killed) : 0,
    injured: incident.casualtiesKnown ? Number(incident.injured) : 0,
  };
}

function sameObject(row, cluster) {
  if (row.storeys && cluster.storeys && row.storeys !== cluster.storeys) return false;
  if (!intersects(row.sources, cluster.sources)) {
    // Without a common source, only the same object with the same toll of two
    // or more people is accepted as a repeat.
    return row.area === cluster.area && row.killed + row.injured > 1 && row.killed === cluster.killed
      && row.injured === cluster.injured && intersects(row.kinds, cluster.kinds);
  }
  if (!row.kinds.size || !cluster.kinds.size) return true;
  return intersects(row.kinds, cluster.kinds);
}

function bestCluster(row, clusters) {
  let best = null;
  let bestScore = -1;
  for (const cluster of clusters) {
    if (!sameObject(row, cluster)) continue;
    const toll = row.killed + row.injured > 0 && row.killed === cluster.killed && row.injured === cluster.injured ? 100 : 0;
    const score = toll + sharedCount(row.kinds, cluster.kinds) * 10 + sharedCount(row.sources, cluster.sources);
    if (score > bestScore) { best = cluster; bestScore = score; }
  }
  return best;
}

/**
 * The toll with the most deaths, then injuries. Tolls rise as rescue work goes
 * on. A city- or oblast-level row often carries the total of the whole region,
 * so it sets a place's toll only when no other place is known that day.
 */
function absorb(cluster, row, placesToday = 1) {
  cluster.rows.push(row);
  for (const source of row.sources) cluster.sources.add(source);
  cluster.storeys ??= row.storeys;
  if (row.broad && !cluster.broad && (placesToday > 1 || cluster.killed + cluster.injured > 0)) return;
  if (row.killed > cluster.killed || (row.killed === cluster.killed && row.injured > cluster.injured)) {
    cluster.killed = row.killed;
    cluster.injured = row.injured;
  }
}

const RANK = { final: 3, confirmed: 2, provisional: 1, high: 3, medium: 2, low: 1 };

function newCluster(row) {
  return { rows: [row], area: row.area, broad: row.broad, kinds: new Set(row.kinds), storeys: row.storeys,
    sources: new Set(row.sources), killed: row.killed, injured: row.injured };
}

function present(cluster) {
  // The seed names the object most specifically; it keeps its id and wording.
  const seed = cluster.rows[0].incident;
  if (cluster.rows.length === 1) return seed;
  const known = cluster.rows.some((row) => row.incident.casualtiesKnown);
  const urls = new Set();
  const sources = [];
  for (const row of cluster.rows) for (const source of row.incident.sources ?? []) {
    const key = typeof source === 'string' ? source : source.url;
    if (!urls.has(key)) { urls.add(key); sources.push(source); }
  }
  const strongest = (field) => cluster.rows.map((row) => row.incident[field])
    .sort((a, b) => (RANK[b] ?? 0) - (RANK[a] ?? 0))[0];
  const threats = [...new Set(cluster.rows.flatMap((row) => row.incident.threatTypes ?? []))];
  const specific = threats.filter((type) => type !== 'unknown');
  return { ...seed, sources, casualtiesKnown: known,
    killed: known ? cluster.killed : 0, injured: known ? cluster.injured : 0,
    verification: strongest('verification') ?? seed.verification,
    confidence: strongest('confidence') ?? seed.confidence,
    ...(seed.threatTypes ? { threatTypes: specific.length ? specific : threats } : {}) };
}

function clusterDay(incidents) {
  const rows = incidents.map(describe);
  // One named object first, then summaries naming several, then unspecific text,
  // so a roundup joins an existing incident instead of bridging separate ones.
  const order = (row) => {
    if (!row.kinds.size) return 2;
    return row.kinds.size === 1 ? 0 : 1;
  };
  rows.sort((a, b) => Number(a.broad) - Number(b.broad) || order(a) - order(b));

  const clusters = [];
  for (const row of rows) {
    const local = clusters.filter((cluster) => cluster.area === row.area);
    // A city- or oblast-level row usually repeats a district's incident.
    const match = bestCluster(row, local)
      ?? (row.broad ? bestCluster(row, clusters.filter((cluster) => !cluster.broad)) : null);
    if (match) absorb(match, row, clusters.filter((cluster) => !cluster.broad).length); else clusters.push(newCluster(row));
  }

  // Clusters grow sources as rows join, which can reveal a link that was not
  // visible when the second cluster was opened.
  for (let i = 0; i < clusters.length; i += 1) for (let j = clusters.length - 1; j > i; j -= 1) {
    if (clusters[i].area !== clusters[j].area || !intersects(clusters[i].kinds, clusters[j].kinds)
      || !sameObject(clusters[j], clusters[i])) continue;
    for (const row of clusters[j].rows) absorb(clusters[i], row);
    clusters.splice(j, 1);
  }

  return clusters;
}

/**
 * A report published the morning after is sometimes stored under its
 * publication date. When a later row cites the same source for the same object
 * in the same area, it repeats the earlier day's incident (23 Nov 2026: all 19
 * oblast rows described the 22 Nov strikes).
 *
 * A row with a source of its own day, or with a toll the earlier day does not
 * have, is a new event: 2 Dec 2026's three deaths must not land on 1 December
 * because one roundup mentions both.
 */
function sameEarlierEvent(later, earlier, earlierDaySources) {
  if (!intersects(later.sources, earlier.sources)) return false;
  if ([...later.sources].some((source) => !earlierDaySources.has(source))) return false;
  if (later.killed > earlier.killed || later.injured > earlier.injured) return false;
  if (later.area !== earlier.area && !later.broad) return false;
  if (later.storeys && earlier.storeys && later.storeys !== earlier.storeys) return false;
  return intersects(later.kinds, earlier.kinds)
    || (later.killed + later.injured > 1 && later.killed === earlier.killed && later.injured === earlier.injured);
}

/**
 * The same people counted again. An identical toll of five or more with at
 * least one death is not a coincidence within two days of one region, even
 * when the articles differ (Dymer's 11/7 was also stored under Buchanskyi).
 */
function sameToll(a, b) {
  if (a.killed !== b.killed) return false;
  if (a.injured === b.injured && a.killed > 0 && a.killed + a.injured >= 5) return true;
  return intersects(a.sources, b.sources)
    && (a.injured === b.injured || (a.killed > 0 && intersects(a.kinds, b.kinds)));
}

function finishDay(clusters, earlier) {
  // One published toll repeated on several objects or areas is one group of
  // people. It stays on the best-supported incident of the first day;
  // elsewhere it is unknown.
  const tolls = clusters.filter((cluster) => cluster.killed + cluster.injured > 0)
    .sort((a, b) => Number(a.broad) - Number(b.broad) || b.rows.length - a.rows.length);
  const repeated = new Set(tolls.filter((cluster) => earlier.some((other) => sameToll(other, cluster))));
  for (const [index, cluster] of tolls.entries()) {
    if (tolls.slice(0, index).some((other) => !repeated.has(other) && sameToll(other, cluster))) repeated.add(cluster);
  }
  const incidents = clusters.map((cluster) => {
    const incident = present(cluster);
    return repeated.has(cluster) ? { ...incident, killed: 0, injured: 0, casualtiesKnown: false } : incident;
  });
  return { incidents, tolls: tolls.filter((cluster) => !repeated.has(cluster)) };
}

const byText = (a, b) => a.localeCompare(b);

/** Results stored for the previous days a late report can belong to. */
const previousDays = (byDate, date) => CARRY_OVER_DAYS.flatMap((gap) => byDate.get(shiftDate(date, -gap)) ?? []);

/** Clusters of one scope by date, with late reports moved to their real day. */
function clusterScope(days) {
  const clustered = new Map();
  for (const date of [...days.keys()].sort(byText)) {
    const previous = previousDays(clustered, date);
    const previousSources = new Set(previous.flatMap((cluster) => [...cluster.sources]));
    const own = [];
    for (const cluster of clusterDay(days.get(date))) {
      const earlier = previous.find((candidate) => sameEarlierEvent(cluster, candidate, previousSources));
      if (earlier) cluster.rows.forEach((row) => absorb(earlier, row));
      else own.push(cluster);
    }
    clustered.set(date, own);
  }
  return clustered;
}

function consolidateScope(days) {
  const counted = new Map();
  const incidents = [];
  for (const [date, clusters] of clusterScope(days)) {
    const day = finishDay(clusters, previousDays(counted, date));
    counted.set(date, day.tolls);
    incidents.push(...day.incidents);
  }
  return incidents;
}

function groupBy(items, key) {
  const groups = new Map();
  for (const item of items) {
    const value = key(item);
    if (groups.has(value)) groups.get(value).push(item);
    else groups.set(value, [item]);
  }
  return groups;
}

/** One record per physical event. Input order is kept; stored rows are untouched. */
export function consolidateIncidents(incidents) {
  const position = new Map(incidents.map((incident, index) => [incident.id, index]));
  const scopes = groupBy(incidents.filter(isAutomated), (incident) => incident.scope);
  const merged = [...scopes.values()]
    .flatMap((rows) => consolidateScope(groupBy(rows, (incident) => incident.date)));
  return [...incidents.filter((incident) => !isAutomated(incident)), ...merged]
    .sort((a, b) => position.get(a.id) - position.get(b.id));
}

/**
 * The stored automated row a new finding belongs to, or null. Candidates must
 * already share the date and scope; the collector uses this before inserting.
 */
export function matchingIncident(finding, existing) {
  const row = describe(finding);
  const clusters = existing.filter((item) => isAutomated(item)
    && canonicalAreaName(item.district) === row.area).map((item) => newCluster(describe(item)));
  return bestCluster(row, clusters)?.rows[0].incident ?? null;
}

/**
 * Attack rows whose toll repeats a previous day's: same people counts, same
 * article, up to two days later. Only the earliest keeps the toll.
 */
export function withoutRepeatedTolls(attacks) {
  const ordered = [...attacks].sort((a, b) => a.date.localeCompare(b.date));
  return attacks.filter((attack) => attack.killed + attack.injured < 2 || !ordered.some((other) =>
    other.scope === attack.scope && other.date < attack.date
    && other.date >= shiftDate(attack.date, -CARRY_OVER_WINDOW_DAYS)
    && other.killed === attack.killed && other.injured === attack.injured
    && intersects(new Set(other.urls), new Set(attack.urls))));
}

/**
 * Deaths and injuries for one day and scope. A day cannot have fewer victims
 * than its deadliest single incident, so a stale attack-wide count is raised.
 */
export function dayCasualties(attack, incidents) {
  let killed = attack?.killed ?? 0;
  let injured = attack?.injured ?? 0;
  if (!attack) {
    for (const incident of incidents) if (incident.casualtiesKnown) { killed += incident.killed; injured += incident.injured; }
    return { killed, injured };
  }
  for (const incident of incidents) if (incident.casualtiesKnown) {
    killed = Math.max(killed, incident.killed);
    injured = Math.max(injured, incident.injured);
  }
  return { killed, injured };
}
