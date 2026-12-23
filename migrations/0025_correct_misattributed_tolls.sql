-- Corrections found in the 23 Dec 2026 review. Every row is addressed by its
-- exact external id; the evidence for each is in docs/DATA_CORRECTIONS.md.

CREATE TABLE research_correction_archive (
  migration TEXT NOT NULL,
  record_type TEXT NOT NULL CHECK (record_type IN ('attack','incident')),
  external_id TEXT NOT NULL,
  record_json TEXT NOT NULL,
  archived_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (migration, record_type, external_id)
);

CREATE TABLE correction_0025 (external_id TEXT PRIMARY KEY, action TEXT NOT NULL);

-- 1. Not Russian attacks, or not on that date at all: the Brovary helicopter
--    crash of 18 Jan 2023 (three dates), a commemoration text of 4 Jun 2022, a
--    grenade accident of 17 Sep 2023, the Kyiv shooting of 18 Apr 2026 and the
--    car explosion of 11 Dec 2026.
-- 2. One strike stored again under a neighbouring date from the same article,
--    or under a raion where it did not happen (Vyshneve as Vyshhorod or
--    Boryspil, Dymer as Bila Tserkva).
INSERT INTO correction_0025(external_id, action) VALUES
  ('auto-attack-20220604-kyiv-city', 'remove'),
  ('auto-attack-20220625-kyiv-city', 'remove'),
  ('auto-attack-20220627-kyiv-city', 'remove'),
  ('auto-attack-20221009-kyiv-oblast', 'remove'),
  ('auto-attack-20230117-kyiv-oblast', 'remove'),
  ('auto-attack-20230118-kyiv-oblast', 'remove'),
  ('auto-attack-20230119-kyiv-city', 'remove'),
  ('auto-attack-20230917-kyiv-oblast', 'remove'),
  ('auto-attack-20240810-kyiv-oblast', 'remove'),
  ('auto-attack-20240812-kyiv-oblast', 'remove'),
  ('auto-attack-20250618-kyiv-city', 'remove'),
  ('auto-attack-20250620-kyiv-city', 'remove'),
  ('auto-attack-20251024-kyiv-city', 'remove'),
  ('auto-attack-20251027-kyiv-city', 'remove'),
  ('auto-attack-20251127-kyiv-oblast', 'remove'),
  ('auto-attack-20251128-kyiv-oblast', 'remove'),
  ('auto-attack-20251226-kyiv-oblast', 'remove'),
  ('auto-attack-20260129-kyiv-oblast', 'remove'),
  ('auto-attack-20260130-kyiv-oblast', 'remove'),
  ('auto-attack-20260221-kyiv-oblast', 'remove'),
  ('auto-attack-20260418-kyiv-city', 'remove'),
  ('auto-attack-20260523-kyiv-city', 'remove'),
  ('auto-attack-20260523-kyiv-oblast', 'remove'),
  ('auto-attack-20260704-kyiv-oblast', 'remove'),
  ('auto-attack-20260705-kyiv-oblast', 'remove'),
  ('auto-attack-20261211-kyiv-city', 'remove'),
  ('auto-incident-20220604-kyiv-city-kyiv-03cpakqvbbuae', 'remove'),
  ('auto-incident-20220625-kyiv-city-kyiv-17i84wffk2bn6', 'remove'),
  ('auto-incident-20220627-kyiv-city-kyiv-0p9rybe39lbhd', 'remove'),
  ('auto-incident-20221009-kyiv-oblast-kyiv-oblast-2hcfxpommlk4o', 'remove'),
  ('auto-incident-20230117-kyiv-oblast-kyiv-oblast-2a3zupgwc6vgn', 'remove'),
  ('auto-incident-20230118-kyiv-oblast-kyiv-oblast-0l6boydi98xq8', 'remove'),
  ('auto-incident-20230119-kyiv-city-kyiv-1mybes49k8oqa', 'remove'),
  ('auto-incident-20230917-kyiv-oblast-kyiv-oblast-3160i7td4jizl', 'remove'),
  ('auto-incident-20240810-kyiv-oblast-kyiv-oblast-13n39180rl92z', 'remove'),
  ('auto-incident-20240812-kyiv-oblast-kyiv-oblast-1q982027171s4', 'remove'),
  ('auto-incident-20250620-kyiv-city-kyiv-1sx1l7tqymgzd', 'remove'),
  ('auto-incident-20251024-kyiv-city-kyiv-30a5u7t7y5a21', 'remove'),
  ('auto-incident-20251027-kyiv-city-kyiv-1st3sn4vtr49q', 'remove'),
  ('auto-incident-20251127-kyiv-oblast-kyiv-oblast-1oebu50zjvc5v', 'remove'),
  ('auto-incident-20251128-kyiv-oblast-kyiv-oblast-1nqndc6dlabf9', 'remove'),
  ('auto-incident-20251226-kyiv-oblast-kyiv-oblast-1x21e3dbeb1jp', 'remove'),
  ('auto-incident-20260129-kyiv-oblast-kyiv-oblast-1t1d8n2inzskk', 'remove'),
  ('auto-incident-20260130-kyiv-oblast-kyiv-oblast-0bnsulelq7zzo', 'remove'),
  ('auto-incident-20260221-kyiv-oblast-boryspilskyi-raion-0rkenygmehckt', 'remove'),
  ('auto-incident-20260418-kyiv-city-kyiv', 'remove'),
  ('auto-incident-20260523-kyiv-city-kyiv', 'remove'),
  ('auto-incident-20260523-kyiv-oblast-bilotserkivskyi-raion', 'remove'),
  ('auto-incident-20260523-kyiv-oblast-boryspilskyi-raion', 'remove'),
  ('auto-incident-20260523-kyiv-oblast-brovarskyi-raion', 'remove'),
  ('auto-incident-20260523-kyiv-oblast-buchanskyi-raion', 'remove'),
  ('auto-incident-20260523-kyiv-oblast-fastivskyi-raion', 'remove'),
  ('auto-incident-20260523-kyiv-oblast-obukhivskyi-raion', 'remove'),
  ('auto-incident-20260523-kyiv-oblast-vyshhorodskyi-raion', 'remove'),
  ('auto-incident-20260704-kyiv-oblast-kyiv-oblast-0ovmzsb72em09', 'remove'),
  ('auto-incident-20260705-kyiv-oblast-kyiv-oblast', 'remove'),
  ('auto-incident-20261211-kyiv-city-kyiv-21hgoyrx83ep6', 'remove'),
  ('auto-incident-20260927-kyiv-oblast-vyshhorodskyi-raion-0pp1nm8aqkzh6', 'remove'),
  ('auto-incident-20260927-kyiv-oblast-vyshhorodskyi-raion-2q72ikzcfo6hb', 'remove'),
  ('auto-incident-20260927-kyiv-oblast-vyshhorodskyi-raion-1drvnccyitrxm', 'remove'),
  ('auto-incident-20260929-kyiv-oblast-vyshhorodskyi-raion-2u1v9kfbcpczo', 'remove'),
  ('auto-incident-20260929-kyiv-oblast-kyiv-oblast-1deze7y7knyzo', 'remove'),
  ('auto-incident-20260929-kyiv-oblast-kyiv-oblast-312mjorruym5d', 'remove'),
  ('auto-incident-20260929-kyiv-oblast-vyshhorodskyi-raion-174b0wj6b4mjt', 'remove'),
  ('auto-incident-20261122-kyiv-oblast-bilotserkivskyi-raion-1nhd9zi09jvsa', 'remove'),
  ('auto-incident-20261122-kyiv-oblast-boryspilskyi-raion-35lkbeaqwuw5b', 'remove'),
  ('auto-incident-20261122-kyiv-oblast-boryspilskyi-raion-0bpro3o7qy795', 'remove');

