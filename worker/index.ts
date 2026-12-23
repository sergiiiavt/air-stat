import { VERIFIED_BALLISTIC_EVENTS, explicitlyBallisticResearch, mergeBallisticEvidence } from '../shared/ballistic-catalog.mjs';
import { areaKey, canonicalAreaName } from '../shared/area-identity.mjs';
import { campaignHealth } from '../shared/campaign-health.mjs';
import { CARRY_OVER_WINDOW_DAYS, consolidateIncidents, dayCasualties, shiftDate, withoutRepeatedTolls } from '../shared/incident-consolidation.mjs';
import { publicIncidentSummary } from '../shared/location-safety.mjs';
import {
  alertLevelFromCauses, dailyAlertLevelSeconds, LEVEL_OBSERVATION_TTL_MS,
  normalizeKyivEvents, parseKyivTimestamp, partitionAlertWindows, type AlertLevel,
} from '../shared/alert-levels.mjs';
import { chunkValues } from './query-utils.mjs';
import { handleSeoRequest, maybeSubmitIndexNow } from './seo';
import { ALERT_COVERAGE } from '../shared/alert-coverage.mjs';
import {
  buildKovaIntervals, KOVA_OBLAST_AREA, kovaAlertEvent, kovaIntervalExternalId,
  kovaPostNumber, kovaStartAreas, kovaThreatTypes,
} from '../shared/kova-alerts.mjs';
import {
  nativeResearchAvailable,
  RECENT_PUBLICATION_DAYS,
  RECENT_RESEARCH_INTERVAL_MINUTES,
  RECENT_RESEARCH_REVISION,
  RESEARCH_MODEL,
  refreshNativeResearchStatus,
  runNativeBackfill,
  runNativeDailyResearch,
} from './automated-research';

type Scope = 'kyiv-city' | 'kyiv-oblast';

interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  AI: {
    run(model: string, input: Record<string, unknown>): Promise<unknown>;
  };
  ALERTS_IN_UA_API?: string;
}

interface AlertThreat {
  threat_type?: string;
}

interface AlertsApiAlert {
  id: number | string;
  started_at: string;
  finished_at?: string | null;
  alert_type?: string;
  location_uid?: string | number;
  location_oblast_uid?: string | number | null;
  location_title?: string | null;
  location_type?: string | null;
  location_raion?: string | null;
  threats?: AlertThreat[];
}

interface AlertsApiResponse {
  alerts?: AlertsApiAlert[];
}

interface ResearchSource {
  publisher: string;
  type: 'official' | 'media' | 'local';
  url: string;
  publishedAt?: string | null;
  note?: string;
}

interface ResearchAttack {
  id: string;
  scope: Scope;
  date: string;
  startedAt?: string | null;
  endedAt?: string | null;
  threatTypes: string[];
  summary: string;
  verification: 'provisional' | 'confirmed' | 'final';
  confidence: 'low' | 'medium' | 'high';
  casualties: {
    killed: number | null;
    injured: number | null;
    status: 'unknown' | 'reported' | 'confirmed' | 'final';
  };
  sources: ResearchSource[];
}

interface ResearchIncident {
  id: string;
  attackId?: string | null;
  scope: Scope;
  date: string;
  occurredAt?: string | null;
  area: {
    name: string;
    level:
      | 'city'
      | 'oblast'
      | 'district'
      | 'raion'
      | 'hromada'
      | 'settlement'
      | 'neighborhood'
      | 'street'
      | 'address';
    sourceLocation?: {
      text: string;
      specificity:
        | 'city'
        | 'oblast'
        | 'district'
        | 'raion'
        | 'hromada'
        | 'settlement'
        | 'neighborhood'
        | 'street'
        | 'address';
      officiallyPublished: boolean;
      sourceUrl: string;
      redacted?: boolean;
    } | null;
    map: {
      lat: number;
      lng: number;
      precision:
        | 'city-centroid'
        | 'oblast-centroid'
        | 'district-centroid'
        | 'raion-centroid'
        | 'hromada-centroid'
        | 'settlement-centroid'
        | 'neighborhood-centroid'
        | 'street-segment'
        | 'address-generalized'
        | 'address-point';
      radiusMeters?: number;
      displayMode?: 'point' | 'area';
    };
  };
  impactType:
    | 'impact'
    | 'debris'
    | 'air-defense'
    | 'fire'
    | 'damage'
    | 'no-confirmed-impact'
    | 'unknown';
  threatTypes?: string[];
  summary: string;
  localizations?: Partial<Record<'en' | 'uk', {
    areaName?: string;
    summary?: string;
    sourceLocationText?: string | null;
    damage?: Array<{
      type?: string;
      description?: string;
    }>;
  }>>;
  casualties: {
    killed: number | null;
    injured: number | null;
    status: 'unknown' | 'reported' | 'confirmed' | 'final';
  };
  damage: Array<{
    type: string;
    count?: number | null;
    description: string;
  }>;
  verification: 'provisional' | 'confirmed' | 'final';
  confidence: 'low' | 'medium' | 'high';
  sources: ResearchSource[];
}

interface ResearchDocument {
  schemaVersion: 1;
  date: string;
  generatedAt: string;
  researchWindow: { from: string; to: string };
  attacks: ResearchAttack[];
  incidents: ResearchIncident[];
}

interface ResearchIndex {
  schemaVersion: 1;
  files: Array<{ path: string; revision: string }>;
}

interface PipelineDay {
  date: string;
  status: 'pending' | 'done' | 'needs_review';
  rejections: number;
  timeouts: number;
  outcome?: 'updated' | 'no-findings';
  completedAt?: string | null;
  changedFiles?: string[];
  lastError?: string | null;
  lastErrorAt?: string | null;
}

interface PipelineState {
  schemaVersion: 3;
  mode: 'event-date';
  campaign: string;
  from: string;
  to: string;
  maxAttempts: number;
  leaseHours: number;
  staleAfterHours: number;
  clarificationDays: number;
  createdAt: string;
  updatedAt: string;
  lastAcceptedAt: string | null;
  current: { date: string; issuedAt: string; expiresAt: string } | null;
  days: PipelineDay[];
}

const RESEARCH_INDEX_URL =
  'https://raw.githubusercontent.com/sergiiiavt/air-stat/main/data/index.json';
const RESEARCH_RAW_BASE =
  'https://raw.githubusercontent.com/sergiiiavt/air-stat/main/';
const RESEARCH_PIPELINE_STATE_URL =
  'https://raw.githubusercontent.com/sergiiiavt/air-stat/main/data/pipeline/state.json';
const ALERTS_SOURCE_URL = 'https://alerts.in.ua/';
const ALERTS_API_BASE = 'https://api.alerts.in.ua/v1';

const targets: Array<{ scope: Scope; uid: string }> = [
  { scope: 'kyiv-city', uid: '31' },
  { scope: 'kyiv-oblast', uid: '14' },
];

function json(data: unknown, init: ResponseInit = {}) {
  const headers = new Headers(init.headers);
  headers.set('content-type', 'application/json; charset=utf-8');
  headers.set('cache-control', 'no-store');
  return new Response(JSON.stringify(data), { ...init, headers });
}

function parseDamageItems(raw: string | null | undefined) {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw || '[]');
  } catch {
    return [];
  }

  if (!Array.isArray(parsed)) return [];

  return parsed.flatMap((entry) => {
    if (typeof entry === 'string') {
      const text = entry.trim();
      if (!text) return [];

      const match = text.match(/^(.+?)(?: \((\d+)\))?:\s*(.+)$/);
      if (match) {
        return [{
          type: match[1].trim() || 'damage',
          count: match[2] ? Number(match[2]) : null,
          description: match[3].trim(),
        }];
      }

      return [{ type: 'damage', count: null, description: text }];
    }

    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return [];

    const item = entry as Record<string, unknown>;
    const type = typeof item.type === 'string' ? item.type.trim() : '';
    const description =
      typeof item.description === 'string' ? item.description.trim() : '';
    if (!type && !description) return [];

    const count =
      item.count === null
        ? null
        : Number.isInteger(item.count) && Number(item.count) >= 0
          ? Number(item.count)
          : null;

    return [{
      type: type || 'damage',
      count,
      description: description || type || 'Damage recorded',
    }];
  });
}

function normalizeScope(value: string | null): Scope {
  return value === 'kyiv-oblast' ? 'kyiv-oblast' : 'kyiv-city';
}

const MAPPABLE_PRECISIONS = new Set(
  'district-centroid|raion-centroid|hromada-centroid|settlement-centroid|neighborhood-centroid|street-segment|address-generalized|address-point'.split('|'),
);

function isMappablePrecision(precision: string) {
  return MAPPABLE_PRECISIONS.has(precision);
}

