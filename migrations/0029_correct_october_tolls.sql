-- Migration 0028 gave the 3 Oct 2026 attack a link that opens a general news
-- list and left its toll unknown. Evidence: docs/DATA_CORRECTIONS.md.

INSERT INTO research_correction_archive(migration, record_type, external_id, record_json)
SELECT '0029', 'attack', external_id, json_object('attack_date', attack_date, 'killed', killed,
  'injured', injured, 'casualty_status', casualty_status)
FROM attacks WHERE external_id IN ('auto-attack-20261003-kyiv-city', 'auto-attack-20261019-kyiv-oblast');

DELETE FROM attack_sources WHERE source_item_id IN (
  SELECT id FROM source_items WHERE content_hash LIKE 'review-0028:https://34.ua/%');
DELETE FROM source_items WHERE content_hash LIKE 'review-0028:https://34.ua/%';

UPDATE attacks SET killed = 0, injured = 2, casualty_status = 'confirmed', confidence = 'high',
  updated_at = CURRENT_TIMESTAMP
WHERE external_id = 'auto-attack-20261003-kyiv-city';
UPDATE attacks SET killed = 4, injured = 27, casualty_status = 'confirmed', updated_at = CURRENT_TIMESTAMP
WHERE external_id = 'auto-attack-20261019-kyiv-oblast';

INSERT OR IGNORE INTO source_items(source_id, url, title, raw_text, content_hash)
SELECT id, 'https://www.slovoidilo.ua/2026/10/03/novyna/suspilstvo/rankovyj-udar-po-pivnichnomu-mostu-kyyevi-nazvaly-kilkist-postrazhdalyx',
  'Toll for 2026-10-03: 0 killed, 2 injured', 'Toll for 2026-10-03: 0 killed, 2 injured', 'review-0029:2026-10-03'
FROM sources WHERE key = 'review:2026-12-23';
INSERT OR IGNORE INTO source_items(source_id, url, title, raw_text, content_hash)
SELECT id, 'https://suspilne.media/kyiv/1431883-na-kiivsini-protagom-dobi-vnaslidok-ataki-rf-zaginulo-cetvero-ludej/',
  'Toll for 2026-10-19: 4 killed, 27 injured', 'Toll for 2026-10-19: 4 killed, 27 injured', 'review-0029:2026-10-19'
FROM sources WHERE key = 'review:2026-12-23';

INSERT OR IGNORE INTO attack_sources(attack_id, source_item_id)
SELECT a.id, si.id FROM attacks a JOIN source_items si ON si.content_hash = 'review-0029:' || a.attack_date
WHERE a.external_id IN ('auto-attack-20261003-kyiv-city', 'auto-attack-20261019-kyiv-oblast');

-- One LB.ua report covers both days.
UPDATE source_items SET title = 'Tolls for 2 and 3 December 2026', raw_text = 'Tolls for 2 and 3 December 2026'
WHERE content_hash = 'review-0028:https://lb.ua/society/2026/12/03/785543_ataka_droniv_kiyivschini_ie.html';