-- 3. Tolls of another place or day. Unknown is not zero.
INSERT INTO correction_0025(external_id, action) VALUES
  ('auto-attack-20240124-kyiv-city', 'unknown'),
  ('auto-attack-20260929-kyiv-city', 'unknown'),
  ('auto-attack-20261013-kyiv-oblast', 'unknown'),
  ('auto-attack-20261016-kyiv-oblast', 'unknown'),
  ('auto-attack-20261123-kyiv-oblast', 'unknown'),
  ('auto-attack-20261124-kyiv-oblast', 'unknown'),
  ('auto-attack-20261125-kyiv-city', 'unknown'),
  ('auto-incident-20251129-kyiv-oblast-brovarskyi-raion-2i334ccaary6x', 'unknown'),
  ('auto-incident-20260928-kyiv-oblast-kyiv-oblast-01bsvncltxom1', 'unknown'),
  ('auto-incident-20260928-kyiv-oblast-kyiv-oblast-0pff6p0j1bi6w', 'unknown'),
  ('auto-incident-20261013-kyiv-oblast-brovarskyi-raion-0i4r1r4ji9gat', 'unknown'),
  ('auto-incident-20261013-kyiv-oblast-buchanskyi-raion-0a5zm0tif19m6', 'unknown'),
  ('auto-incident-20261013-kyiv-oblast-kyiv-oblast-277n8og1pzjqi', 'unknown'),
  ('auto-incident-20261020-kyiv-oblast-obukhivskyi-raion-3h8k3cnc0tut6', 'unknown'),
  ('auto-incident-20261021-kyiv-oblast-fastivskyi-raion-3oj2mrxl0i6s2', 'unknown'),
  ('auto-incident-20261021-kyiv-oblast-buchanskyi-raion-09l84x1swt2pe', 'unknown'),
  ('auto-incident-20261121-kyiv-oblast-buchanskyi-raion-2cyw175beay9s', 'unknown'),
  ('auto-incident-20261121-kyiv-oblast-bilotserkivskyi-raion-2cucovhysyimt', 'unknown'),
  ('auto-incident-20260929-kyiv-oblast-kyiv-oblast-0mj3p3g457hsx', 'unknown'),
  ('auto-incident-20260929-kyiv-oblast-kyiv-oblast-2b78mzjmkq5f2', 'unknown'),
  ('auto-incident-20260927-kyiv-oblast-kyiv-oblast-3vl770sobr0hb', 'unknown'),
  ('auto-incident-20260927-kyiv-oblast-kyiv-oblast-389w6sk9ypf3a', 'unknown'),
  ('auto-incident-20261122-kyiv-oblast-buchanskyi-raion-1dq1yangmt0gs', 'unknown'),
  ('auto-incident-20261123-kyiv-oblast-buchanskyi-raion-2i0pd2t6zyyqb', 'unknown'),
  ('auto-incident-20261008-kyiv-oblast-buchanskyi-raion-2exqii0u47qro', 'unknown'),
  ('auto-incident-20261022-kyiv-city-kyiv-1n71zm85ntex1', 'unknown'),
  ('auto-incident-20261202-kyiv-oblast-kyiv-oblast-22v43dg55yn84', 'unknown'),
  ('auto-incident-20261124-kyiv-oblast-kyiv-oblast-2m69j71oy0m07', 'unknown'),
  ('auto-incident-20261202-kyiv-city-kyiv-28ahuut21wltb', 'unknown');

