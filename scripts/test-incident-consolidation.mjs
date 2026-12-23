// One physical event must be published once, whatever wording repeated scans
// produced. Uses production rows from the 23 Dec 2026 review, then runs the
// real Worker and collector on SQLite with every migration.
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import ts from 'typescript';
import {
  consolidateIncidents, dayCasualties, incidentObjectKinds, matchingIncident, withoutRepeatedTolls,
} from '../shared/incident-consolidation.mjs';
import { consequenceReports, supportsHigherToll } from '../shared/finding-evidence.mjs';
import { namesSensitiveLocation, publicIncidentSummary } from '../shared/location-safety.mjs';

const ids = Array.from({ length: 200 }, (_, index) => `auto-incident-${index}`)[Symbol.iterator]();
const row = (date, scope, district, toll, summary, sources, id = ids.next().value) => ({
  id, date, scope, district, summary, sources: sources.map((url) => ({ url })),
  casualtiesKnown: toll !== null, killed: toll?.[0] ?? 0, injured: toll?.[1] ?? 0,
});

// --- Solomianskyi district, 1 Dec 2026: 9 of the stored rows, 3 objects.
const city = (summary, sources, toll = null) => row('2026-12-01', 'kyiv-city', 'Solomianskyi district', toll, summary, sources);
const solomianskyi = [
  city('debris fell on the territory of an administrative building of a state institution', ['k/8271', 'v/23084']),
  city('debris fell on a kindergarten, windows were shattered, and doors were damaged', ['k/8269'], [0, 0]),
  city('debris fell on administrative building', ['v/23084']),
  city('debris fell on residential complex', ['k/8270']),
  city('debris fell on a kindergarten', ['k/8269'], [0, 0]),
  city('debris fell on a high-rise building', ['k/8268', 'v/23083', 'k/8269', 'k/8270', 'k/8271', 'v/23084']),
  city('debris fell on administrative building', ['v/23083', 'k/8269', 'k/8270', 'k/8271', 'v/23084']),
  city('debris fell on a kindergarten', ['k/8269'], [0, 0]),
  city('UAV debris fell on an unfinished 8-story residential building, causing a fire', ['k/8268', 'v/23083']),
];
const merged = consolidateIncidents(solomianskyi);
assert.equal(merged.length, 3, 'administrative building, kindergarten and residential block');
assert.equal(merged[0].id, solomianskyi[0].id, 'the first row keeps its public id');
assert.deepEqual(consolidateIncidents(merged), merged, 'consolidation is idempotent');

// --- Kept apart.
assert.equal(consolidateIncidents([
  city('damage to a 25-story residential building', ['a']), city('fire in a 9-story residential building', ['a']),
]).length, 2, 'different storeys are different buildings');
assert.equal(consolidateIncidents([city('kindergarten damaged', ['a']), city('kindergarten damaged', ['b'])]).length, 2,
  'no common source, no merge');
assert.equal(consolidateIncidents([city('kindergarten damaged', ['a']), city('warehouse fire', ['a'])]).length, 2);
assert.equal(consolidateIncidents([
  row('2026-12-01', 'kyiv-city', 'Kyiv', null, 'house hit', ['a'], 'incident-1'),
  row('2026-12-01', 'kyiv-city', 'Kyiv', null, 'house hit', ['a'], 'incident-2'),
]).length, 2, 'curated records are never merged');
assert.deepEqual([...incidentObjectKinds('non-residential building damaged')], ['non-residential']);
assert.deepEqual([...incidentObjectKinds('debris hit a private residential house')], ['private-house']);
assert.deepEqual([...incidentObjectKinds('warehouse fire')], ['warehouse']);
assert.deepEqual([...incidentObjectKinds('пошкоджено міст')], ['bridge']);
assert.deepEqual([...incidentObjectKinds('атака на місто')], []);

// --- Dymer, 22 Nov 2026: one toll, several rows, repeated under 23 Nov.
const oblast = (date, district, toll, summary, sources) => row(date, 'kyiv-oblast', district, toll, summary, sources);
const dymer = consolidateIncidents([
  oblast('2026-11-22', 'Vyshhorodskyi raion', [11, 7], 'partial destruction of a residential building', ['koda14']),
  oblast('2026-11-22', 'Vyshhorodskyi raion', [6, 6], 'partial destruction of a five-story building', ['koda11', 'up23']),
  oblast('2026-11-22', 'Vyshhorodskyi raion', [11, 7], 'Partial destruction of a residential building', ['up23', 'koda11']),
  oblast('2026-11-22', 'Kyiv Oblast', [11, 7], 'Russian drone hit a residential building in Dymer, killing 11 people', ['up23']),
  oblast('2026-11-23', 'Vyshhorodskyi raion', [11, 7], 'strike on a residential building', ['up23']),
  oblast('2026-11-23', 'Kyiv Oblast', [11, 7], 'drone attack on Dymer', ['koda11']),
]);
assert.equal(dymer.length, 1);
assert.equal(dymer[0].date, '2026-11-22', 'a report published a day later joins the original day');
assert.deepEqual([dymer[0].killed, dymer[0].injured], [11, 7], 'the toll counts once');