function isDate(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function kyivDate(iso: string) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Kyiv',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(iso));

  const map = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${map.year}-${map.month}-${map.day}`;
}

function mapThreatTypes(threats: AlertThreat[] | undefined) {
  const result = new Set<string>();

  for (const threat of threats ?? []) {
    switch (threat.threat_type) {
      case 'drones':
        result.add('uav');
        break;
      case 'ballistic_missiles':
        result.add('ballistic');
        break;
      case 'cruise_missiles':
        result.add('cruise');
        break;
      case 'tactic_aircraft_activity':
      case 'strategic_aircraft_activity':
      case 'mig31k_departure':
      case 'guided_aerial_bombs':
        result.add('aviation');
        break;
      case 'unspecified_missiles':
      case 'unknown':
        result.add('unknown');
        break;
      default:
        break;
    }
  }

  return [...result];
}

async function stateGet(env: Env, key: string) {
  const row = await env.DB.prepare(
    'SELECT value FROM ingestion_state WHERE key = ?',
  ).bind(key).first<{ value: string | null }>();
  return row?.value ?? null;
}

async function stateSet(env: Env, key: string, value: string) {
  await env.DB.prepare(
    `INSERT INTO ingestion_state(key, value, updated_at)
     VALUES (?, ?, CURRENT_TIMESTAMP)
     ON CONFLICT(key) DO UPDATE SET
       value = excluded.value,
       updated_at = CURRENT_TIMESTAMP`,
  ).bind(key, value).run();
}

async function beginSync(env: Env, sourceKey: string, syncType: string) {
  const result = await env.DB.prepare(
    `INSERT INTO sync_runs(source_key, sync_type, started_at, status)
     VALUES (?, ?, ?, 'running')`,
  ).bind(sourceKey, syncType, new Date().toISOString()).run();
  return Number(result.meta.last_row_id);
}

async function finishSync(
  env: Env,
  id: number,
  status: 'success' | 'error' | 'skipped',
  fetchedCount = 0,
  storedCount = 0,
  errorMessage?: string,
) {
  await env.DB.prepare(
    `UPDATE sync_runs
     SET finished_at = ?, status = ?, fetched_count = ?, stored_count = ?, error_message = ?
     WHERE id = ?`,
  ).bind(
    new Date().toISOString(),
    status,
    fetchedCount,
    storedCount,
    errorMessage ?? null,
    id,
  ).run();
}

async function upsertAlert(env: Env, scope: Scope, alert: AlertsApiAlert) {
  const externalId = String(alert.id);
  const startedAt = new Date(alert.started_at).toISOString();
  const endedAt = alert.finished_at
    ? new Date(alert.finished_at).toISOString()
    : null;

  const adminArea =
    alert.location_title?.trim() ||
    alert.location_raion?.trim() ||
    (scope === 'kyiv-city' ? 'Kyiv City' : 'Kyiv Oblast');

  await env.DB.prepare(
    `INSERT INTO alert_events(
       external_id,
       scope,
       location_uid,
       started_at,
       ended_at,
       local_date,
       alert_type,
       threat_types_json,
       source_key,
       source_url,
       admin_area
     )
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'alerts_in_ua', ?, ?)
     ON CONFLICT(scope, external_id) DO UPDATE SET
       location_uid = excluded.location_uid,
       started_at = excluded.started_at,
       ended_at = CASE
         WHEN excluded.ended_at IS NOT NULL THEN excluded.ended_at
         ELSE alert_events.ended_at
       END,
       local_date = excluded.local_date,
       alert_type = excluded.alert_type,
       threat_types_json = CASE
         WHEN excluded.threat_types_json <> '[]' THEN excluded.threat_types_json
         ELSE alert_events.threat_types_json
       END,
       source_key = 'alerts_in_ua',
       source_url = excluded.source_url,
       admin_area = excluded.admin_area`,
  ).bind(
    externalId,
    scope,
    String(alert.location_uid ?? ''),
    startedAt,
    endedAt,
    kyivDate(startedAt),
    alert.alert_type ?? 'air_raid',
    JSON.stringify(mapThreatTypes(alert.threats)),
    ALERTS_SOURCE_URL,
    adminArea,
  ).run();
}

async function fetchAlerts(
  env: Env,
  url: string,
  lastModifiedKey?: string,
) {
  if (!env.ALERTS_IN_UA_API) {
    throw new Error('ALERTS_IN_UA_API is not configured');
  }

  const headers = new Headers({
    authorization: `Bearer ${env.ALERTS_IN_UA_API}`,
    accept: 'application/json',
    'user-agent': 'air-stat/0.2 (+https://github.com/sergiiiavt/air-stat)',
  });

  if (lastModifiedKey) {
    const lastModified = await stateGet(env, lastModifiedKey);
    if (lastModified) headers.set('if-modified-since', lastModified);
  }

  const response = await fetch(url, { headers });

  if (response.status === 304) {
    return { notModified: true, data: null as AlertsApiResponse | null };
  }

  if (!response.ok) {
    throw new Error(`alerts.in.ua returned HTTP ${response.status}`);
  }

  if (lastModifiedKey) {
    const lastModified = response.headers.get('last-modified');
    if (lastModified) await stateSet(env, lastModifiedKey, lastModified);
  }

  return {
    notModified: false,
    data: (await response.json()) as AlertsApiResponse,
  };
}

function alertBelongsToTarget(alert: AlertsApiAlert, target: { scope: Scope; uid: string }) {
  const uid = String(alert.location_uid ?? '');
  if (target.scope === 'kyiv-city') return uid === target.uid;
  return uid === target.uid || String(alert.location_oblast_uid ?? '') === target.uid;
}

async function syncActive(env: Env) {
  const syncId = await beginSync(env, 'alerts_in_ua', 'active');

  try {
    const result = await fetchAlerts(
      env,
      `${ALERTS_API_BASE}/alerts/active.json`,
      'alerts_in_ua_active_last_modified',
    );

    if (result.notModified || !result.data) {
      await finishSync(env, syncId, 'skipped');
      return;
    }

    const alerts = result.data.alerts ?? [];
    let storedCount = 0;
    const now = new Date().toISOString();

    for (const target of targets) {
      const active = alerts.filter(
        (alert) =>
          alertBelongsToTarget(alert, target) &&
          (alert.alert_type ?? 'air_raid') === 'air_raid',
      );

      for (const alert of active) {
        await upsertAlert(env, target.scope, alert);
        storedCount += 1;
      }

      const ids = active.map((alert) => String(alert.id));
      if (ids.length === 0) {
        await env.DB.prepare(
          `UPDATE alert_events
           SET ended_at = ?
           WHERE scope = ? AND source_key = 'alerts_in_ua' AND alert_type = 'air_raid' AND ended_at IS NULL`,
        ).bind(now, target.scope).run();
      } else {
        const placeholders = ids.map(() => '?').join(', ');
        await env.DB.prepare(
          `UPDATE alert_events
           SET ended_at = ?
           WHERE scope = ?
             AND source_key = 'alerts_in_ua'
             AND alert_type = 'air_raid'
             AND ended_at IS NULL
             AND external_id NOT IN (${placeholders})`,
        ).bind(now, target.scope, ...ids).run();
      }
    }

    await stateSet(env, 'alerts_in_ua_last_active_success', now);
    await finishSync(env, syncId, 'success', alerts.length, storedCount);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await finishSync(env, syncId, 'error', 0, 0, message);
    throw error;
  }
}

async function syncHistory(env: Env) {
  const syncId = await beginSync(env, 'alerts_in_ua', 'history');

  try {
    let fetchedCount = 0;
    let storedCount = 0;

    for (const target of targets) {
      const result = await fetchAlerts(
        env,
        `${ALERTS_API_BASE}/regions/${target.uid}/alerts/month_ago.json`,
      );
      const alerts = result.data?.alerts ?? [];
      fetchedCount += alerts.length;

      for (const alert of alerts) {
        if ((alert.alert_type ?? 'air_raid') !== 'air_raid') continue;
        await upsertAlert(env, target.scope, alert);
        storedCount += 1;
      }
    }

    await stateSet(env, 'alerts_in_ua_history_bootstrapped', new Date().toISOString());
    await stateSet(env, 'alerts_in_ua_last_history_success', new Date().toISOString());
    await finishSync(env, syncId, 'success', fetchedCount, storedCount);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await finishSync(env, syncId, 'error', 0, 0, message);
    throw error;
  }
}


const KYIV_CITY_HISTORY_API = 'https://kyiv.digital/open-api/air-alert/history';
const KYIV_CITY_STATE_API = 'https://kyiv.digital/open-api/air-alert/state';
const KYIV_CITY_DATA_PAGE =
  'https://data.kyivcity.gov.ua/dataset/statystyka-povitrianykh-tryvoh-u-misti-kyievi-dep-municipal/resource/cbf3758e-031c-42b0-a477-e731cd79b261';
const KOVA_PUBLIC_FEED = 'https://t.me/s/kyivoda';

function officialThreats(causes: unknown): string[] {
  const values = Array.isArray(causes) ? causes : [causes];
  const normalized = values.map((value) => String(value ?? '').toLowerCase());
  const threats = new Set<string>();

  for (const value of normalized) {
    if (value.includes('drone')) threats.add('uav');
    if (value.includes('missile')) threats.add('unknown');
  }

  return [...threats];
}

function timeZoneOffsetMs(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);

  const map = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  const wallAsUtc = Date.UTC(
    Number(map.year),
    Number(map.month) - 1,
    Number(map.day),
    Number(map.hour),
    Number(map.minute),
    Number(map.second),
  );

  return wallAsUtc - date.getTime();
}

function parseKyivLocal(value: string) {
  const match = value.match(
    /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})$/,
  );
  if (!match) return null;

  const wall = Date.UTC(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
    Number(match[4]),
    Number(match[5]),
    Number(match[6]),
  );

  let utc = wall;
  for (let i = 0; i < 2; i += 1) {
    utc = wall - timeZoneOffsetMs(new Date(utc), 'Europe/Kyiv');
  }

  return new Date(utc).toISOString();
}


function officialUpsertStatement(
  env: Env,
  data: {
    externalId: string;
    scope: Scope;
    startedAt: string;
    endedAt: string | null;
    sourceKey: string;
    sourceUrl: string;
    adminArea: string;
    threatTypes?: string[];
    alertLevel?: AlertLevel;
  },
) {
  return env.DB.prepare(
    `INSERT INTO alert_events (external_id, scope, started_at, ended_at, local_date, alert_type,
       threat_types_json, source_key, source_url, admin_area, alert_level)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(scope, external_id) DO UPDATE SET
       started_at = excluded.started_at,
       ended_at = COALESCE(excluded.ended_at, alert_events.ended_at),
       local_date = excluded.local_date,
       threat_types_json = CASE WHEN excluded.threat_types_json <> '[]' THEN excluded.threat_types_json ELSE alert_events.threat_types_json END,
       source_key = excluded.source_key, source_url = excluded.source_url, admin_area = excluded.admin_area,
       alert_level = COALESCE(?, alert_events.alert_level)`,
  ).bind(
    data.externalId,
    data.scope,
    data.startedAt,
    data.endedAt,
    kyivDate(data.startedAt),
    'air_raid',
    JSON.stringify(data.threatTypes ?? []),
    data.sourceKey,
    data.sourceUrl,
    data.adminArea,
    data.alertLevel ?? 'unknown',
    data.alertLevel ?? null,
  );
}

async function upsertOfficialInterval(
  env: Env,
  data: {
    externalId: string;
    scope: Scope;
    startedAt: string;
    endedAt: string | null;
    sourceKey: string;
    sourceUrl: string;
    adminArea: string;
    threatTypes?: string[];
    alertLevel?: AlertLevel;
  },
) {
  await officialUpsertStatement(env, data).run();
}

async function batchOfficialIntervals(
  env: Env,
  intervals: Array<{
    externalId: string;
    scope: Scope;
    startedAt: string;
    endedAt: string | null;
    sourceKey: string;
    sourceUrl: string;
    adminArea: string;
    threatTypes?: string[];
    alertLevel?: AlertLevel;
  }>,
) {
  const chunkSize = 50;
  for (let index = 0; index < intervals.length; index += chunkSize) {
    const chunk = intervals.slice(index, index + chunkSize);
    await env.DB.batch(
      chunk.map((item) => officialUpsertStatement(env, item)),
    );
  }
}

interface KyivDigitalEvent {
  state: number;
  causes?: string[];
  cause?: string;
  last_cause?: string | null;
  created_at: string;
}

async function fetchKyivDigital<T>(url: string): Promise<T> {
  const response = await fetch(url, {
    headers: {
      accept: 'application/json',
      'user-agent': 'air-stat/0.3 (+https://github.com/sergiiiavt/air-stat)',
    },
  });

  if (!response.ok) {
    throw new Error(`Kyiv Digital returned HTTP ${response.status}`);
  }

  return response.json() as Promise<T>;
}


async function syncKyivCityHistory(env: Env) {
  const syncId = await beginSync(env, 'kyiv_open_data', 'history');
  await stateSet(
    env,
    'kyiv_open_data_bootstrap_running',
    new Date().toISOString(),
  );

  try {
    const payload = await fetchKyivDigital<{ items?: KyivDigitalEvent[] }>(
      KYIV_CITY_HISTORY_API,
    );
    const items = payload.items ?? [];
    const ordered = normalizeKyivEvents(items);

    let open:
      | { startedAt: string; threats: Set<string>; causes: Set<string>; level: AlertLevel }
      | null = null;

    const intervals: Array<{
      externalId: string;
      scope: Scope;
      startedAt: string;
      endedAt: string | null;
      sourceKey: string;
      sourceUrl: string;
      adminArea: string;
      threatTypes: string[];
      alertLevel: AlertLevel;
    }> = [];

    for (const item of ordered) {
      if (item.state === 1) {
        if (!open) {
          open = {
            startedAt: item.at,
            threats: new Set(officialThreats(item.causes)),
            causes: new Set(item.causes),
            level: item.level,
          };
        } else {
          for (const threat of officialThreats(item.causes)) {
            open.threats.add(threat);
          }
          for (const cause of item.causes) open.causes.add(cause);
          open.level = alertLevelFromCauses([...open.causes]);
        }
        continue;
      }

      if (item.state === 0 && open) {
        intervals.push({
          externalId: `kyiv-open:${open.startedAt}`,
          scope: 'kyiv-city',
          startedAt: open.startedAt,
          endedAt: item.at,
          sourceKey: 'kyiv_open_data',
          sourceUrl: KYIV_CITY_DATA_PAGE,
          adminArea: 'Kyiv City',
          threatTypes: [...open.threats],
          alertLevel: open.level,
        });
        open = null;
      }
    }

    if (open) {
      intervals.push({
        externalId: `kyiv-open:${open.startedAt}`,
        scope: 'kyiv-city',
        startedAt: open.startedAt,
        endedAt: null,
        sourceKey: 'kyiv_open_data',
        sourceUrl: KYIV_CITY_DATA_PAGE,
        adminArea: 'Kyiv City',
        threatTypes: [...open.threats],
        alertLevel: open.level,
      });
    }

    if (items.length > 0 && intervals.length === 0) {
      throw new Error(
        'Kyiv Digital returned history but no alert intervals could be paired',
      );
    }

    await batchOfficialIntervals(env, intervals);

    const now = new Date().toISOString();
    await stateSet(env, 'kyiv_open_data_bootstrapped', now);
    await stateSet(env, 'kyiv_open_data_last_history_success', now);
    await stateSet(env, 'kyiv_alert_levels_history_revision', '1');
    await finishSync(
      env,
      syncId,
      'success',
      items.length,
      intervals.length,
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await finishSync(env, syncId, 'error', 0, 0, message);
    throw error;
  } finally {
    await stateSet(env, 'kyiv_open_data_bootstrap_running', '');
  }
}

async function syncKyivCityState(env: Env) {
  const syncId = await beginSync(env, 'kyiv_open_data', 'current');

  try {
    const payload = await fetchKyivDigital<{
      current?: KyivDigitalEvent;
      stats?: { total_alerts?: number; total_lasts_for?: number };
    }>(KYIV_CITY_STATE_API);

    const current = payload.current;
    if (!current) {
      await finishSync(
        env,
        syncId,
        'error',
        0,
        0,
        'Kyiv Digital current state is missing',
      );
      return;
    }

    const eventAt = parseKyivLocal(current.created_at);
    if (!eventAt) {
      throw new Error(
        `Kyiv Digital returned invalid local timestamp: ${current.created_at}`,
      );
    }

    if (current.state === 1) {
      await upsertOfficialInterval(env, {
        externalId: `kyiv-open:${eventAt}`,
        scope: 'kyiv-city',
        startedAt: eventAt,
        endedAt: null,
        sourceKey: 'kyiv_open_data',
        sourceUrl: KYIV_CITY_DATA_PAGE,
        adminArea: 'Kyiv City',
        threatTypes: officialThreats(current.causes),
      });
      const observedAt = new Date().toISOString();
      const level = alertLevelFromCauses(current.causes ?? current.cause, current.last_cause);
      const last = await env.DB.prepare(
        `SELECT id, alert_level, last_observed_at FROM kyiv_alert_level_observations
         WHERE episode_started_at = ? ORDER BY observed_at DESC LIMIT 1`,
      ).bind(eventAt).first<{ id: number; alert_level: AlertLevel; last_observed_at: string }>();
      if (last && last.alert_level === level &&
          Date.parse(observedAt) - Date.parse(last.last_observed_at) <= LEVEL_OBSERVATION_TTL_MS) {
        await env.DB.prepare(
          'UPDATE kyiv_alert_level_observations SET last_observed_at = MAX(last_observed_at, ?), causes_json = ? WHERE id = ?',
        ).bind(observedAt, JSON.stringify(current.causes ?? []), last.id).run();
      } else {
        await env.DB.prepare(
          `INSERT OR IGNORE INTO kyiv_alert_level_observations
             (episode_started_at, observed_at, last_observed_at, alert_level, causes_json)
           VALUES (?, ?, ?, ?, ?)`,
        ).bind(eventAt, observedAt, observedAt, level, JSON.stringify(current.causes ?? [])).run();
      }
    } else if (current.state === 0) {
      await env.DB.prepare(
        `UPDATE alert_events
         SET ended_at = ?
         WHERE scope = 'kyiv-city'
           AND source_key = 'kyiv_open_data'
           AND admin_area = 'Kyiv City'
           AND ended_at IS NULL
           AND started_at <= ?`,
      ).bind(eventAt, eventAt).run();
    }

    await stateSet(
      env,
      'kyiv_open_data_last_current_success',
      new Date().toISOString(),
    );
    await finishSync(env, syncId, 'success', 1, 1);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await finishSync(env, syncId, 'error', 0, 0, message);
    throw error;
  }
}

function decodeTelegramText(html: string) {
  return html
    .replace(/<br\s*\/?>(?=.)/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_m, value: string) => String.fromCodePoint(Number(value)))
    .replace(/\s+/g, ' ')
    .trim();
}

interface KovaPost {
  id: string;
  time: string;
  text: string;
  url: string;
}

function parseKovaPosts(html: string) {
  const posts: KovaPost[] = [];
  const chunks = html.split(/data-post="/i).slice(1);

  for (const chunk of chunks) {
    const id = chunk.split('"', 1)[0];
    const timeMatch = chunk.match(/<time[^>]*datetime="([^"]+)"/i);
    const textMatch = chunk.match(/tgme_widget_message_text[^>]*>([\s\S]*?)<\/div>/i);
    if (!id || !timeMatch || !textMatch) continue;

    const parsed = new Date(timeMatch[1]);
    if (Number.isNaN(parsed.getTime())) continue;

    posts.push({
      id,
      time: parsed.toISOString(),
      text: decodeTelegramText(textMatch[1]),
      url: 'https://t.me/' + id,
    });
  }

  return posts.sort((a, b) => a.time.localeCompare(b.time));
}

// The plain public feed, not a Telegram search: searching "повітряна тривога"
// omits every clear post without the "тривога досі триває у…" footer, i.e. the
// final clear of each episode and all whole-oblast clears.
async function fetchKovaPage(before?: number) {
  const url = new URL(KOVA_PUBLIC_FEED);
  if (before) url.searchParams.set('before', String(before));

  const response = await fetch(url.toString(), {
    headers: { accept: 'text/html', 'user-agent': 'air-stat/0.5' },
  });
  if (!response.ok) throw new Error('KOVA Telegram returned HTTP ' + response.status);
  return parseKovaPosts(await response.text());
}

const KOVA_CURRENT_CHECKPOINT_KEY = 'kova_telegram_feed_last_post';
const KOVA_CURRENT_MAX_PAGES = 4;

// Reads newest-first pages until the previously processed post is reached, so
// a missed cron tick or a burst of posts cannot skip a clear message.
async function fetchKovaPostsSinceCheckpoint(env: Env) {
  const checkpoint = Number(await stateGet(env, KOVA_CURRENT_CHECKPOINT_KEY)) || null;
  const byId = new Map<string, KovaPost>();
  let before: number | undefined;

  for (let page = 0; page < KOVA_CURRENT_MAX_PAGES; page += 1) {
    const posts = await fetchKovaPage(before);
    for (const post of posts) byId.set(post.id, post);

    const numbers = posts
      .map((post) => kovaPostNumber(post.id))
      .filter((value): value is number => value !== null);
    if (!checkpoint || numbers.length === 0) break;
    const oldest = Math.min(...numbers);
    if (oldest <= checkpoint + 1 || oldest === before) break;
    before = oldest;
  }

  const posts = [...byId.values()].sort((a, b) =>
    a.time === b.time
      ? (kovaPostNumber(a.id) ?? 0) - (kovaPostNumber(b.id) ?? 0)
      : a.time.localeCompare(b.time),
  );
  const newest = Math.max(0, ...posts.map((post) => kovaPostNumber(post.id) ?? 0));
  return { posts, newest: newest > (checkpoint ?? 0) ? newest : checkpoint };
}

async function syncKovaOblastFeed(env: Env) {
  const syncId = await beginSync(env, 'kova_telegram', 'current');
  try {
    const { posts, newest } = await fetchKovaPostsSinceCheckpoint(env);
    let stored = 0;

    for (const post of posts) {
      const event = kovaAlertEvent(post.text);
      if (!event) continue;

      if (event.kind === 'clear') {
        if (event.adminArea === KOVA_OBLAST_AREA) {
          await env.DB.prepare(
            "UPDATE alert_events SET ended_at = ? WHERE scope = 'kyiv-oblast' AND source_key = 'kova_telegram' AND ended_at IS NULL AND started_at <= ?",
          ).bind(post.time, post.time).run();
        } else {
          await env.DB.prepare(
            "UPDATE alert_events SET ended_at = ? WHERE scope = 'kyiv-oblast' AND source_key = 'kova_telegram' AND admin_area = ? AND ended_at IS NULL AND started_at <= ?",
          ).bind(post.time, event.adminArea, post.time).run();
        }
        continue;
      }

      const wholeOblast = event.adminArea === KOVA_OBLAST_AREA;
      for (const adminArea of kovaStartAreas(event)) {
        await upsertOfficialInterval(env, {
          externalId: kovaIntervalExternalId(post.id, adminArea, wholeOblast),
          scope: 'kyiv-oblast',
          startedAt: post.time,
          endedAt: null,
          sourceKey: 'kova_telegram',
          sourceUrl: post.url,
          adminArea,
          threatTypes: kovaThreatTypes(post.text),
        });
        stored += 1;
      }
    }

    if (newest) await stateSet(env, KOVA_CURRENT_CHECKPOINT_KEY, String(newest));
    await stateSet(env, 'kova_telegram_last_success', new Date().toISOString());
    await finishSync(env, syncId, 'success', posts.length, stored);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await finishSync(env, syncId, 'error', 0, 0, message);
    throw error;
  }
}

const KOVA_HISTORY_LOOKBACK_DAYS = 190;
// The plain feed carries every channel post (~150/day), so a 190-day replay
// needs far more pages than the old search-filtered archive did.
const KOVA_HISTORY_MAX_PAGES = 2500;
const KOVA_HISTORY_PAGES_PER_RUN = 8;
// v4 replays the plain feed so footer-less clear posts are finally included.
const KOVA_HISTORY_PROGRESS_KEY = 'kova_telegram_history_v4_progress';

interface KovaHistoryProgress {
  version: 4;
  phase: 'collecting' | 'rebuilding' | 'complete';
  cutoffAt: string;
  before: number | null;
  pagesFetched: number;
  postsFetched: number;
  intervalsStored: number;
  startedAt: string;
  updatedAt: string;
  completedAt: string | null;
  lastPageOldestAt: string | null;
  truncated?: boolean;
  lastError: string | null;
}

function newKovaHistoryProgress(): KovaHistoryProgress {
  const now = new Date();
  return {
    version: 4,
    phase: 'collecting',
    cutoffAt: new Date(
      now.getTime() - KOVA_HISTORY_LOOKBACK_DAYS * 24 * 60 * 60 * 1000,
    ).toISOString(),
    before: null,
    pagesFetched: 0,
    postsFetched: 0,
    intervalsStored: 0,
    startedAt: now.toISOString(),
    updatedAt: now.toISOString(),
    completedAt: null,
    lastPageOldestAt: null,
    truncated: false,
    lastError: null,
  };
}

async function loadKovaHistoryProgress(env: Env) {
  const raw = await stateGet(env, KOVA_HISTORY_PROGRESS_KEY);
  if (!raw) return newKovaHistoryProgress();

  try {
    const parsed = JSON.parse(raw) as KovaHistoryProgress;
    if (
      parsed.version === 4 &&
      ['collecting', 'rebuilding', 'complete'].includes(parsed.phase) &&
      typeof parsed.cutoffAt === 'string' &&
      typeof parsed.pagesFetched === 'number' &&
      typeof parsed.postsFetched === 'number'
    ) {
      return parsed;
    }
  } catch {
    // Invalid/stale state is replaced by a fresh v4 campaign below.
  }

  return newKovaHistoryProgress();
}

async function saveKovaHistoryProgress(env: Env, progress: KovaHistoryProgress) {
  progress.updatedAt = new Date().toISOString();
  await stateSet(env, KOVA_HISTORY_PROGRESS_KEY, JSON.stringify(progress));
}

const KOVA_HISTORY_LOCK_KEY = 'kova_telegram_history_v4_lock';

async function acquireKovaHistoryLock(env: Env) {
  const now = Date.now();
  const staleBefore = now - 55_000;

  await env.DB.prepare(
    `INSERT OR IGNORE INTO ingestion_state(key, value, updated_at)
     VALUES (?, '', CURRENT_TIMESTAMP)`,
  ).bind(KOVA_HISTORY_LOCK_KEY).run();

  const result = await env.DB.prepare(
    `UPDATE ingestion_state
     SET value = ?, updated_at = CURRENT_TIMESTAMP
     WHERE key = ?
       AND (
         value = ''
         OR CAST(value AS INTEGER) < ?
       )`,
  ).bind(String(now), KOVA_HISTORY_LOCK_KEY, staleBefore).run();

  return Number(result.meta.changes ?? 0) > 0;
}

async function releaseKovaHistoryLock(env: Env) {
  await stateSet(env, KOVA_HISTORY_LOCK_KEY, '');
}

function kovaHistoryPostStatement(env: Env, post: KovaPost) {
  return env.DB.prepare(
    `INSERT INTO kova_history_posts(post_id, post_number, published_at, text, url)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(post_id) DO UPDATE SET
       post_number = excluded.post_number,
       published_at = excluded.published_at,
       text = excluded.text,
       url = excluded.url`,
  ).bind(
    post.id,
    kovaPostNumber(post.id),
    post.time,
    post.text,
    post.url,
  );
}

async function storeKovaHistoryPosts(env: Env, posts: KovaPost[]) {
  const chunkSize = 50;
  for (let index = 0; index < posts.length; index += chunkSize) {
    await env.DB.batch(
      posts.slice(index, index + chunkSize).map((post) =>
        kovaHistoryPostStatement(env, post),
      ),
    );
  }
}

async function rebuildKovaHistoryIntervals(
  env: Env,
  progress: KovaHistoryProgress,
) {
  const staged = await env.DB.prepare(
    `SELECT post_id, published_at, text, url
     FROM kova_history_posts
     WHERE published_at >= ?
     ORDER BY published_at ASC, post_number ASC`,
  ).bind(progress.cutoffAt).all<{
    post_id: string;
    published_at: string;
    text: string;
    url: string;
  }>();

  const intervals = buildKovaIntervals(
    staged.results.map((row) => ({
      id: row.post_id,
      time: row.published_at,
      text: row.text,
      url: row.url,
    })),
    { nowMs: Date.now() },
  ).map((interval) => ({
    ...interval,
    scope: 'kyiv-oblast' as Scope,
    sourceKey: 'kova_telegram',
  }));

  const preserveRecentFrom = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  await env.DB.prepare(
    `DELETE FROM alert_events
     WHERE scope = 'kyiv-oblast'
       AND source_key = 'kova_telegram'
       AND started_at >= ?
       AND started_at < ?`,
  ).bind(progress.cutoffAt, preserveRecentFrom).run();

  await batchOfficialIntervals(env, intervals);
  return intervals.length;
}

async function syncKovaOblastHistory(env: Env) {
  const progress = await loadKovaHistoryProgress(env);
  if (progress.phase === 'complete') return;
  if (!(await acquireKovaHistoryLock(env))) return;

  const syncId = await beginSync(env, 'kova_telegram', 'history-v4');

  try {
    progress.lastError = null;

    if (progress.phase === 'collecting') {
      const cutoffMs = new Date(progress.cutoffAt).getTime();

      for (
        let page = 0;
        page < KOVA_HISTORY_PAGES_PER_RUN && progress.phase === 'collecting';
        page += 1
      ) {
        if (progress.pagesFetched >= KOVA_HISTORY_MAX_PAGES) {
          // Finish with what was collected instead of throwing on every tick
          // forever. The gap is reported, not retried into a hot loop.
          progress.phase = 'rebuilding';
          progress.truncated = true;
          progress.lastError =
            `KOVA history stopped at the ${KOVA_HISTORY_MAX_PAGES}-page safety limit ` +
            `before reaching the ${KOVA_HISTORY_LOOKBACK_DAYS}-day cutoff ` +
            `(oldest post seen ${progress.lastPageOldestAt ?? 'unknown'}); ` +
            'older oblast alert history is incomplete.';
          await saveKovaHistoryProgress(env, progress);
          break;
        }

        const posts = await fetchKovaPage(progress.before ?? undefined);
        if (posts.length === 0) {
          progress.phase = 'rebuilding';
          await saveKovaHistoryProgress(env, progress);
          break;
        }

        // The plain feed also carries news posts; only alert-state posts are staged.
        await storeKovaHistoryPosts(env, posts.filter((post) => kovaAlertEvent(post.text) !== null));
        progress.pagesFetched += 1;
        progress.postsFetched += posts.length;

        const numericIds = posts
          .map((post) => kovaPostNumber(post.id))
          .filter((id): id is number => id !== null);
        const nextBefore = numericIds.length ? Math.min(...numericIds) : null;
        const oldestAt = posts.reduce(
          (oldest, post) => post.time < oldest ? post.time : oldest,
          posts[0].time,
        );

        progress.lastPageOldestAt = oldestAt;

        if (new Date(oldestAt).getTime() <= cutoffMs) {
          progress.phase = 'rebuilding';
        } else if (nextBefore === null || nextBefore === progress.before) {
          progress.phase = 'rebuilding';
        } else {
          progress.before = nextBefore;
        }

        await saveKovaHistoryProgress(env, progress);
      }
    }

    if (progress.phase === 'rebuilding') {
      progress.intervalsStored = await rebuildKovaHistoryIntervals(env, progress);
      progress.phase = 'complete';
      progress.completedAt = new Date().toISOString();
      // A truncated campaign keeps its explanation visible in /api/status.
      if (!progress.truncated) progress.lastError = null;
      await saveKovaHistoryProgress(env, progress);
      await stateSet(env, 'kova_telegram_last_history_success', progress.completedAt);
    }

    await finishSync(
      env,
      syncId,
      'success',
      progress.postsFetched,
      progress.intervalsStored,
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    progress.lastError = message;
    await saveKovaHistoryProgress(env, progress);
    await finishSync(env, syncId, 'error', progress.postsFetched, 0, message);
    throw error;
  } finally {
    await releaseKovaHistoryLock(env);
  }
}


function isHttpUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:';
  } catch {
    return false;
  }
}

function validResearchDocument(value: unknown): value is ResearchDocument {
  if (!value || typeof value !== 'object') return false;
  const doc = value as Record<string, unknown>;
  if (doc.schemaVersion !== 1 || !isDate(String(doc.date ?? ''))) return false;
  if (typeof doc.generatedAt !== 'string' || Number.isNaN(new Date(doc.generatedAt).getTime())) {
    return false;
  }
  if (!Array.isArray(doc.attacks) || !Array.isArray(doc.incidents)) return false;

  const sourceOk = (source: unknown) => {
    if (!source || typeof source !== 'object') return false;
    const item = source as Record<string, unknown>;
    return (
      typeof item.publisher === 'string' &&
      ['official', 'media', 'local'].includes(String(item.type)) &&
      isHttpUrl(item.url)
    );
  };

  const localizationsOk = (value: unknown) => {
    if (value === undefined) return true;
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false;

    for (const [locale, localizedValue] of Object.entries(value as Record<string, unknown>)) {
      if (!['en', 'uk'].includes(locale)) return false;
      if (!localizedValue || typeof localizedValue !== 'object' || Array.isArray(localizedValue)) {
        return false;
      }

      const localized = localizedValue as Record<string, unknown>;
      if (localized.areaName !== undefined && typeof localized.areaName !== 'string') return false;
      if (localized.summary !== undefined && typeof localized.summary !== 'string') return false;
      if (
        localized.sourceLocationText !== undefined &&
        localized.sourceLocationText !== null &&
        typeof localized.sourceLocationText !== 'string'
      ) return false;
      if (localized.damage !== undefined) {
        if (!Array.isArray(localized.damage)) return false;
        for (const damage of localized.damage) {
          if (!damage || typeof damage !== 'object' || Array.isArray(damage)) return false;
          const item = damage as Record<string, unknown>;
          if (item.type !== undefined && typeof item.type !== 'string') return false;
          if (item.description !== undefined && typeof item.description !== 'string') return false;
        }
      }
    }

    return true;
  };

  const attackCasualtiesOk = (value: unknown) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
    const casualties = value as Record<string, unknown>;
    const status = String(casualties.status ?? '');

    if (status === 'unknown') {
      return casualties.killed === null && casualties.injured === null;
    }

    return (
      ['reported', 'confirmed', 'final'].includes(status) &&
      Number.isInteger(casualties.killed) &&
      Number(casualties.killed) >= 0 &&
      Number.isInteger(casualties.injured) &&
      Number(casualties.injured) >= 0
    );
  };

  for (const attack of doc.attacks as Array<Record<string, unknown>>) {
    if (
      !attack ||
      typeof attack.id !== 'string' ||
      !['kyiv-city', 'kyiv-oblast'].includes(String(attack.scope)) ||
      !isDate(String(attack.date ?? '')) ||
      !Array.isArray(attack.threatTypes) ||
      typeof attack.summary !== 'string' ||
      !['provisional', 'confirmed', 'final'].includes(String(attack.verification)) ||
      !['low', 'medium', 'high'].includes(String(attack.confidence)) ||
      !attackCasualtiesOk(attack.casualties) ||
      !Array.isArray(attack.sources) ||
      attack.sources.length === 0 ||
      !attack.sources.every(sourceOk)
    ) {
      return false;
    }
  }

  for (const incident of doc.incidents as Array<Record<string, unknown>>) {
    const area = incident?.area as Record<string, unknown> | undefined;
    const map = area?.map as Record<string, unknown> | undefined;
    const casualties = incident?.casualties as Record<string, unknown> | undefined;
    const lat = Number(map?.lat);
    const lng = Number(map?.lng);

    if (
      !incident ||
      typeof incident.id !== 'string' ||
      !['kyiv-city', 'kyiv-oblast'].includes(String(incident.scope)) ||
      !isDate(String(incident.date ?? '')) ||
      !area ||
      typeof area.name !== 'string' ||
      ![
        'city',
        'oblast',
        'district',
        'raion',
        'hromada',
        'settlement',
        'neighborhood',
        'street',
        'address',
      ].includes(String(area.level)) ||
      !map ||
      !Number.isFinite(lat) ||
      !Number.isFinite(lng) ||
      lat < 49.5 ||
      lat > 52.0 ||
      lng < 28.5 ||
      lng > 32.5 ||
      ![
        'city-centroid',
        'oblast-centroid',
        'district-centroid',
        'raion-centroid',
        'hromada-centroid',
        'settlement-centroid',
        'neighborhood-centroid',
        'street-segment',
        'address-generalized',
        'address-point',
      ].includes(String(map.precision)) ||
      typeof incident.summary !== 'string' ||
      !localizationsOk(incident.localizations) ||
      !attackCasualtiesOk(casualties) ||
      !['provisional', 'confirmed', 'final'].includes(String(incident.verification)) ||
      !['low', 'medium', 'high'].includes(String(incident.confidence)) ||
      !Array.isArray(incident.sources) ||
      incident.sources.length === 0 ||
      !incident.sources.every(sourceOk)
    ) {
      return false;
    }
  }

  return true;
}

async function sha256Hex(textValue: string) {
  const bytes = new TextEncoder().encode(textValue);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

function sourceKey(source: ResearchSource) {
  const slug = source.publisher
    .toLocaleLowerCase('en-US')
    .replace(/[^a-z0-9а-яіїєґ]+/giu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 70);
  return `research:${source.type}:${slug || 'source'}`;
}

function sourceType(source: ResearchSource) {
  if (source.url.includes('t.me/')) return 'telegram';
  if (source.type === 'official') return 'official_site';
  return 'media';
}

async function ensureResearchSourceItem(
  env: Env,
  source: ResearchSource,
  documentDate: string,
) {
  const key = sourceKey(source);
  const baseUrl = new URL(source.url).origin;
  const authorityRank = source.type === 'official' ? 1 : source.type === 'media' ? 2 : 3;

  await env.DB.prepare(
    `INSERT INTO sources(key, name, base_url, source_type, authority_rank, enabled)
     VALUES (?, ?, ?, ?, ?, 1)
     ON CONFLICT(key) DO UPDATE SET
       name = excluded.name,
       base_url = excluded.base_url,
       source_type = excluded.source_type,
       authority_rank = excluded.authority_rank,
       enabled = 1`,
  ).bind(
    key,
    source.publisher,
    baseUrl,
    sourceType(source),
    authorityRank,
  ).run();

  const sourceRow = await env.DB.prepare(
    'SELECT id FROM sources WHERE key = ?',
  ).bind(key).first<{ id: number }>();
  if (!sourceRow) throw new Error(`Source row missing after upsert: ${key}`);

  const rawText = source.note?.trim() || `Research evidence for ${documentDate}`;
  const contentHash = await sha256Hex(
    [source.url, source.publishedAt ?? '', rawText].join('|'),
  );

  await env.DB.prepare(
    `INSERT OR IGNORE INTO source_items(
       source_id, external_id, url, published_at, title, raw_text, content_hash
     ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).bind(
    sourceRow.id,
    null,
    source.url,
    source.publishedAt ?? null,
    source.publisher,
    rawText,
    contentHash,
  ).run();

  const item = await env.DB.prepare(
    'SELECT id FROM source_items WHERE source_id = ? AND content_hash = ?',
  ).bind(sourceRow.id, contentHash).first<{ id: number }>();
  if (!item) throw new Error('Source item missing after upsert');
  return item.id;
}