-- 4. 10 Oct 2026: the model wrote the number of injured people as killed.
INSERT INTO correction_0025(external_id, action) VALUES
  ('auto-incident-20261010-kyiv-oblast-buchanskyi-raion-05f3ulzg8cspk', 'injured-only'),
  ('auto-incident-20261010-kyiv-oblast-obukhivskyi-raion-1uwp9tw030urg', 'injured-only'),
  ('auto-incident-20261010-kyiv-oblast-boryspilskyi-raion-3uidc5gozew4s', 'injured-only'),
  ('auto-incident-20261010-kyiv-oblast-buchanskyi-raion-2yckhu54m00eb', 'injured-only'),
  ('auto-incident-20261010-kyiv-oblast-boryspilskyi-raion-1u646eyjkg4tc', 'injured-only'),
  ('auto-incident-20261010-kyiv-oblast-kyiv-oblast-2iya414m760q1', 'injured-only'),
  ('auto-incident-20261010-kyiv-oblast-obukhivskyi-raion-35nn8stiw9ij6', 'injured-only');

-- 5. Tolls frozen at the first report, or never read.
CREATE TABLE correction_0025_toll (external_id TEXT PRIMARY KEY, killed INTEGER NOT NULL, injured INTEGER NOT NULL);
INSERT INTO correction_0025_toll(external_id, killed, injured) VALUES
  ('auto-attack-20250617-kyiv-city', 28, 142),
  ('auto-attack-20250927-kyiv-oblast', 0, 30),
  ('auto-attack-20251129-kyiv-oblast', 1, 14),
  ('auto-attack-20251227-kyiv-oblast', 1, 7),
  ('auto-attack-20260925-kyiv-city', 7, 59),
  ('auto-attack-20260927-kyiv-oblast', 3, 8),
  ('auto-attack-20260928-kyiv-city', 2, 26),
  ('auto-attack-20260928-kyiv-oblast', 0, 2),
  ('auto-attack-20260930-kyiv-city', 3, 5),
  ('auto-attack-20260930-kyiv-oblast', 1, 9),
  ('auto-attack-20261008-kyiv-oblast', 1, 9),
  ('auto-attack-20261010-kyiv-oblast', 0, 4),
  ('auto-attack-20261012-kyiv-city', 2, 11),
  ('auto-attack-20261012-kyiv-oblast', 1, 3),
  ('auto-attack-20261013-kyiv-city', 3, 25),
  ('auto-attack-20261014-kyiv-city', 2, 11),
  ('auto-attack-20261019-kyiv-oblast', 4, 25),
  ('auto-attack-20261020-kyiv-city', 1, 21),
  ('auto-attack-20261020-kyiv-oblast', 3, 12),
  ('auto-attack-20261021-kyiv-city', 2, 2),
  ('auto-attack-20261112-kyiv-city', 1, 5),
  ('auto-attack-20261117-kyiv-city', 2, 1),
  ('auto-attack-20261119-kyiv-city', 1, 5),
  ('auto-attack-20261122-kyiv-oblast', 15, 40),
  ('auto-attack-20261201-kyiv-city', 5, 64),
  ('auto-attack-20261202-kyiv-city', 10, 59),
  ('auto-attack-20261204-kyiv-city', 2, 12),
  ('auto-attack-20261205-kyiv-city', 0, 6),
  ('auto-attack-20261210-kyiv-city', 0, 4);

