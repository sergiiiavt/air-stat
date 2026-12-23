-- Tolls that rose after the last stored report, and one missing attack.
-- Evidence: docs/DATA_CORRECTIONS.md.

CREATE TABLE correction_0028 (
  external_id TEXT PRIMARY KEY, attack_date TEXT NOT NULL, scope TEXT NOT NULL,
  killed INTEGER NOT NULL, injured INTEGER NOT NULL, url TEXT NOT NULL
);
INSERT INTO correction_0028(external_id, attack_date, scope, killed, injured, url) VALUES
  ('auto-attack-20261202-kyiv-oblast', '2026-12-02', 'kyiv-oblast', 1, 5, 'https://lb.ua/society/2026/12/03/785543_ataka_droniv_kiyivschini_ie.html'),
  ('auto-attack-20261203-kyiv-oblast', '2026-12-03', 'kyiv-oblast', 1, 17, 'https://lb.ua/society/2026/12/03/785543_ataka_droniv_kiyivschini_ie.html'),
  ('auto-attack-20261222-kyiv-city', '2026-12-22', 'kyiv-city', 2, 18, 'https://hromadske.radio/news/2026/12/23/ataka-na-kyiv-kilkist-zahyblykh-zrosla-do-2-shche-18-liudey-postrazhdaly');

INSERT INTO research_correction_archive(migration, record_type, external_id, record_json)
SELECT '0028', 'attack', a.external_id, json_object('attack_date', a.attack_date, 'killed', a.killed,
  'injured', a.injured, 'casualty_status', a.casualty_status)
FROM attacks a JOIN correction_0028 c ON c.external_id = a.external_id;

UPDATE attacks
SET killed = (SELECT c.killed FROM correction_0028 c WHERE c.external_id = attacks.external_id),
    injured = (SELECT c.injured FROM correction_0028 c WHERE c.external_id = attacks.external_id),
    casualty_status = 'confirmed', updated_at = CURRENT_TIMESTAMP
WHERE external_id IN (SELECT external_id FROM correction_0028);

-- 3 Oct 2026: a drone hit Kyiv in the morning; no stored source reached it.
INSERT OR IGNORE INTO attacks(external_id, attack_date, scope, threat_types_json, summary, verification, confidence,
  killed, injured, casualty_status)
VALUES ('auto-attack-20261003-kyiv-city', '2026-10-03', 'kyiv-city', '["uav"]', 'Russian drone attack on Kyiv',
  'confirmed', 'medium', 0, 0, 'unknown');
INSERT INTO correction_0028(external_id, attack_date, scope, killed, injured, url) VALUES
  ('auto-attack-20261003-kyiv-city', '2026-10-03', 'kyiv-city', 0, 0, 'https://34.ua/novyny-kyiv-3-zhovtnia-2026-vorozha-ataka-reaktyvnym-bpla-ta-vluchannia-u-pivnichnyj-mist');

INSERT OR IGNORE INTO sources(key, name, base_url, source_type, authority_rank)
VALUES ('review:2026-12-23', 'Manual review 23 Dec 2026', 'https://air-alert-stat.com', 'media', 2);

INSERT OR IGNORE INTO source_items(source_id, url, title, raw_text, content_hash)
SELECT DISTINCT s.id, c.url, 'Report on the attack of ' || c.attack_date, 'Report on the attack of ' || c.attack_date,
  'review-0028:' || c.url
FROM correction_0028 c JOIN sources s ON s.key = 'review:2026-12-23'
JOIN attacks a ON a.external_id = c.external_id;

INSERT OR IGNORE INTO attack_sources(attack_id, source_item_id)
SELECT a.id, si.id
FROM correction_0028 c
JOIN attacks a ON a.external_id = c.external_id
JOIN source_items si ON si.content_hash = 'review-0028:' || c.url;

DROP TABLE correction_0028;