async function importResearchDocument(env: Env, doc: ResearchDocument) {
  const attackDbIds = new Map<string, number>();

  for (const attack of doc.attacks) {
    await env.DB.prepare(
      `INSERT INTO attacks(
         external_id, attack_date, scope, started_at, ended_at,
         threat_types_json, summary, verification, confidence,
         killed, injured, casualty_status, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
       ON CONFLICT(external_id) DO UPDATE SET
         attack_date = excluded.attack_date,
         scope = excluded.scope,
         started_at = excluded.started_at,
         ended_at = excluded.ended_at,
         threat_types_json = excluded.threat_types_json,
         summary = excluded.summary,
         verification = excluded.verification,
         confidence = excluded.confidence,
         killed = excluded.killed,
         injured = excluded.injured,
         casualty_status = excluded.casualty_status,
         updated_at = CURRENT_TIMESTAMP`,
    ).bind(
      attack.id,
      attack.date,
      attack.scope,
      attack.startedAt ?? null,
      attack.endedAt ?? null,
      JSON.stringify(attack.threatTypes ?? []),
      attack.summary,
      attack.verification,
      attack.confidence,
      attack.casualties.killed ?? 0,
      attack.casualties.injured ?? 0,
      attack.casualties.status,
    ).run();

    const attackRow = await env.DB.prepare(
      'SELECT id FROM attacks WHERE external_id = ?',
    ).bind(attack.id).first<{ id: number }>();
    if (!attackRow) throw new Error(`Attack missing after upsert: ${attack.id}`);
    attackDbIds.set(attack.id, attackRow.id);

    await env.DB.prepare('DELETE FROM attack_sources WHERE attack_id = ?')
      .bind(attackRow.id)
      .run();

    for (const source of attack.sources) {
      const sourceItemId = await ensureResearchSourceItem(env, source, doc.date);
      await env.DB.prepare(
        'INSERT OR IGNORE INTO attack_sources(attack_id, source_item_id) VALUES (?, ?)',
      ).bind(attackRow.id, sourceItemId).run();
    }
  }

  for (const incident of doc.incidents) {
    const matchingAttacks = doc.attacks.filter(
      (attack) => attack.date === incident.date && attack.scope === incident.scope,
    );
    const resolvedAttackId =
      incident.attackId ?? (matchingAttacks.length === 1 ? matchingAttacks[0].id : null);

    const mapEligible = isMappablePrecision(incident.area.map.precision);
    const dbImpactKind = [
      'impact',
      'debris',
      'air-defense',
      'no-confirmed-impact',
      'unknown',
    ].includes(incident.impactType)
      ? incident.impactType
      : 'impact';

    const damageStrings = incident.damage.map((item) =>
      item.count === null || item.count === undefined
        ? `${item.type}: ${item.description}`
        : `${item.type} (${item.count}): ${item.description}`,
    );

    await env.DB.prepare(
      `INSERT INTO incidents(
         external_id, attack_external_id, incident_date, scope, admin_area,
         location_name, occurred_at, impact_kind, research_impact_kind, threat_types_json,
         verification, confidence, published_lat, published_lng, geo_precision,
         reported_location_text, reported_location_specificity, location_redacted,
         display_radius_m, current_summary, damage_json, localizations_json, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
       ON CONFLICT(external_id) DO UPDATE SET
         attack_external_id = excluded.attack_external_id,
         incident_date = excluded.incident_date,
         scope = excluded.scope,
         admin_area = excluded.admin_area,
         location_name = excluded.location_name,
         occurred_at = excluded.occurred_at,
         impact_kind = excluded.impact_kind,
         research_impact_kind = excluded.research_impact_kind,
         threat_types_json = excluded.threat_types_json,
         verification = excluded.verification,
         confidence = excluded.confidence,
         published_lat = excluded.published_lat,
         published_lng = excluded.published_lng,
         geo_precision = excluded.geo_precision,
         reported_location_text = excluded.reported_location_text,
         reported_location_specificity = excluded.reported_location_specificity,
         location_redacted = excluded.location_redacted,
         display_radius_m = excluded.display_radius_m,
         current_summary = excluded.current_summary,
         damage_json = excluded.damage_json,
         localizations_json = excluded.localizations_json,
         updated_at = CURRENT_TIMESTAMP`,
    ).bind(
      incident.id,
      resolvedAttackId,
      incident.date,
      incident.scope,
      canonicalAreaName(incident.area.name),
      canonicalAreaName(incident.area.name),
      incident.occurredAt ?? null,
      dbImpactKind,
      incident.impactType,
      JSON.stringify(incident.threatTypes ?? []),
      incident.verification,
      incident.confidence,
      mapEligible ? incident.area.map.lat : null,
      mapEligible ? incident.area.map.lng : null,
      incident.area.map.precision,
      incident.area.sourceLocation?.text ?? null,
      incident.area.sourceLocation?.specificity ?? null,
      incident.area.sourceLocation?.redacted ? 1 : 0,
      incident.area.map.radiusMeters ?? 0,
      incident.summary,
      JSON.stringify(incident.damage),
      JSON.stringify(incident.localizations ?? {}),
    ).run();

    const incidentRow = await env.DB.prepare(
      'SELECT id FROM incidents WHERE external_id = ?',
    ).bind(incident.id).first<{ id: number }>();
    if (!incidentRow) throw new Error(`Incident missing after upsert: ${incident.id}`);

    const sourceItemIds: number[] = [];
    for (const source of incident.sources) {
      sourceItemIds.push(
        await ensureResearchSourceItem(env, source, doc.date),
      );
    }

    await env.DB.prepare('DELETE FROM incident_sources WHERE incident_id = ?')
      .bind(incidentRow.id)
      .run();

    for (const sourceItemId of sourceItemIds) {
      await env.DB.prepare(
        'INSERT OR IGNORE INTO incident_sources(incident_id, source_item_id) VALUES (?, ?)',
      ).bind(incidentRow.id, sourceItemId).run();
    }

    if (sourceItemIds.length === 0) {
      throw new Error(`Incident has no evidence source: ${incident.id}`);
    }

    await env.DB.prepare(
      'UPDATE incident_updates SET is_current = 0 WHERE incident_id = ? AND is_current = 1',
    ).bind(incidentRow.id).run();

    await env.DB.prepare(
      `INSERT INTO incident_updates(
         incident_id, source_item_id, observed_at, killed, injured,
         damaged_objects_json, summary, is_current
       ) VALUES (?, ?, ?, ?, ?, ?, ?, 1)`,
    ).bind(
      incidentRow.id,
      sourceItemIds[0],
      doc.generatedAt,
      incident.casualties.killed,
      incident.casualties.injured,
      JSON.stringify(damageStrings),
      incident.summary,
    ).run();
  }
}