INSERT INTO research_correction_archive(migration, record_type, external_id, record_json)
SELECT '0025', 'attack', a.external_id, json_object(
  'attack_date', a.attack_date, 'scope', a.scope, 'threat_types', json(a.threat_types_json), 'summary', a.summary,
  'verification', a.verification, 'confidence', a.confidence, 'killed', a.killed, 'injured', a.injured,
  'casualty_status', a.casualty_status,
  'source_item_ids', (SELECT json_group_array(s.source_item_id) FROM attack_sources s WHERE s.attack_id = a.id))
FROM attacks a
WHERE a.external_id IN (SELECT external_id FROM correction_0025 UNION SELECT external_id FROM correction_0025_toll);

INSERT INTO research_correction_archive(migration, record_type, external_id, record_json)
SELECT '0025', 'incident', i.external_id, json_object(
  'incident_date', i.incident_date, 'scope', i.scope, 'admin_area', i.admin_area, 'summary', i.current_summary,
  'impact_kind', i.impact_kind, 'threat_types', json(i.threat_types_json), 'verification', i.verification,
  'attack_external_id', i.attack_external_id,
  'updates', (SELECT json_group_array(json_object('killed', u.killed, 'injured', u.injured, 'is_current', u.is_current))
              FROM incident_updates u WHERE u.incident_id = i.id),
  'source_item_ids', (SELECT json_group_array(s.source_item_id) FROM incident_sources s WHERE s.incident_id = i.id))