const mislocated = consolidateIncidents([
  oblast('2026-11-22', 'Vyshhorodskyi raion', [11, 7], 'partial destruction of a residential building', ['koda14']),
  oblast('2026-11-23', 'Buchanskyi raion', [11, 7], 'strike on a supermarket', ['other']),
]);
assert.deepEqual(mislocated.map((i) => [i.killed, i.casualtiesKnown]), [[11, true], [0, false]], 'an identical large toll is the same people');
assert.deepEqual(consolidateIncidents([
  oblast('2026-11-22', 'Vyshhorodskyi raion', [0, 1], 'house damaged', ['p']),
  oblast('2026-11-23', 'Buchanskyi raion', [0, 1], 'house damaged', ['q']),
]).map((i) => i.injured), [1, 1], 'small equal tolls may be a coincidence');

// --- Day and attack tolls.
assert.deepEqual(dayCasualties({ killed: 2, injured: 4 }, dymer), { killed: 11, injured: 7 }, 'a stale attack toll is raised');
assert.deepEqual(dayCasualties({ killed: 14, injured: 40 }, dymer), { killed: 14, injured: 40 });
const attack = (date, killed, injured, urls) => ({ date, scope: 'kyiv-city', killed, injured, urls });
assert.equal(withoutRepeatedTolls([attack('2025-10-26', 3, 31, ['a']), attack('2025-10-27', 3, 31, ['a'])]).length, 1);
assert.equal(withoutRepeatedTolls([attack('2025-10-26', 3, 31, ['a']), attack('2025-10-27', 3, 31, ['b'])]).length, 2);

// --- A higher toll needs the number in the source text.
const now = { killed: 2, injured: 4 };
const text = 'Кількість загиблих зросла до 14. Ще 40 людей поранені.';
assert.ok(supportsHigherToll(now, { killed: 14, injured: 40 }, [text]));
assert.ok(!supportsHigherToll(now, { killed: 15, injured: 40 }, [text]), 'the model alone cannot raise a toll');
assert.ok(!supportsHigherToll(now, { killed: 14, injured: 3 }, [text]), 'neither number may fall');
assert.ok(!supportsHigherToll(now, { killed: null, injured: null }, [text]));
assert.ok(!supportsHigherToll(now, { killed: 14, injured: 4 }, ['О 14:30 загинули люди']), 'a clock time is not a toll');

assert.equal(consequenceReports([
  { title: '', text: 'У Дарницькому районі уламки впали на дорогу.' },
  { title: '', text: 'Повітряна тривога. Дарницький район без опалення.' },
  { title: '', text: 'У Дарницькому районі уламки впали.', discoveryOnly: true },
]).length, 1);

// --- Protected sites, including the Cyrillic patterns that never matched.
for (const value of ['позиція ППО', 'критична інфраструктура', 'Південний міст', 'залізнична станція', 'air defence site']) {
  assert.ok(namesSensitiveLocation(value), value);
}
assert.ok(!namesSensitiveLocation('Троєщина'));
assert.ok(!namesSensitiveLocation('місто Київ'));
assert.equal(publicIncidentSummary('hit on Southern bridge'), 'Infrastructure damage reported');
assert.equal(publicIncidentSummary('пошкоджено Дарницький міст'), 'Пошкоджено об’єкт інфраструктури');
assert.equal(publicIncidentSummary('kindergarten damaged'), 'kindergarten damaged');

