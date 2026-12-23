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
import { applyStatedTollPolicy, statesDeaths, statesInjuries, supportedToll } from '../shared/stated-toll.mjs';
import { statedDates, statedEventDate } from '../shared/stated-event-date.mjs';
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

// --- A later day keeps its own events (2 Dec 2026 must not land on 1 Dec).
const nextDay = (toll, sources) => consolidateIncidents([
  city('drone hit an infrastructure facility', ['roundup']),
  row('2026-12-02', 'kyiv-city', 'Solomianskyi district', toll, 'infrastructure facility hit', sources),
]).map((i) => i.date);
assert.deepEqual(nextDay([3, 5], ['roundup']), ['2026-12-01', '2026-12-02'], 'a toll the earlier day does not have is a new event');
assert.deepEqual(nextDay(null, ['roundup', 'own-day']), ['2026-12-01', '2026-12-02'], 'a source of its own day is a new event');
assert.deepEqual(nextDay(null, ['roundup']), ['2026-12-01'], 'only the old report, so the old event');

// --- A regional total is not the toll of one raion (27 Sep 2026).
const total = consolidateIncidents([
  oblast('2026-09-27', 'Brovarskyi raion', null, 'warehouses on fire', ['koda-total']),
  oblast('2026-09-27', 'Buchanskyi raion', [2, 3], 'house hit', ['koda-bucha']),
  oblast('2026-09-27', 'Kyiv Oblast', [3, 8], 'warehouses and houses damaged', ['koda-total']),
]);
assert.equal(total.reduce((sum, i) => sum + i.killed, 0), 2);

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

// --- A death count must be written in the source.
assert.ok(statesDeaths('Унаслідок удару загинули троє людей, ще четверо постраждали.', 3));
assert.ok(!statesDeaths('Унаслідок удару загинули троє людей, ще четверо постраждали.', 4), 'the injured are not the dead');
assert.ok(!statesDeaths('У Київській області постраждали четверо людей.', 4));
assert.ok(statesDeaths('Двадцять три людини були вбиті одним ударом.', 23));
assert.ok(statesDeaths('Цей обстріл забрав життя 28 людей.', 28));
assert.ok(statesDeaths('Унаслідок удару загинула 21-річна дівчина.', 1));
assert.ok(!statesDeaths('Унаслідок удару загинула 21-річна дівчина.', 21), 'an age is not a toll');
assert.ok(statesDeaths('Росіяни вбили жінку та чоловіка.', 2));
assert.ok(!statesDeaths('За попередньою інформацією, загиблих немає, один дрон збито.', 1));
assert.ok(statesInjuries('Кількість постраждалих зросла до 24.', 24));
assert.deepEqual(supportedToll({ killed: 4, injured: 4 }, ['Четверо людей постраждали.']), { killed: 0, injured: 4 });
assert.equal(supportedToll({ killed: 6, injured: 26 }, ['Удар по місту.']), null, 'unknown is not zero');
const checked = applyStatedTollPolicy({
  sourceIndexes: [0, 1], attackKilled: 2, attackInjured: 7, attackCasualtyStatus: 'reported',
  incidentKilled: 1, incidentInjured: 0, incidentCasualtyStatus: 'reported',
}, [{ title: 'Київ', text: 'Загинула жінка.' }, { title: '2 загиблих, 7 поранених', text: '', discoveryOnly: true }]);
assert.deepEqual([checked.attackKilled, checked.attackCasualtyStatus, checked.incidentKilled], [null, 'unknown', 1]);