FROM incidents i
WHERE i.external_id IN (SELECT external_id FROM correction_0025)
   OR i.external_id = 'auto-incident-20250618-kyiv-city-solomianskyi-district-0uq0m5bn3ffij';

-- The 17 Jun 2025 attack was stored under 18 Jun, the end of rescue work.
INSERT OR IGNORE INTO attack_sources(attack_id, source_item_id)
SELECT target.id, s.source_item_id
FROM attacks target
JOIN attacks moved ON moved.external_id = 'auto-attack-20250618-kyiv-city'
JOIN attack_sources s ON s.attack_id = moved.id
WHERE target.external_id = 'auto-attack-20250617-kyiv-city';

UPDATE incidents
SET incident_date = '2025-06-17', attack_external_id = 'auto-attack-20250617-kyiv-city', updated_at = CURRENT_TIMESTAMP
WHERE external_id = 'auto-incident-20250618-kyiv-city-solomianskyi-district-0uq0m5bn3ffij';

DELETE FROM incidents WHERE external_id IN (SELECT external_id FROM correction_0025 WHERE action = 'remove');
DELETE FROM attacks WHERE external_id IN (SELECT external_id FROM correction_0025 WHERE action = 'remove');

UPDATE attacks
SET killed = 0, injured = 0, casualty_status = 'unknown', updated_at = CURRENT_TIMESTAMP
WHERE external_id IN (SELECT external_id FROM correction_0025 WHERE action = 'unknown');

UPDATE incident_updates
SET killed = NULL, injured = NULL
WHERE incident_id IN (
  SELECT i.id FROM incidents i JOIN correction_0025 c ON c.external_id = i.external_id WHERE c.action = 'unknown'
);

UPDATE incident_updates
SET injured = MAX(killed, injured), killed = 0
WHERE incident_id IN (
  SELECT i.id FROM incidents i JOIN correction_0025 c ON c.external_id = i.external_id WHERE c.action = 'injured-only'
);

UPDATE attacks
SET killed = (SELECT t.killed FROM correction_0025_toll t WHERE t.external_id = attacks.external_id),
    injured = (SELECT t.injured FROM correction_0025_toll t WHERE t.external_id = attacks.external_id),
    casualty_status = 'confirmed', updated_at = CURRENT_TIMESTAMP
WHERE external_id IN (SELECT external_id FROM correction_0025_toll);

-- 6. The page that states a corrected toll becomes a source of that attack.
INSERT OR IGNORE INTO sources(key, name, base_url, source_type, authority_rank)
VALUES ('review:2026-12-23', 'Manual review 23 Dec 2026', 'https://air-alert-stat.com', 'media', 2);