/**
 * Projects the campaign state onto the long-standing researchBackfill response
 * shape, so /progress keeps working while the control plane underneath changed
 * from a sequential publication cursor to an event-date pipeline.
 */
function summarizePipelineState(state: PipelineState) {
  const total = state.days.length;
  let completed = 0;
  let needsReview = 0;
  let retry = 0;
  let pending = 0;

  const days = state.days.map((day) => {
    const isCurrent = state.current?.date === day.date;
    let status: 'pending' | 'in_progress' | 'retry' | 'completed' | 'needs_review' | 'failed';

    if (day.status === 'done') {
      status = 'completed';
      completed += 1;
    } else if (day.status === 'needs_review') {
      status = 'needs_review';
      needsReview += 1;
    } else if (isCurrent) {
      status = 'in_progress';
    } else if ((day.rejections ?? 0) > 0 || (day.timeouts ?? 0) > 0) {
      status = 'retry';
      retry += 1;
      pending += 1;
    } else {
      status = 'pending';
      pending += 1;
    }

    return {
      date: day.date,
      status,
      attempts: (day.rejections ?? 0) + (day.timeouts ?? 0),
      completedAt: day.completedAt ?? null,
      lastError: day.lastError ?? null,
      outcome: day.outcome ?? null,
    };
  });

  const pendingRemaining = state.days.some((day) => day.status === 'pending');
  // A campaign that has never received a submission and one that stopped
  // receiving them both sit at the same percentage; only `health` separates
  // them. `stale` stays for the older shape and covers both quiet states.
  const health = campaignHealth(state);
  const stale = health === 'stalled' || health === 'no-submissions';

  return {
    campaign: state.campaign,
    mode: state.mode,
    stateVersion: state.schemaVersion,
    pipelineStatus: pendingRemaining ? 'ready' : 'complete',
    health,
    stale,
    leaseHours: state.leaseHours,
    from: state.from,
    to: state.to,
    batchSize: 1,
    maxAttempts: state.maxAttempts,
    updatedAt: state.updatedAt,
    total,
    pending,
    in_progress: state.current ? 1 : 0,
    retry,
    completed,
    needs_review: needsReview,
    failed: 0,
    completionPercent: total ? Number(((completed / total) * 100).toFixed(1)) : 0,
    // Event dates complete out of order (alert days first), so the most recent
    // completion is the one with the latest completedAt, not the latest date.
    lastCompletedDate:
      state.days
        .filter((day) => day.status === 'done' && day.completedAt)
        .sort((a, b) => String(a.completedAt).localeCompare(String(b.completedAt)))
        .at(-1)?.date ?? null,
    lastAcceptedAt: state.lastAcceptedAt,
    current: state.current,
    nextDates: state.current ? [state.current.date] : [],
    days,
  };
}

