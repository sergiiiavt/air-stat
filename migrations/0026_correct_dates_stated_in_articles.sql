-- Dates and tolls that contradict the date stated in the article itself.
-- Evidence: docs/DATA_CORRECTIONS.md. Since shared/stated-event-date.mjs the
-- collector corrects these cases before storing them.

-- 1. The strikes of the night of 30 Sep 2026, stored again under 29 September
--    by the historical search of 23 Dec. Their 30 September rows stay.
CREATE TABLE correction_0026_remove (external_id TEXT PRIMARY KEY);
INSERT INTO correction_0026_remove(external_id) VALUES
  ('auto-incident-20260929-kyiv-oblast-vyshhorodskyi-raion-3hnytlixozbf0'),
  ('auto-incident-20260929-kyiv-oblast-buchanskyi-raion-0afescd2vblnh'),
  ('auto-incident-20260929-kyiv-city-holosiivskyi-district-3k8w8njci6kq9'),
  ('auto-incident-20260929-kyiv-city-sviatoshynskyi-district-22pxlsp55clqu'),
  ('auto-incident-20260929-kyiv-city-podilskyi-district-18cceixyz7gr1');

-- 2. Stored one day off; the article states the date.
CREATE TABLE correction_0026_move (external_id TEXT PRIMARY KEY, event_date TEXT NOT NULL);
INSERT INTO correction_0026_move(external_id, event_date) VALUES
  ('auto-incident-20250929-kyiv-oblast-kyiv-oblast-0hr3p8onkmkuw', '2025-09-28'),
  ('auto-incident-20261026-kyiv-city-dniprovskyi-district-1jz10m0vam3u0', '2026-10-27'),
  ('auto-incident-20261112-kyiv-oblast-kyiv-oblast-1mny8be6d1mhu', '2026-11-11'),
  ('auto-incident-20221012-kyiv-oblast-buchanskyi-raion-3053yanwcrkxa', '2022-10-13'),
  ('auto-incident-20221016-kyiv-city-kyiv-3bb6i39xgeh7w', '2022-10-17'),
  ('auto-incident-20221026-kyiv-oblast-kyiv-oblast-3akgvubaevbox', '2022-10-27'),
  ('auto-incident-20261012-kyiv-city-desnianskyi-district-190x9uq6x411f', '2026-10-13'),
  ('auto-incident-20261012-kyiv-city-darnytskyi-district-2ni2o127ttgbl', '2026-10-13'),
  ('auto-incident-20261026-kyiv-city-desnianskyi-district-2g279hcc96k6k', '2026-10-27'),
  ('auto-incident-20261026-kyiv-city-podilskyi-district-1ei7a1p3121n0', '2026-10-27'),
  ('auto-incident-20261028-kyiv-city-darnytskyi-district-1y6fqaxj1x0xz', '2026-10-29');

-- 3. Tolls of the neighbouring day: 30 Sep 2026 (city and oblast), and the
--    firefighters killed in Yahotyn on 11 Nov 2026.
CREATE TABLE correction_0026_unknown (external_id TEXT PRIMARY KEY);
INSERT INTO correction_0026_unknown(external_id) VALUES
  ('auto-attack-20260929-kyiv-city'),
  ('auto-attack-20260929-kyiv-oblast'),
  ('auto-attack-20261112-kyiv-oblast');

INSERT INTO research_correction_archive(migration, record_type, external_id, record_json)
SELECT '0026', 'attack', a.external_id, json_object('attack_date', a.attack_date, 'killed', a.killed,
  'injured', a.injured, 'casualty_status', a.casualty_status)
FROM attacks a JOIN correction_0026_unknown c ON c.external_id = a.external_id;

INSERT INTO research_correction_archive(migration, record_type, external_id, record_json)
SELECT '0026', 'incident', i.external_id, json_object('incident_date', i.incident_date, 'scope', i.scope,
  'admin_area', i.admin_area, 'summary', i.current_summary, 'attack_external_id', i.attack_external_id,
  'updates', (SELECT json_group_array(json_object('killed', u.killed, 'injured', u.injured, 'is_current', u.is_current))
              FROM incident_updates u WHERE u.incident_id = i.id),
  'source_item_ids', (SELECT json_group_array(s.source_item_id) FROM incident_sources s WHERE s.incident_id = i.id))
FROM incidents i
WHERE i.external_id IN (SELECT external_id FROM correction_0026_remove UNION SELECT external_id FROM correction_0026_move);

DELETE FROM incidents WHERE external_id IN (SELECT external_id FROM correction_0026_remove);

UPDATE incidents
SET incident_date = (SELECT m.event_date FROM correction_0026_move m WHERE m.external_id = incidents.external_id),
    updated_at = CURRENT_TIMESTAMP
WHERE external_id IN (SELECT external_id FROM correction_0026_move);

UPDATE incidents
SET attack_external_id = (
  SELECT MIN(a.external_id) FROM attacks a
  WHERE a.attack_date = incidents.incident_date AND a.scope = incidents.scope
)
WHERE external_id IN (SELECT external_id FROM correction_0026_move);

UPDATE attacks
SET killed = 0, injured = 0, casualty_status = 'unknown', updated_at = CURRENT_TIMESTAMP
WHERE external_id IN (SELECT external_id FROM correction_0026_unknown);

DROP TABLE correction_0026_remove;
DROP TABLE correction_0026_move;
DROP TABLE correction_0026_unknown;