CREATE TABLE correction_0025_source (external_id TEXT NOT NULL, url TEXT NOT NULL, note TEXT NOT NULL);
INSERT INTO correction_0025_source(external_id, url, note) VALUES
  ('auto-attack-20260925-kyiv-city', 'https://interfax.com.ua/news/general/1210215.html', 'Toll for 2026-09-25: 7 killed, 59 injured'),
  ('auto-attack-20260928-kyiv-city', 'https://interfax.com.ua/news/general/1211297.html', 'Toll for 2026-09-28: 2 killed, 26 injured'),
  ('auto-attack-20261012-kyiv-city', 'https://zmina.info/news/u-kyyevi-vnaslidok-ataky-drona-zagynula-zhinka-shhe-11-lyudej-zaznaly-poranen/', 'Toll for 2026-10-12: 2 killed, 11 injured'),
  ('auto-attack-20261013-kyiv-city', 'https://armyinform.com.ua/2026/10/14/balistyka-na-kyyiv-vorog-atakuvav-stolyczyu-hronika-obstriliv/', 'Toll for 2026-10-13: 3 killed, 25 injured'),
  ('auto-attack-20261014-kyiv-city', 'https://lb.ua/society/2026/10/14/773216_rosiya_znovu_atakuvala.html', 'Toll for 2026-10-14: 2 killed, 11 injured'),
  ('auto-attack-20261020-kyiv-city', 'https://interfax.com.ua/news/general/1223541.html', 'Toll for 2026-10-20: 1 killed, 21 injured'),
  ('auto-attack-20261021-kyiv-city', 'https://suspilne.media/kyiv/1432729-rosia-atakuvala-kiiv-dronami-u-svatosinskomu-rajoni-zaginuli-dvoe-ludej/', 'Toll for 2026-10-21: 2 killed, 2 injured'),
  ('auto-attack-20261112-kyiv-city', 'https://www.slovoidilo.ua/2026/11/12/novyna/suspilstvo/vorozhyj-dron-vluchyv-devyatypoverxivku-kyyevi-spalaxnula-pozhezha-ye-poraneni', 'Toll for 2026-11-12: 1 killed, 5 injured'),
  ('auto-attack-20261117-kyiv-city', 'https://www.pravda.com.ua/news/2026/11/17/8063228/', 'Toll for 2026-11-17: 2 killed, 1 injured'),
  ('auto-attack-20261119-kyiv-city', 'https://suspilne.media/kyiv/1455038-zaginula-ludina-e-travmovani-nadvecir-rosiani-znovu-atakuvali-kiiv/', 'Toll for 2026-11-19: 1 killed, 5 injured'),
  ('auto-attack-20261201-kyiv-city', 'https://my.ua/uk/news/cluster/2026-12-01-kilkist-postrazhdalikh-vid-ataki-rf-po-kiievu-zrosla-do-64-zaginuli-5-liudei-natspolitsiia', 'Toll for 2026-12-01: 5 killed, 64 injured'),
  ('auto-attack-20261202-kyiv-city', 'https://www.pravda.com.ua/news/2026/12/04/8066022/', 'Toll for 2026-12-02: 10 killed, 59 injured'),
  ('auto-attack-20261204-kyiv-city', 'https://glavcom.ua/kyiv/news/ataka-na-kijiv-1160147.html', 'Toll for 2026-12-04: 2 killed, 12 injured');

INSERT OR IGNORE INTO source_items(source_id, url, title, raw_text, content_hash)
SELECT s.id, c.url, c.note, c.note, 'review-0025:' || c.url
FROM correction_0025_source c JOIN sources s ON s.key = 'review:2026-12-23'
JOIN attacks a ON a.external_id = c.external_id;

INSERT OR IGNORE INTO attack_sources(attack_id, source_item_id)
SELECT a.id, si.id
FROM correction_0025_source c
JOIN attacks a ON a.external_id = c.external_id
JOIN source_items si ON si.content_hash = 'review-0025:' || c.url;

DROP TABLE correction_0025_source;
DROP TABLE correction_0025_toll;
DROP TABLE correction_0025;

-- 7. Historical research returned no findings for every date from 25 Nov, even
--    for 2 Dec 2026, because the site menu filled the text limit. Run the
--    recent empty dates again.
UPDATE automated_research_days
SET status = 'pending', attempts = 0, last_started_at = NULL, lease_expires_at = NULL,
    completed_at = NULL, last_error = NULL, outcome = NULL, findings_count = 0,
    updated_at = CURRENT_TIMESTAMP
WHERE status <> 'running'
  AND event_date BETWEEN '2026-09-24' AND '2026-12-16'
  AND COALESCE(outcome, 'no-findings') = 'no-findings';