async function syncPipelineState(env: Env) {
  if (await nativeResearchAvailable(env)) {
    await refreshNativeResearchStatus(env);
    return;
  }

  try {
    const response = await fetch(RESEARCH_PIPELINE_STATE_URL, {
      headers: {
        accept: 'application/json',
        'user-agent': 'air-stat/0.7 (+https://github.com/sergiiiavt/air-stat)',
      },
      cf: { cacheTtl: 60, cacheEverything: true },
    });

    if (!response.ok) throw new Error(`Pipeline state HTTP ${response.status}`);

    const state = (await response.json()) as PipelineState;
    if (
      state.schemaVersion !== 3 ||
      state.mode !== 'event-date' ||
      !isDate(state.from) ||
      !isDate(state.to) ||
      !Number.isInteger(state.maxAttempts) ||
      !Number.isInteger(state.staleAfterHours) ||
      !Array.isArray(state.days) ||
      state.days.length === 0 ||
      !state.days.every(
        (day) =>
          day &&
          isDate(day.date) &&
          ['pending', 'done', 'needs_review'].includes(day.status) &&
          Number.isInteger(day.rejections) &&
          Number.isInteger(day.timeouts),
      ) ||
      (state.current !== null &&
        (!isDate(state.current?.date) ||
          Number.isNaN(new Date(state.current?.expiresAt).getTime()))) ||
      (state.lastAcceptedAt !== null && Number.isNaN(new Date(state.lastAcceptedAt).getTime())) ||
      Number.isNaN(new Date(state.createdAt).getTime()) ||
      Number.isNaN(new Date(state.updatedAt).getTime())
    ) {
      throw new Error('Invalid pipeline state');
    }

    await stateSet(env, 'research_backfill_status', JSON.stringify(summarizePipelineState(state)));
    await stateSet(env, 'research_backfill_last_poll', new Date().toISOString());
  } catch (error) {
    console.error('pipeline state sync failed', error);
  }
}