// --- The article's own date wins over the model's (29 Sep 2026, Vyshhorod).
const byline = 'Ольга Глущенко — 30 вересня, 05:04 ';
assert.equal(statedEventDate('2026-09-29', [`${byline}У ніч на середу, 30 вересня, загинула дитина.`]), '2026-09-30');
assert.equal(statedEventDate('2026-09-29', [`${byline}Увечері 29 вересня та в ніч на 30 вересня атакували Київ.`]), '2026-09-29');
assert.equal(statedEventDate('2026-09-29', [`${byline}Росіяни атакували Київщину.`]), '2026-09-29', 'the byline is not the event date');
assert.equal(statedEventDate('2026-12-02', ['День жалоби за загиблими 2 та 3 грудня. Вранці 3 грудня тривога.']), '2026-12-02');
assert.equal(statedEventDate('2022-03-12', ['11 березня була організована евакуація.']), '2022-03-12', 'not the time of a strike');
assert.equal(statedEventDate('2026-12-02', ['Внаслідок російської атаки 3 грудня у Фастівському районі загинула людина.']), '2026-12-03');
assert.deepEqual(statedDates('Вночі 31 грудня', '2027-01-01'), ['2026-12-31']);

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
  addAttack('auto-attack-20250617-kyiv-city', 0, 0);
  addAttack('auto-attack-20250618-kyiv-city', 28, 142);
  addAttack('auto-attack-20261010-kyiv-oblast', 4, 4);
  addAttack('auto-attack-20261201-kyiv-city', 0, 0);
  addIncident('auto-incident-20261010-kyiv-oblast-obukhivskyi-raion-35nn8stiw9ij6', '2026-10-10', 'kyiv-oblast', 'Obukhivskyi raion', 'houses damaged', [2, 0], ['https://k']);
  addIncident('auto-incident-20230118-kyiv-oblast-kyiv-oblast-0l6boydi98xq8', '2023-01-18', 'kyiv-oblast', 'Kyiv Oblast', 'helicopter crash', [1, 11], ['https://a']);
  addIncident('auto-incident-x1', '2026-11-22', 'kyiv-oblast', 'Vyshhorodskyi raion', 'residential building hit', [11, 7], ['https://up23']);
  addIncident('auto-incident-x2', '2026-11-23', 'kyiv-oblast', 'Vyshhorodskyi raion', 'strike on a residential building', [11, 7], ['https://up23']);
  addIncident('auto-incident-x3', '2026-11-23', 'kyiv-oblast', 'Obukhivskyi raion', 'Darnytskyi bridge damaged', null, ['https://up24']);
  addAttack('auto-attack-20261111-kyiv-oblast', 2, 2);
  addAttack('auto-attack-20261112-kyiv-oblast', 2, 2);
  addIncident('auto-incident-20261112-kyiv-oblast-kyiv-oblast-1mny8be6d1mhu', '2026-11-12', 'kyiv-oblast', 'Kyiv Oblast', 'two firefighters killed', [2, 2], ['https://y']);
  addAttack('auto-attack-20261125-kyiv-city', 0, 4);
  addAttack('auto-attack-20261126-kyiv-city', 0, 7);
  addAttack('auto-attack-20261202-kyiv-oblast', 1, 10);
  addIncident('auto-incident-20261202-kyiv-oblast-fastivskyi-raion-23k45jmi8lu5j', '2026-12-02', 'kyiv-oblast', 'Fastivskyi raion', 'civilian casualties', [1, 10], ['https://www.pravda.com.ua/news/2026/12/03/8065829/']);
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
  assert.equal((await range('2025-06-18', '2025-06-18')).stats.attackCount, 0, 'one attack, one date');
  const injuredOnly = await range('2026-10-10', '2026-10-10');
  assert.deepEqual([injuredOnly.stats.killed, injuredOnly.stats.injured], [0, 4], 'injured people were counted as killed');
  assert.deepEqual([injuredOnly.incidents[0].killed, injuredOnly.incidents[0].injured], [0, 2]);
  const yahotyn = await range('2026-11-11', '2026-11-12');
  assert.deepEqual([yahotyn.stats.killed, yahotyn.incidents[0].date], [2, '2026-11-11'], 'the date stated in the article');
  assert.equal((await range('2026-11-25', '2026-11-26')).stats.injured, 7, 'one strike across midnight');
  const second = await range('2026-12-02', '2026-12-02', 'kyiv-oblast');
  assert.deepEqual([second.stats.killed, second.stats.injured, second.stats.incidentCount], [1, 5, 0], 'the toll of 3 December stays there');
  const october = (await range('2026-10-03', '2026-10-03', 'kyiv-city')).stats;
  assert.deepEqual([october.attackCount, october.killed, october.injured], [1, 0, 2], 'the missing attack is added');
  const october3 = db.prepare(`SELECT si.url FROM attack_sources s JOIN source_items si ON si.id = s.source_item_id
    JOIN attacks a ON a.id = s.attack_id WHERE a.external_id = 'auto-attack-20261003-kyiv-city'`).all();
  assert.deepEqual(october3.map((row) => new URL(row.url).hostname), ['www.slovoidilo.ua'], 'the wrong source link is gone');
  const december = await range('2026-12-01', '2026-12-01');
  assert.deepEqual([december.stats.killed, december.stats.injured], [5, 64]);
  const archived = db.prepare("SELECT record_json FROM research_correction_archive WHERE external_id = 'auto-attack-20250618-kyiv-city'").get();
  assert.equal(JSON.parse(archived.record_json).killed, 28, 'a removed row can be restored');
  assert.equal(db.prepare("SELECT COUNT(*) n FROM attack_sources x JOIN attacks a ON a.id = x.attack_id WHERE a.external_id = 'auto-attack-20261201-kyiv-city'").get().n, 1);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE name LIKE 'correction_00%'").get().n, 0);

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

  // A historical search reads the next day's articles; their strikes stay there.
  const yesterday = new Date(Date.parse(`${today}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  const history = async () => {
    db.exec("UPDATE automated_research_days SET status = 'done'; DELETE FROM ingestion_state WHERE key = 'automated_backfill_last_started'");
    db.prepare("INSERT OR REPLACE INTO automated_research_days(event_date, status) VALUES (?, 'pending')").run(yesterday);
    env.AI = { run: async () => ({ response: { findings: [finding({ eventDate: yesterday, incidentKey: 'night', incidentSummary: 'kindergarten damaged' })] } }) };
    await research.runNativeBackfill(env);
    const run = db.prepare('SELECT * FROM automated_research_runs ORDER BY id DESC LIMIT 1').get();
    assert.deepEqual([run.kind, run.target_date, run.status], ['backfill', yesterday, 'success'], run.error_message);
    return db.prepare('SELECT COUNT(*) AS n FROM attacks WHERE attack_date = ?').get(yesterday).n;
  };
  const cite = db.prepare(`INSERT OR IGNORE INTO attack_sources(attack_id, source_item_id)
    SELECT a.id, si.id FROM attacks a, source_items si WHERE a.attack_date = ?`);
  cite.run(today);
  assert.equal(await history(), 0, 'the next day already cites the article');
  db.prepare('DELETE FROM attack_sources WHERE attack_id IN (SELECT id FROM attacks WHERE attack_date = ?)').run(today);
  assert.equal(await history(), 1, 'an article nobody cites is stored');

  const quiet = await scan([[]]);
  assert.match(quiet.error_message, /No findings although \d+ source/, 'a suspicious empty extraction is recorded');

  assert.equal(matchingIncident({ district: 'Darnytskyi district', summary: 'x fell on a school', killed: 0, injured: 0,
    casualtiesKnown: false, sources: ['a'] }, []), null);
  console.log('Incident consolidation, toll and collector tests passed.');
} finally {
  globalThis.fetch = realFetch;
  rmSync(dir, { recursive: true, force: true });
}