// ---------------------------------------------------------------------------
// Real Worker and collector.
// ---------------------------------------------------------------------------
const dir = mkdtempSync(join(tmpdir(), 'air-stat-dedup-'));
const db = new DatabaseSync(':memory:');
const realFetch = globalThis.fetch;
try {
  mkdirSync(join(dir, 'worker'));
  cpSync(new URL('../shared', import.meta.url), join(dir, 'shared'), { recursive: true });
  cpSync(new URL('../worker/query-utils.mjs', import.meta.url), join(dir, 'worker/query-utils.mjs'));
  for (const name of ['index', 'automated-research', 'seo']) {
    const source = readFileSync(new URL(`../worker/${name}.ts`, import.meta.url), 'utf8');
    writeFileSync(join(dir, `worker/${name}.mjs`), ts.transpileModule(source, {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
    }).outputText
      .replace("from './automated-research'", "from './automated-research.mjs'")
      .replace("from './seo'", "from './seo.mjs'"));
  }
  const migrations = readdirSync(new URL('../migrations', import.meta.url)).filter((f) => f.endsWith('.sql')).sort();
  const apply = (file) => db.exec(readFileSync(new URL(`../migrations/${file}`, import.meta.url), 'utf8'));
  const correction = '0025_correct_misattributed_tolls.sql';
  for (const file of migrations.filter((f) => f < correction)) apply(file);

  db.exec("INSERT INTO sources(id, key, name, base_url, source_type) VALUES (900, 't', 't', 'https://t', 'media')");
  const addAttack = (external, killed, injured) => {
    const [, y, m, d, scope] = external.match(/^auto-attack-(\d{4})(\d{2})(\d{2})-(.+)$/);
    db.prepare(`INSERT INTO attacks(external_id, attack_date, scope, summary, verification, confidence, killed, injured, casualty_status)
      VALUES (?, ?, ?, 'attack', 'confirmed', 'high', ?, ?, 'confirmed')`).run(external, `${y}-${m}-${d}`, scope, killed, injured);
  };
  const addIncident = (external, date, scope, area, summary, toll, urls) => {
    const id = db.prepare(`INSERT INTO incidents(external_id, incident_date, scope, admin_area, location_name, impact_kind, current_summary)
      VALUES (?, ?, ?, ?, ?, 'debris', ?)`).run(external, date, scope, area, area, summary).lastInsertRowid;
    for (const url of urls) {
      const source = db.prepare(`INSERT INTO source_items(source_id, url, raw_text, content_hash) VALUES (900, ?, 'x', ?)`)
        .run(url, `${external}-${url}`).lastInsertRowid;
      db.prepare('INSERT INTO incident_sources VALUES (?, ?)').run(id, source);
      if (url === urls[0]) db.prepare(`INSERT INTO incident_updates(incident_id, source_item_id, observed_at, killed, injured)
        VALUES (?, ?, 'now', ?, ?)`).run(id, source, toll?.[0] ?? null, toll?.[1] ?? null);
    }
  };
  addAttack('auto-attack-20261122-kyiv-oblast', 2, 4);
  addAttack('auto-attack-20261123-kyiv-oblast', 14, 26);
  addAttack('auto-attack-20230118-kyiv-oblast', 14, 25);
  addAttack('auto-attack-20250618-kyiv-city', 28, 142);
  addIncident('auto-incident-20230118-kyiv-oblast-kyiv-oblast-0l6boydi98xq8', '2023-01-18', 'kyiv-oblast', 'Kyiv Oblast', 'helicopter crash', [1, 11], ['https://a']);
  addIncident('auto-incident-x1', '2026-11-22', 'kyiv-oblast', 'Vyshhorodskyi raion', 'residential building hit', [11, 7], ['https://up23']);
  addIncident('auto-incident-x2', '2026-11-23', 'kyiv-oblast', 'Vyshhorodskyi raion', 'strike on a residential building', [11, 7], ['https://up23']);
  addIncident('auto-incident-x3', '2026-11-23', 'kyiv-oblast', 'Obukhivskyi raion', 'Darnytskyi bridge damaged', null, ['https://up24']);
  for (const file of migrations.filter((f) => f >= correction)) apply(file);

  const DB = { prepare(sql) {
    let args = [];
    const query = {
      bind(...values) { args = values; return query; },
      async first() { return db.prepare(sql).get(...args) ?? null; },
      async all() { return { results: db.prepare(sql).all(...args), success: true }; },
      async run() { const info = db.prepare(sql).run(...args); return { success: true, meta: { changes: info.changes, last_row_id: Number(info.lastInsertRowid) } }; },
    };
    return query;
  } };
  const env = { DB, ASSETS: { fetch: async () => new Response('asset') } };
  globalThis.caches = { default: { match: async () => null, put: async () => {} } };
  const { default: worker } = await import(pathToFileURL(join(dir, 'worker/index.mjs')));
  const range = async (from, to, scope = 'both') =>
    (await worker.fetch(new Request(`https://air-alert-stat.com/api/range?from=${from}&to=${to}&scope=${scope}`), env)).json();

  const november = await range('2026-11-22', '2026-11-23');
  assert.deepEqual([november.stats.killed, november.stats.injured], [15, 40], 'corrected toll, not repeated on 23 Nov');
  assert.equal(november.stats.incidentCount, 2);
  assert.equal(november.stats.attackCount, 2, 'an attack with an unknown toll still counts');
  assert.equal(november.incidents.find((i) => i.id === 'auto-incident-x3').summary, 'Infrastructure damage reported');
  for (const day of november.days) assert.equal(day.incidentCount, november.incidents.filter((i) => i.date === day.date).length);
  const alone = await range('2026-11-23', '2026-11-23');
  assert.deepEqual([alone.stats.killed, alone.stats.incidentCount], [0, 1], 'a one-day range still sees the previous day');
  assert.equal((await range('2023-01-17', '2023-01-19')).stats.killed, 0, 'the helicopter crash is not an attack');
  assert.equal((await range('2025-06-17', '2025-06-17')).stats.killed, 28);

  // Two hourly scans describe one event with different words and keys.
  const research = await import(pathToFileURL(join(dir, 'worker/automated-research.mjs')));
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Kyiv' }).format(new Date());
  const article = 'https://www.pravda.com.ua/news/2026/12/23/8000001/';
  let toll = 3;
  globalThis.fetch = async (input) => {
    const url = input instanceof Request ? input.url : new URL(input).href;
    if (url.startsWith('https://t.me/s/VA_Kyiv')) {
      return new Response(`<div class="tgme_widget_message_wrap"><div class="tgme_widget_message" data-post="VA_Kyiv/1">
        <div class="tgme_widget_message_text js-message_text" dir="auto">У Дарницькому районі уламки дрона впали на дитячий садок, пожежа. Загинули ${toll} людей, 5 поранені внаслідок атаки.</div>
        <time datetime="${new Date().toISOString()}">x</time></div></div>`, { status: 200 });
    }
    if (url.startsWith('https://www.pravda.com.ua/news/date_')) return new Response(`<a href="${article}">Атака на Київ: наслідки у Дарницькому районі</a>`);
    if (url.startsWith('https://news.google.com')) return new Response('<rss></rss>');
    return new Response('', { status: 404 });
  };
  const finding = (extra) => ({
    eventDate: today, scope: 'kyiv-city', threatTypes: ['uav'], attackSummary: 'Drone attack on Kyiv',
    attackKilled: toll, attackInjured: 5, attackCasualtyStatus: 'reported', hasIncident: true,
    areaName: 'Darnytskyi district', publicLocationText: '', publicLocationSpecificity: 'none', impactType: 'debris',
    incidentKilled: null, incidentInjured: null, incidentCasualtyStatus: 'unknown', damage: [],
    verification: 'confirmed', confidence: 'high', sourceIndexes: [0], ...extra,
  });
  const scan = async (replies) => {
    let call = 0;
    env.AI = { run: async () => ({ response: { findings: replies[Math.min(call++, replies.length - 1)] } }) };
    db.exec("DELETE FROM ingestion_state WHERE key LIKE 'automated_recent_%'");
    await research.runNativeDailyResearch(env);
    const run = db.prepare('SELECT * FROM automated_research_runs ORDER BY id DESC LIMIT 1').get();
    assert.equal(run.status, 'success', run.error_message);
    return run;
  };
  const stored = () => db.prepare("SELECT COUNT(*) AS n FROM incidents WHERE incident_date = ?").get(today).n;
  await scan([[finding({ incidentKey: 'kindergarten', incidentSummary: 'debris fell on a kindergarten' })]]);
  assert.equal(stored(), 1);
  toll = 7;
  await scan([[finding({ incidentKey: 'child-care-centre', incidentSummary: 'child care center damaged', impactType: 'damage' })]]);
  assert.equal(stored(), 1, 'a reworded finding joins the stored incident');
  const kyiv = db.prepare('SELECT killed, injured FROM attacks WHERE attack_date = ?').get(today);
  assert.deepEqual([kyiv.killed, kyiv.injured], [7, 5], 'a stated higher toll replaces the first report');
  await scan([[finding({ attackKilled: 90, incidentKey: 'kindergarten-3', incidentSummary: 'kindergarten damaged' })]]);
  assert.equal(db.prepare('SELECT killed FROM attacks WHERE attack_date = ?').get(today).killed, 7, 'an unstated toll is ignored');

  const quiet = await scan([[]]);
  assert.match(quiet.error_message, /No findings although \d+ source/, 'a suspicious empty extraction is recorded');

  assert.equal(matchingIncident({ district: 'Darnytskyi district', summary: 'x fell on a school', killed: 0, injured: 0,
    casualtiesKnown: false, sources: ['a'] }, []), null);
  console.log('Incident consolidation, toll and collector tests passed.');
} finally {
  globalThis.fetch = realFetch;
  rmSync(dir, { recursive: true, force: true });
}