async function syncResearchGitHub(env: Env) {
  const syncId = await beginSync(env, 'chatgpt_research', 'github-json');

  try {
    const indexResponse = await fetch(RESEARCH_INDEX_URL, {
      headers: {
        accept: 'application/json',
        'user-agent': 'air-stat/0.4 (+https://github.com/sergiiiavt/air-stat)',
      },
      cf: { cacheTtl: 60, cacheEverything: true },
    });

    if (!indexResponse.ok) {
      throw new Error(`Research index HTTP ${indexResponse.status}`);
    }

    const index = (await indexResponse.json()) as ResearchIndex;
    if (
      index.schemaVersion !== 1 ||
      !Array.isArray(index.files) ||
      !index.files.every(
        (entry) =>
          entry &&
          typeof entry.path === 'string' &&
          typeof entry.revision === 'string' &&
          /^data\/\d{4}\/\d{2}\/\d{4}-\d{2}-\d{2}\.json$/.test(entry.path),
      )
    ) {
      throw new Error('Invalid research index');
    }

    let imported = 0;
    const failedPaths: string[] = [];

    for (const entry of index.files) {
      // Each file is isolated: one invalid document or one stale raw-GitHub
      // response must not stop every file behind it in the manifest.
      try {
        const existing = await env.DB.prepare(
          'SELECT manifest_revision FROM research_files WHERE path = ?',
        ).bind(entry.path).first<{ manifest_revision: string }>();

        if (existing?.manifest_revision === entry.revision) continue;

        const response = await fetch(`${RESEARCH_RAW_BASE}${entry.path}`, {
          headers: {
            accept: 'application/json',
            'user-agent': 'air-stat/0.4 (+https://github.com/sergiiiavt/air-stat)',
          },
          cf: { cacheTtl: 60, cacheEverything: true },
        });

        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`);
        }

        const raw = await response.text();
        const parsed = JSON.parse(raw) as unknown;
        if (!validResearchDocument(parsed)) {
          throw new Error('runtime research validation failed');
        }
        if (parsed.generatedAt !== entry.revision) {
          throw new Error('manifest revision mismatch');
        }

        await importResearchDocument(env, parsed);

        await env.DB.prepare(
          `INSERT INTO research_files(
             path, manifest_revision, content_sha, document_date, imported_at
           ) VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
           ON CONFLICT(path) DO UPDATE SET
             manifest_revision = excluded.manifest_revision,
             content_sha = excluded.content_sha,
             document_date = excluded.document_date,
             imported_at = CURRENT_TIMESTAMP`,
        ).bind(
          entry.path,
          entry.revision,
          await sha256Hex(raw),
          parsed.date,
        ).run();

        imported += 1;
      } catch (fileError) {
        const message = fileError instanceof Error ? fileError.message : String(fileError);
        failedPaths.push(`${entry.path} (${message})`);
        console.error('research file import failed', entry.path, message);
      }
    }

    // Always recorded, so a persistently failing file retries on the normal
    // 10-minute cadence instead of on every minute tick.
    await stateSet(env, 'research_last_poll', new Date().toISOString());
    await syncPipelineState(env);

    if (failedPaths.length) {
      await finishSync(
        env,
        syncId,
        'error',
        index.files.length,
        imported,
        `Failed research file(s): ${failedPaths.join('; ')}`,
      );
      return;
    }

    await finishSync(env, syncId, 'success', index.files.length, imported);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await stateSet(env, 'research_last_poll', new Date().toISOString());
    await finishSync(env, syncId, 'error', 0, 0, message);
    throw error;
  }
}

async function maybeSyncResearchGitHub(env: Env) {
  const last = await stateGet(env, 'research_last_poll');
  const lastMs = last ? new Date(last).getTime() : Number.NaN;
  if (Number.isFinite(lastMs) && Date.now() - lastMs < 10 * 60 * 1000) {
    return;
  }
  await syncResearchGitHub(env);
}

async function runMinuteCollectors(env: Env) {
  const tasks: Promise<unknown>[] = [
    syncKyivCityState(env),
    syncKovaOblastFeed(env),
    syncKovaOblastHistory(env),
    maybeSyncResearchGitHub(env),
  ];

  if (env.ALERTS_IN_UA_API) {
    tasks.push(syncActive(env));
  }

  const [bootstrapped, bootstrapRunning, levelRevision] = await Promise.all([
    stateGet(env, 'kyiv_open_data_bootstrapped'),
    stateGet(env, 'kyiv_open_data_bootstrap_running'),
    stateGet(env, 'kyiv_alert_levels_history_revision'),
  ]);

  const runningAt = bootstrapRunning
    ? new Date(bootstrapRunning).getTime()
    : Number.NaN;
  const runningIsFresh =
    Number.isFinite(runningAt) &&
    Date.now() - runningAt < 15 * 60 * 1000;

  if ((!bootstrapped || levelRevision !== '1') && !runningIsFresh) {
    tasks.push(syncKyivCityHistory(env));
  }

  const results = await Promise.allSettled(tasks);
  for (const result of results) {
    if (result.status === 'rejected') {
      console.error('minute collector failed', result.reason);
    }
  }
}

async function runDailyCollectors(env: Env) {
  const tasks: Promise<unknown>[] = [
    syncKyivCityHistory(env),
    syncKovaOblastFeed(env),
    syncKovaOblastHistory(env),
    syncResearchGitHub(env),
  ];

  if (env.ALERTS_IN_UA_API) {
    tasks.push(syncHistory(env));
  }

  const results = await Promise.allSettled(tasks);

  for (const result of results) {
    if (result.status === 'rejected') {
      console.error('daily collector failed', result.reason);
    }
  }
}


async function runScheduledDaily(env: Env) {
  const results = await Promise.allSettled([
    runDailyCollectors(env),
    runNativeDailyResearch(env),
  ]);
  for (const result of results) {
    if (result.status === 'rejected') {
      console.error('scheduled daily task failed', result.reason);
    }
  }
}

async function runScheduledMinute(env: Env) {
  const results = await Promise.allSettled([
    runMinuteCollectors(env),
    runNativeBackfill(env),
    runNativeDailyResearch(env),
    // Once an hour: IndexNow submission for the day, retried until it succeeds.
    ...(new Date().getUTCMinutes() === 41 ? [maybeSubmitIndexNow(env)] : []),
  ]);
  for (const result of results) {
    if (result.status === 'rejected') {
      console.error('scheduled minute task failed', result.reason);
    }
  }
}

async function apiStatus(env: Env) {
  const [latestRuns, latestRun, researchArchiveRow, recentResearchRun, recentRunningCountRow] = await Promise.all([
    env.DB.prepare(
      `SELECT
         r.source_key,
         r.sync_type,
         r.status,
         r.started_at,
         r.finished_at,
         r.error_message,
         r.fetched_count,
         r.stored_count
       FROM sync_runs r
       JOIN (
         SELECT source_key, MAX(id) AS id
         FROM sync_runs
         GROUP BY source_key
       ) latest ON latest.id = r.id
       ORDER BY r.source_key`,
    ).all(),
    env.DB.prepare(
      `SELECT
         source_key,
         sync_type,
         status,
         started_at,
         finished_at,
         error_message,
         fetched_count,
         stored_count
       FROM sync_runs
       ORDER BY id DESC
       LIMIT 1`,
    ).first(),
    env.DB.prepare(
      `SELECT
         MIN(event_date) AS first_date,
         MAX(event_date) AS last_date,
         COUNT(DISTINCT event_date) AS indexed_days,
         MAX(updated_at) AS last_imported_at
       FROM (
         SELECT attack_date AS event_date, updated_at FROM attacks
         UNION ALL
         SELECT incident_date AS event_date, updated_at FROM incidents
       )`,
    ).first<{
      first_date: string | null;
      last_date: string | null;
      indexed_days: number;
      last_imported_at: string | null;
    }>(),
    env.DB.prepare(
      `SELECT
         target_date,
         started_at,
         finished_at,
         status,
         discovered_count,
         finding_count,
         attack_write_count,
         incident_write_count,
         ambiguous_count,
         error_message
       FROM automated_research_runs
       WHERE kind = 'daily'
       ORDER BY id DESC
       LIMIT 1`,
    ).first(),
    env.DB.prepare(
      `SELECT COUNT(*) AS count
       FROM automated_research_runs
       WHERE kind = 'daily' AND status = 'running'`,
    ).first<{ count: number }>(),
  ]);

  const indexedDays = Number(researchArchiveRow?.indexed_days ?? 0);
  const researchArchive =
    researchArchiveRow && indexedDays > 0
      ? {
          firstDate: researchArchiveRow.first_date,
          lastDate: researchArchiveRow.last_date,
          indexedDays,
          lastImportedAt: researchArchiveRow.last_imported_at,
        }
      : null;

  const kovaHistoryRaw = await stateGet(env, KOVA_HISTORY_PROGRESS_KEY);
  let kovaHistory: unknown = null;
  if (kovaHistoryRaw) {
    try {
      kovaHistory = JSON.parse(kovaHistoryRaw);
    } catch {
      kovaHistory = null;
    }
  }

  const backfillRaw = await stateGet(env, 'research_backfill_status');
  let researchBackfill: unknown = null;
  if (backfillRaw) {
    try {
      researchBackfill = JSON.parse(backfillRaw);
    } catch {
      researchBackfill = null;
    }
  }

  return json({
    ok: true,
    service: 'air-stat-api',
    alertsSourceConfigured: true,
    sourceMode: 'official-public',
    alertsInUaConfigured: Boolean(env.ALERTS_IN_UA_API),
    alertsInUaMode: env.ALERTS_IN_UA_API ? 'active-and-history' : 'disabled',
    officialSources: ['kyiv_open_data', 'kova_telegram'],
    alertCoverage: ALERT_COVERAGE,
    alertLevels: {
      source: 'kyiv-digital',
      historyRevision: await stateGet(env, 'kyiv_alert_levels_history_revision'),
      observationIntervalSeconds: 60,
      observationMaxGapSeconds: LEVEL_OBSERVATION_TTL_MS / 1000,
      historicalMixedLevel: 'unknown',
    },
    kovaHistory,
    researchPipeline: {
      source: (await stateGet(env, 'research_native_enabled')) === '1' ? 'cloudflare-native' : 'github-json',
      lastPoll:
        (await stateGet(env, 'research_native_enabled')) === '1'
          ? await stateGet(env, 'automated_research_last_run')
          : await stateGet(env, 'research_last_poll'),
      backfillLastPoll: await stateGet(env, 'research_backfill_last_poll'),
      model: RESEARCH_MODEL,
      recentWindowDays: RECENT_PUBLICATION_DAYS,
      recentScanMode: 'publication-day',
      recentIntervalMinutes: RECENT_RESEARCH_INTERVAL_MINUTES,
      recentRevision: RECENT_RESEARCH_REVISION,
      recentAppliedRevision: await stateGet(env, 'automated_recent_revision'),
      recentLastAttempt: await stateGet(env, 'automated_recent_last_attempt'),
      recentLastSuccess: await stateGet(env, 'automated_recent_last_success'),
      recentLastRun: recentResearchRun ?? null,
      recentRunningCount: Number(recentRunningCountRow?.count ?? 0),
    },
    researchBackfill,
    researchArchive,
    // Workers logs are not persisted, so the last search-engine submission is
    // readable here instead of only in D1.
    indexNow: {
      submittedOn: await stateGet(env, 'seo_indexnow_submitted_on'),
      lastAttempt: parseIndexNowAttempt(await stateGet(env, 'seo_indexnow_last_attempt')),
    },
    latestRun,
    latestRuns: latestRuns.results,
  });
}


function parseIndexNowAttempt(value: string | null) {
  if (!value) return null;
  try {
    const attempt = JSON.parse(value) as { at?: string; status?: number | string; urls?: number };
    return { at: attempt.at ?? null, status: attempt.status ?? null, urls: attempt.urls ?? null };
  } catch {
    return null;
  }
}

// Paginated historical drill-down: the summary endpoint remains lightweight.
async function apiHistoryProgress(env: Env, url: URL) {
  const allowed = ['pending', 'running', 'retry', 'done', 'needs_review'];
  const requestedStatus = url.searchParams.get('status') ?? 'all';
  if (requestedStatus !== 'all' && !allowed.includes(requestedStatus)) {
    return json({ error: 'Invalid historical status filter' }, { status: 400 });
  }

  const rawPage = url.searchParams.get('page') ?? '1';
  if (!/^[1-9]\d{0,4}$/.test(rawPage)) {
    return json({ error: 'Invalid historical page' }, { status: 400 });
  }
  const page = Number(rawPage);
  const pageSize = 40;
  const where = requestedStatus === 'all' ? '' : 'WHERE status = ?';
  const args = requestedStatus === 'all' ? [] : [requestedStatus];

  const [count, days, recentRuns] = await Promise.all([
    env.DB.prepare(
      'SELECT COUNT(*) AS total FROM automated_research_days ' + where,
    ).bind(...args).first<{ total: number }>(),
    env.DB.prepare(
      'SELECT event_date, status, attempts, last_started_at, lease_expires_at, ' +
        'completed_at, last_error, outcome, findings_count ' +
      'FROM automated_research_days ' + where + ' ' +
      'ORDER BY CASE status ' +
        "WHEN 'running' THEN 0 WHEN 'retry' THEN 1 " +
        "WHEN 'needs_review' THEN 2 WHEN 'pending' THEN 3 ELSE 4 END, " +
        'CASE WHEN status = \'done\' THEN event_date END DESC, event_date ASC ' +
      'LIMIT ? OFFSET ?',
    ).bind(...args, pageSize, (page - 1) * pageSize).all(),
    env.DB.prepare(
      'SELECT target_date, status, started_at, finished_at, discovered_count, ' +
        'finding_count, attack_write_count, incident_write_count, ambiguous_count, error_message ' +
      "FROM automated_research_runs WHERE kind = 'backfill' ORDER BY id DESC LIMIT 12",
    ).all(),
  ]);

  return json({
    total: Number(count?.total ?? 0),
    page,
    pageSize,
    status: requestedStatus,
    days: days.results.map((day) => ({
      date: day.event_date,
      status: day.status,
      attempts: day.attempts,
      startedAt: day.last_started_at,
      expiresAt: day.lease_expires_at,
      completedAt: day.completed_at,
      error: day.last_error,
      outcome: day.outcome,
      findings: day.findings_count,
    })),
    recentRuns: recentRuns.results.map((run) => ({
      date: run.target_date,
      status: run.status,
      startedAt: run.started_at,
      finishedAt: run.finished_at,
      discovered: run.discovered_count,
      findings: run.finding_count,
      writes: Number(run.attack_write_count ?? 0) + Number(run.incident_write_count ?? 0),
      ambiguous: run.ambiguous_count,
      error: run.error_message,
    })),
  }, { headers: { 'cache-control': 'no-store' } });
}

async function apiDays(env: Env, url: URL) {
  const scope = normalizeScope(url.searchParams.get('scope'));
  const from = url.searchParams.get('from');
  const to = url.searchParams.get('to');

  let sql = `SELECT date, scope, alert_count, alert_seconds, incident_count, killed, injured
             FROM daily_stats
             WHERE scope = ?`;
  const bindings: unknown[] = [scope];

  let attackSql = `SELECT attack_date AS date, SUM(killed) AS killed, SUM(injured) AS injured
                   FROM attacks
                   WHERE scope = ? AND casualty_status <> 'unknown'`;
  const attackBindings: unknown[] = [scope];

  if (from && isDate(from)) {
    sql += ' AND date >= ?';
    bindings.push(from);
    attackSql += ' AND attack_date >= ?';
    attackBindings.push(from);
  }
  if (to && isDate(to)) {
    sql += ' AND date <= ?';
    bindings.push(to);
    attackSql += ' AND attack_date <= ?';
    attackBindings.push(to);
  }

  sql += ' ORDER BY date DESC LIMIT 180';
  attackSql += ' GROUP BY attack_date';

  const [result, areaRows, attackRows] = await Promise.all([
    env.DB.prepare(sql).bind(...bindings).all<{
      date: string;
      scope: Scope;
      alert_count: number;
      alert_seconds: number;
      incident_count: number;
      killed: number;
      injured: number;
    }>(),
    env.DB.prepare(
      `SELECT incident_date AS date,
              COUNT(DISTINCT COALESCE(location_name, admin_area)) AS affected_areas
       FROM incidents
       WHERE scope = ?
       GROUP BY incident_date`,
    ).bind(scope).all<{ date: string; affected_areas: number }>(),
    env.DB.prepare(attackSql).bind(...attackBindings).all<{
      date: string;
      killed: number;
      injured: number;
    }>(),
  ]);

  const areaMap = new Map(
    areaRows.results.map((row) => [row.date, Number(row.affected_areas)]),
  );
  const attackCasualties = new Map(
    attackRows.results.map((row) => [
      row.date,
      { killed: Number(row.killed), injured: Number(row.injured) },
    ]),
  );

  return json({
    scope,
    days: result.results.map((row) => {
      const casualties = attackCasualties.get(row.date);
      return {
        date: row.date,
        scope: row.scope,
        alertCount: Number(row.alert_count),
        alertSeconds: Number(row.alert_seconds),
        incidentCount: Number(row.incident_count),
        killed: casualties?.killed ?? Number(row.killed),
        injured: casualties?.injured ?? Number(row.injured),
        affectedAreas: areaMap.get(row.date) ?? 0,
      };
    }),
  });
}

async function getIncidentSources(env: Env, incidentIds: number[]) {
  const map = new Map<
    number,
    Array<{ label: string; url: string; publishedAt?: string }>
  >();
  if (incidentIds.length === 0) return map;

  for (const incidentIdBatch of chunkValues(incidentIds)) {
    const placeholders = incidentIdBatch.map(() => '?').join(', ');
    const result = await env.DB.prepare(
      `SELECT
         x.incident_id,
         s.name AS label,
         si.url,
         si.published_at
       FROM incident_sources x
       JOIN source_items si ON si.id = x.source_item_id
       JOIN sources s ON s.id = si.source_id
       WHERE x.incident_id IN (${placeholders})
       ORDER BY si.published_at ASC`,
    ).bind(...incidentIdBatch).all<{
      incident_id: number;
      label: string;
      url: string;
      published_at: string | null;
    }>();

    for (const row of result.results) {
      const list = map.get(row.incident_id) ?? [];
      list.push({
        label: row.label,
        url: row.url,
        ...(row.published_at ? { publishedAt: row.published_at } : {}),
      });
      map.set(row.incident_id, list);
    }
  }

  return map;
}

/**
 * Joins exactly one current update per incident. Matching on `is_current = 1`
 * alone fans an incident out into one row per current update, and a repeated
 * incident inflates its area count, its map dot and the range totals while
 * duplicating its id in the response.
 */
const CURRENT_INCIDENT_UPDATE_JOIN = `LEFT JOIN incident_updates u
         ON u.id = (
           SELECT MAX(iu.id)
           FROM incident_updates iu
           WHERE iu.incident_id = i.id AND iu.is_current = 1
         )`;

async function apiDay(env: Env, date: string, url: URL) {
  if (!isDate(date)) return json({ error: 'Invalid date' }, { status: 400 });
  const scope = normalizeScope(url.searchParams.get('scope'));

  const [alerts, incidents] = await Promise.all([
    env.DB.prepare(
      `SELECT id, started_at, ended_at, threat_types_json, source_key, source_url
       FROM alert_events
       WHERE scope = ? AND local_date = ? AND alert_type = 'air_raid'
       ORDER BY started_at ASC`,
    ).bind(scope, date).all<{
      id: number;
      started_at: string;
      ended_at: string | null;
      threat_types_json: string;
      source_key: string;
      source_url: string | null;
    }>(),
    env.DB.prepare(
      `SELECT
         i.id,
         COALESCE(i.location_name, i.admin_area) AS admin_area,
         i.occurred_at,
         COALESCE(i.research_impact_kind, i.impact_kind) AS impact_kind,
         i.current_summary,
         i.verification,
         i.published_lat,
         i.published_lng,
         i.geo_precision,
         i.reported_location_text,
         i.reported_location_specificity,
         i.location_redacted,
         i.display_radius_m,
         i.localizations_json,
         COALESCE(u.killed, 0) AS killed,
         COALESCE(u.injured, 0) AS injured,
         CASE WHEN u.killed IS NULL OR u.injured IS NULL THEN 0 ELSE 1 END AS casualties_known,
         COALESCE(u.damaged_objects_json, '[]') AS damaged_objects_json
       FROM incidents i
       ${CURRENT_INCIDENT_UPDATE_JOIN}
       WHERE i.scope = ? AND i.incident_date = ?
       ORDER BY COALESCE(i.occurred_at, i.created_at) ASC`,
    ).bind(scope, date).all<{
      id: number;
      admin_area: string;
      occurred_at: string | null;
      impact_kind: string;
      current_summary: string | null;
      verification: string;
      published_lat: number | null;
      published_lng: number | null;
      geo_precision: string;
      reported_location_text: string | null;
      reported_location_specificity: string | null;
      location_redacted: number;
      display_radius_m: number;
      localizations_json: string;
      killed: number;
      injured: number;
      casualties_known: number;
      damaged_objects_json: string;
    }>(),
  ]);

  const sourceMap = await getIncidentSources(
    env,
    incidents.results.map((row) => Number(row.id)),
  );

  const now = new Date().toISOString();

  return json({
    date,
    scope,
    alertWindows: alerts.results.map((row) => ({
      id: String(row.id),
      startedAt: row.started_at,
      endedAt: row.ended_at ?? now,
      isActive: row.ended_at === null,
      threatTypes: JSON.parse(row.threat_types_json || '[]'),
      scope,
      source: row.source_key === 'kyiv_open_data'
        ? { label: 'Kyiv Open Data / Kyiv Digital', url: row.source_url ?? KYIV_CITY_DATA_PAGE }
        : row.source_key === 'kova_telegram'
          ? { label: 'Kyiv Oblast Military Administration', url: row.source_url ?? 'https://t.me/kyivoda' }
          : { label: 'alerts.in.ua', url: row.source_url ?? ALERTS_SOURCE_URL },
    })),
    incidents: incidents.results.map((row) => ({
      id: String(row.id),
      scope,
      district: canonicalAreaName(row.admin_area),
      occurredAt: row.occurred_at ?? `${date}T12:00:00+03:00`,
      kind: row.impact_kind,
      summary: row.current_summary ?? 'Official consequence report',
      localizations: JSON.parse(row.localizations_json || '{}'),
      killed: Number(row.killed),
      injured: Number(row.injured),
      casualtiesKnown: Number(row.casualties_known) === 1,
      damagedObjects: JSON.parse(row.damaged_objects_json || '[]'),
      lat: isMappablePrecision(row.geo_precision) ? row.published_lat : null,
      lng: isMappablePrecision(row.geo_precision) ? row.published_lng : null,
      precision: row.geo_precision,
      displayRadiusMeters: Number(row.display_radius_m ?? 0),
      reportedLocation: row.reported_location_text
        ? {
            text: row.reported_location_text,
            specificity: row.reported_location_specificity ?? 'unknown',
            redacted: Number(row.location_redacted) === 1,
          }
        : null,
      verification: row.verification,
      sources: sourceMap.get(Number(row.id)) ?? [],
    })),
  });
}


function normalizeScopeFilter(value: string | null): Scope | 'both' {
  if (value === 'kyiv-oblast' || value === 'both') return value;
  return 'kyiv-city';
}

/**
 * Alerts per day with overlapping records of one scope counted once: the
 * alert_count of the daily_stats view, for the requested dates only. The view
 * aggregates the whole history before any filter (213,000 rows read for one
 * day), so four parallel readers overloaded D1 in December 2026.
 */
const RANGE_ALERT_COUNTS_SQL = `
  WITH raw_alerts AS (
    SELECT local_date AS date, scope, julianday(started_at) AS start_jd,
           julianday(COALESCE(ended_at, CURRENT_TIMESTAMP)) AS end_jd
    FROM alert_events
    WHERE alert_type = 'air_raid' AND scope IN (?1, ?2) AND local_date >= ?3 AND local_date <= ?4
  ), ordered_alerts AS (
    SELECT date, scope, start_jd, MAX(end_jd) OVER (
      PARTITION BY date, scope ORDER BY start_jd, end_jd ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING
    ) AS previous_end_jd
    FROM raw_alerts
  ), days AS (
    SELECT date, scope, SUM(previous_end_jd IS NULL OR start_jd > previous_end_jd) AS alert_count
    FROM ordered_alerts GROUP BY date, scope
    UNION ALL
    SELECT DISTINCT incident_date, scope, 0 FROM incidents
    WHERE scope IN (?1, ?2) AND incident_date >= ?3 AND incident_date <= ?4
  )
  SELECT date, scope, SUM(alert_count) AS alert_count FROM days GROUP BY date, scope ORDER BY date`;

/** Longer than any stored alert (3.05 days), so windows started earlier are found by index. */
const ALERT_LOOKBACK_DAYS = 7;

async function apiRange(env: Env, url: URL) {
  const scope = normalizeScopeFilter(url.searchParams.get('scope'));
  const from = url.searchParams.get('from');
  const to = url.searchParams.get('to');

  if (!from || !to || !isDate(from) || !isDate(to) || from > to) {
    return json(
      { error: 'Valid from=YYYY-MM-DD and to=YYYY-MM-DD are required' },
      { status: 400 },
    );
  }

  const scopeBindings = scope === 'both' ? [] : [scope];
  const alertScopes = scope === 'both' ? ['kyiv-city', 'kyiv-oblast'] : [scope, scope];
  const alertsFrom = shiftDate(from, -ALERT_LOOKBACK_DAYS);
  const rangeStart = parseKyivTimestamp(`${from} 00:00:00`)!;
  const nextDate = new Date(`${to}T12:00:00Z`);
  nextDate.setUTCDate(nextDate.getUTCDate() + 1);
  const rangeEnd = parseKyivTimestamp(`${nextDate.toISOString().slice(0, 10)} 00:00:00`)!;
  const now = new Date().toISOString();

  const [dayRows, incidentRows, attackRows, alertRows, observationRows] = await Promise.all([
    env.DB.prepare(RANGE_ALERT_COUNTS_SQL).bind(...alertScopes, from, to).all<{
      date: string;
      scope: Scope;
      alert_count: number;
    }>(),
    env.DB.prepare(
      `SELECT
         i.id,
         i.external_id,
         i.attack_external_id,
         i.incident_date,
         i.scope,
         COALESCE(i.location_name, i.admin_area) AS admin_area,
         i.location_name,
         i.occurred_at,
         COALESCE(i.research_impact_kind, i.impact_kind) AS impact_kind,
         i.threat_types_json,
         i.current_summary,
         i.verification,
         i.confidence,
         i.published_lat,
         i.published_lng,
         i.geo_precision,
         i.reported_location_text,
         i.reported_location_specificity,
         i.location_redacted,
         i.display_radius_m,
         i.damage_json,
         i.localizations_json,
         COALESCE(u.killed, 0) AS killed,
         COALESCE(u.injured, 0) AS injured,
         CASE WHEN u.killed IS NULL OR u.injured IS NULL THEN 0 ELSE 1 END AS casualties_known,
         COALESCE(u.damaged_objects_json, '[]') AS damaged_objects_json
       FROM incidents i
       ${CURRENT_INCIDENT_UPDATE_JOIN}
       WHERE i.incident_date >= ? AND i.incident_date <= ?
       ${scope === 'both' ? '' : 'AND i.scope = ?'}
       ORDER BY i.incident_date DESC, COALESCE(i.occurred_at, i.created_at) DESC`,
    // Neighbouring days let a report stored a day late join its real event.
    ).bind(
      shiftDate(from, -CARRY_OVER_WINDOW_DAYS), shiftDate(to, CARRY_OVER_WINDOW_DAYS), ...scopeBindings,
    ).all<{
      id: number;
      external_id: string | null;
      attack_external_id: string | null;
      incident_date: string;
      scope: Scope;
      admin_area: string;
      location_name: string | null;
      occurred_at: string | null;
      impact_kind: string;
      threat_types_json: string;
      current_summary: string | null;
      verification: string;
      confidence: string;
      published_lat: number | null;
      published_lng: number | null;
      geo_precision: string;
      reported_location_text: string | null;
      reported_location_specificity: string | null;
      location_redacted: number;
      display_radius_m: number;
      damage_json: string;
      localizations_json: string;
      killed: number;
      injured: number;
      casualties_known: number;
      damaged_objects_json: string;
    }>(),
    env.DB.prepare(
      `SELECT external_id, attack_date, scope, killed, injured, casualty_status,
              (SELECT json_group_array(DISTINCT si.url)
               FROM attack_sources x JOIN source_items si ON si.id = x.source_item_id
               WHERE x.attack_id = attacks.id) AS urls_json
       FROM attacks
       WHERE attack_date >= ? AND attack_date <= ?
       ${scope === 'both' ? '' : 'AND scope = ?'}
       ORDER BY attack_date DESC`,
    ).bind(shiftDate(from, -CARRY_OVER_WINDOW_DAYS), to, ...scopeBindings).all<{
      urls_json: string;
      casualty_status: string;
      external_id: string;
      attack_date: string;
      scope: Scope;
      killed: number;
      injured: number;
    }>(),
    env.DB.prepare(
      `SELECT id, scope, local_date, started_at, ended_at, alert_type, threat_types_json, source_key, alert_level
       FROM alert_events
       WHERE alert_type = 'air_raid'
         AND scope IN (?, ?) AND local_date >= ? AND local_date <= ?
         AND started_at < ?
         AND (ended_at IS NULL OR ended_at > ?)
       ORDER BY started_at ASC`,
    ).bind(...alertScopes, alertsFrom, to, rangeEnd, rangeStart).all<{
      id: number;
      scope: Scope;
      local_date: string;
      started_at: string;
      ended_at: string | null;
      alert_type: string;
      threat_types_json: string;
      source_key: string;
      alert_level: AlertLevel;
    }>(),
    env.DB.prepare(
      `SELECT episode_started_at, observed_at, last_observed_at, alert_level
       FROM kyiv_alert_level_observations
       WHERE episode_started_at IN (
         SELECT started_at FROM alert_events WHERE scope = 'kyiv-city' AND source_key = 'kyiv_open_data'
           AND local_date >= ? AND local_date <= ? AND started_at < ? AND (ended_at IS NULL OR ended_at > ?)
       ) ORDER BY observed_at`,
    ).bind(alertsFrom, to, rangeEnd, rangeStart).all<{
      episode_started_at: string; observed_at: string; last_observed_at: string; alert_level: AlertLevel;
    }>(),
  ]);

  const alertWindows = partitionAlertWindows(alertRows.results.map((row) => ({
    id: String(row.id), scope: row.scope, localDate: row.local_date,
    startedAt: row.started_at, endedAt: row.ended_at ?? now, isActive: row.ended_at === null,
    alertType: row.alert_type, alertLevel: row.alert_level, sourceKey: row.source_key,
    threatTypes: JSON.parse(row.threat_types_json || '[]'),
  })), observationRows.results.map((row) => ({
    episodeStartedAt: row.episode_started_at, observedAt: row.observed_at,
    lastObservedAt: row.last_observed_at, alertLevel: row.alert_level,
  })), now);
  const levelDays = dailyAlertLevelSeconds(alertWindows, from, to);
  const levelsByDay = new Map(levelDays.map((day) => [`${day.date}:${day.scope}`, day]));
  const alertLevelSeconds = levelDays.reduce((total, day) => ({
    yellow: total.yellow + day.yellow, red: total.red + day.red, unknown: total.unknown + day.unknown,
  }), { yellow: 0, red: 0, unknown: 0 });

  const sourceMap = await getIncidentSources(
    env,
    incidentRows.results.map((row) => Number(row.id)),
  );

  // Repeated scans stored one event several times under different wording. Rows
  // stay as evidence; every published count and toll uses one record per event.
  const incidents = consolidateIncidents(incidentRows.results.map((row) => ({
    id: row.external_id ?? String(row.id),
    attackId: row.attack_external_id,
    date: row.incident_date,
    scope: row.scope,
    district: canonicalAreaName(row.admin_area),
    locationName: canonicalAreaName(row.location_name ?? row.admin_area),
    occurredAt: row.occurred_at,
    kind: row.impact_kind,
    threatTypes: JSON.parse(row.threat_types_json || '[]'),
    summary: row.current_summary ?? 'Incident report',
    localizations: JSON.parse(row.localizations_json || '{}'),
    killed: Number(row.killed),
    injured: Number(row.injured),
    casualtiesKnown: Number(row.casualties_known) === 1,
    damage: parseDamageItems(row.damage_json),
    damagedObjects: JSON.parse(row.damaged_objects_json || '[]'),
    lat: isMappablePrecision(row.geo_precision) ? row.published_lat : null,
    lng: isMappablePrecision(row.geo_precision) ? row.published_lng : null,
    precision: row.geo_precision,
    displayRadiusMeters: Number(row.display_radius_m ?? 0),
    reportedLocation: row.reported_location_text
      ? {
          text: row.reported_location_text,
          specificity: row.reported_location_specificity ?? 'unknown',
          redacted: Number(row.location_redacted) === 1,
        }
      : null,
    verification: row.verification,
    confidence: row.confidence,
    sources: sourceMap.get(Number(row.id)) ?? [],
  })))
    .filter((incident) => incident.date >= from && incident.date <= to)
    .map((incident) => (incident.id.startsWith('auto-')
      ? { ...incident, summary: publicIncidentSummary(incident.summary) } : incident));

  const areaMap = new Map<
    string,
    {
      area: string;
      lat: number | null;
      lng: number | null;
      precision: string;
      incidentCount: number;
      killed: number;
      injured: number;
      scopes: Set<Scope>;
    }
  >();

  for (const incident of incidents) {
    const mapEligible =
      typeof incident.lat === 'number' &&
      typeof incident.lng === 'number' &&
      isMappablePrecision(incident.precision);
    const key = areaKey(incident.scope, incident.district);
    const current = areaMap.get(key) ?? {
      area: incident.district,
      lat: mapEligible ? incident.lat : null,
      lng: mapEligible ? incident.lng : null,
      precision: incident.precision,
      incidentCount: 0,
      killed: 0,
      injured: 0,
      scopes: new Set<Scope>(),
    };

    if (mapEligible && !isMappablePrecision(current.precision)) {
      current.lat = incident.lat;
      current.lng = incident.lng;
      current.precision = incident.precision;
    }

    current.incidentCount += 1;
    current.killed += incident.killed;
    current.injured += incident.injured;
    current.scopes.add(incident.scope);
    areaMap.set(key, current);
  }

  const attackCasualtiesByDay = new Map<string, { killed: number; injured: number }>();
  const attacks = withoutRepeatedTolls(attackRows.results
    .filter((row) => row.casualty_status !== 'unknown').map((row) => ({
    date: row.attack_date, scope: row.scope, killed: Number(row.killed), injured: Number(row.injured),
    urls: JSON.parse(row.urls_json || '[]') as string[],
  }))).filter((attack) => attack.date >= from);
  for (const attack of attacks) {
    const key = `${attack.date}:${attack.scope}`;
    const current = attackCasualtiesByDay.get(key) ?? { killed: 0, injured: 0 };
    current.killed += Number(attack.killed);
    current.injured += Number(attack.injured);
    attackCasualtiesByDay.set(key, current);
  }

  const incidentsByDay = new Map<string, typeof incidents>();
  for (const incident of incidents) {
    const key = `${incident.date}:${incident.scope}`;
    const bucket = incidentsByDay.get(key);
    if (bucket) bucket.push(incident); else incidentsByDay.set(key, [incident]);
  }
  const casualtiesByDay = new Map(
    [...new Set([...attackCasualtiesByDay.keys(), ...incidentsByDay.keys()])]
      .map((key) => [key, dayCasualties(attackCasualtiesByDay.get(key), incidentsByDay.get(key) ?? [])] as const),
  );
  let killed = 0;
  let injured = 0;
  for (const casualties of casualtiesByDay.values()) {
    killed += casualties.killed;
    injured += casualties.injured;
  }

  const alertCount = dayRows.results.reduce(
    (sum, row) => sum + Number(row.alert_count),
    0,
  );
  const alertSeconds = alertLevelSeconds.yellow + alertLevelSeconds.red + alertLevelSeconds.unknown;
  // An overnight continuation may have no alert that started on that day.
  const rangeDays = [...dayRows.results];
  for (const day of levelDays) {
    if (!rangeDays.some((row) => row.date === day.date && row.scope === day.scope)) {
      rangeDays.push({ date: day.date, scope: day.scope, alert_count: 0 });
    }
  }
  rangeDays.sort((a, b) => a.date.localeCompare(b.date) || a.scope.localeCompare(b.scope));

  return json({
    from,
    to,
    scope,
    stats: {
      alertCount,
      alertSeconds,
      alertLevelSeconds,
      // An attack with an unknown toll is still an attack.
      attackCount: attackRows.results.filter((row) => row.attack_date >= from).length,
      incidentCount: incidents.length,
      killed,
      injured,
      affectedAreas: areaMap.size,
    },
    days: rangeDays.map((row) => {
      const key = `${row.date}:${row.scope}`;
      const level = levelsByDay.get(key) ?? { yellow: 0, red: 0, unknown: 0 };
      const casualties = casualtiesByDay.get(key);
      return {
        date: row.date,
        scope: row.scope,
        alertCount: Number(row.alert_count),
        alertSeconds: level.yellow + level.red + level.unknown,
        alertLevelSeconds: { yellow: level.yellow, red: level.red, unknown: level.unknown },
        incidentCount: incidentsByDay.get(key)?.length ?? 0,
        killed: casualties?.killed ?? 0,
        injured: casualties?.injured ?? 0,
      };
    }),
    alertWindows,
    areas: [...areaMap.entries()]
      .map(([key, area]) => ({
        key,
        area: area.area,
        lat: area.lat,
        lng: area.lng,
        precision: area.precision,
        incidentCount: area.incidentCount,
        killed: area.killed,
        injured: area.injured,
        scopes: [...area.scopes],
      }))
      .sort((a, b) => b.incidentCount - a.incidentCount || b.injured - a.injured),
    incidents,
  });
}


async function apiBallistic(env: Env, url: URL) {
  const from = url.searchParams.get('from');
  const to = url.searchParams.get('to');
  if (!from || !to || !isDate(from) || !isDate(to) || from > to) {
    return json({ error: 'Valid from and to dates are required' }, { status: 400 });
  }
  // Attack research is independent of warnings and broad missile-alert causes.
  const records = await env.DB.prepare(
    `SELECT a.external_id, a.attack_date, a.started_at, a.ended_at,
            a.summary, a.verification, a.confidence, a.threat_types_json,
            s.name AS publisher, si.url AS source_url, si.published_at
     FROM attacks a
     JOIN attack_sources ats ON ats.attack_id = a.id
     JOIN source_items si ON si.id = ats.source_item_id
     JOIN sources s ON s.id = si.source_id
     WHERE a.scope = 'kyiv-city' AND a.attack_date >= ? AND a.attack_date <= ?
       AND a.verification IN ('confirmed', 'final')
       AND a.confidence IN ('high', 'medium')
       AND (
         EXISTS (SELECT 1 FROM json_each(a.threat_types_json) WHERE value = 'ballistic')
         OR lower(a.summary) LIKE '%ballistic%'
         OR a.summary LIKE '%баліст%'
         OR lower(a.summary) LIKE '%iskander%'
         OR a.summary LIKE '%Іскандер%'
       )
     ORDER BY a.attack_date DESC, a.started_at DESC, a.external_id, si.url`
  ).bind(from, to).all<{
    external_id: string; attack_date: string; started_at: string | null;
    ended_at: string | null; summary: string; verification: 'confirmed' | 'final';
    confidence: 'medium' | 'high'; threat_types_json: string;
    publisher: string; source_url: string; published_at: string | null;
  }>();

  const episodes = new Map<string, {
    id: string; date: string; startedAt: string | null; endedAt: string | null;
    summary: string; verification: string; confidence: string;
    timeEvidence: 'episode-start' | 'date-only'; provenance: 'research';
    sources: Array<{ label: string; url: string; publishedAt?: string }>;
  }>();
  for (const row of records.results) {
    const types = JSON.parse(row.threat_types_json || '[]') as string[];
    if (!explicitlyBallisticResearch(row.summary, types)) continue;
    let episode = episodes.get(row.external_id);
    if (!episode) {
      episode = {
        id: row.external_id, date: row.attack_date, startedAt: row.started_at,
        endedAt: row.ended_at, summary: row.summary, verification: row.verification,
        confidence: row.confidence, timeEvidence: row.started_at ? 'episode-start' : 'date-only',
        provenance: 'research', sources: [],
      };
      episodes.set(row.external_id, episode);
    }
    if (!episode.sources.some((source) => source.url === row.source_url)) {
      episode.sources.push({
        label: row.publisher, url: row.source_url,
        ...(row.published_at ? { publishedAt: row.published_at } : {}),
      });
    }
  }
  const attacks = mergeBallisticEvidence([...episodes.values()], VERIFIED_BALLISTIC_EVENTS, from, to);
  return json({ from, to, scope: 'kyiv-city', coverage: 'sourced-partial', attacks });
}

async function apiMap(env: Env, url: URL) {
  const scope = normalizeScope(url.searchParams.get('scope'));
  const date = url.searchParams.get('date');
  if (!date || !isDate(date)) {
    return json({ error: 'date=YYYY-MM-DD is required' }, { status: 400 });
  }

  const result = await env.DB.prepare(
    `SELECT
       i.id,
       COALESCE(i.location_name, i.admin_area) AS admin_area,
       COALESCE(i.research_impact_kind, i.impact_kind) AS impact_kind,
       i.current_summary,
       i.published_lat,
       i.published_lng,
       i.geo_precision,
       COALESCE(u.killed, 0) AS killed,
       COALESCE(u.injured, 0) AS injured
     FROM incidents i
     ${CURRENT_INCIDENT_UPDATE_JOIN}
     WHERE i.scope = ?
       AND i.incident_date = ?
       AND i.published_lat IS NOT NULL
       AND i.published_lng IS NOT NULL
       AND i.geo_precision IN (
         'district-centroid',
         'raion-centroid',
         'hromada-centroid',
         'settlement-centroid',
         'neighborhood-centroid',
         'street-segment',
         'address-generalized',
         'address-point'
       )`,
  ).bind(scope, date).all<{
    id: number;
    admin_area: string;
    impact_kind: string;
    current_summary: string | null;
    published_lat: number;
    published_lng: number;
    geo_precision: string;
    killed: number;
    injured: number;
    casualties_known: number;
  }>();

  return json({
    type: 'FeatureCollection',
    features: result.results.map((row) => ({
      type: 'Feature',
      id: row.id,
      geometry: {
        type: 'Point',
        coordinates: [Number(row.published_lng), Number(row.published_lat)],
      },
      properties: {
        area: canonicalAreaName(row.admin_area),
        kind: row.impact_kind,
        summary: row.current_summary,
        precision: row.geo_precision,
        killed: Number(row.killed),
        injured: Number(row.injured),
        casualtiesKnown: Number(row.casualties_known) === 1,
      },
    })),
  });
}

async function route(request: Request, env: Env) {
  const url = new URL(request.url);

  if (url.pathname === '/health') {
    const row = await env.DB.prepare('SELECT 1 AS ok').first<{ ok: number }>();
    return json({ ok: row?.ok === 1, service: 'air-stat-api' });
  }

  if (url.pathname === '/api/status' && request.method === 'GET') {
    await syncPipelineState(env);
    return apiStatus(env);
  }

  if (url.pathname === '/api/progress' && request.method === 'GET') {
    await syncPipelineState(env);
    return apiStatus(env);
  }

  if (url.pathname === '/api/history-progress' && request.method === 'GET') {
    return apiHistoryProgress(env, url);
  }

  if (url.pathname === '/api/days' && request.method === 'GET') {
    return apiDays(env, url);
  }

  const dayMatch = url.pathname.match(/^\/api\/days\/(\d{4}-\d{2}-\d{2})$/);
  if (dayMatch && request.method === 'GET') {
    return apiDay(env, dayMatch[1], url);
  }

  if (url.pathname === '/api/range' && request.method === 'GET') {
    return apiRange(env, url);
  }

  if (url.pathname === '/api/ballistic' && request.method === 'GET') {
    return apiBallistic(env, url);
  }

  if (url.pathname === '/api/map' && request.method === 'GET') {
    return apiMap(env, url);
  }

  if (url.pathname.startsWith('/api/')) {
    return json({ error: 'Not found' }, { status: 404 });
  }

  const seoResponse = await handleSeoRequest(request, env);
  if (seoResponse) return seoResponse;

  return env.ASSETS.fetch(request);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    try {
      return await route(request, env);
    } catch (error) {
      console.error(error);
      return json(
        {
          error: 'Internal server error',
          message: error instanceof Error ? error.message : 'Unknown error',
        },
        { status: 500 },
      );
    }
  },

  async scheduled(
    controller: ScheduledController,
    env: Env,
    ctx: ExecutionContext,
  ) {
    if (controller.cron === '17 2 * * *') {
      ctx.waitUntil(runScheduledDaily(env));
      return;
    }

    ctx.waitUntil(runScheduledMinute(env));
  },
};
