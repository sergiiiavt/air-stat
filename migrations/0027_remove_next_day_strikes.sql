-- The historical search repeated on 23 Dec 2026 read next-day articles and
-- stored their strikes under the searched date as well. The collector now
-- skips findings whose articles the next day's attack already cites.
-- Evidence: docs/DATA_CORRECTIONS.md.

CREATE TABLE correction_0027_remove (external_id TEXT PRIMARY KEY);
INSERT INTO correction_0027_remove(external_id) VALUES
  ('auto-incident-20261126-kyiv-city-desnianskyi-district-0oou8fzbcu54c'),
  ('auto-attack-20261130-kyiv-oblast'),
  ('auto-incident-20261130-kyiv-oblast-vyshhorodskyi-raion-0neq3wyummz9l'),
  ('auto-incident-20261130-kyiv-oblast-fastivskyi-raion-3jcsnme53a0hw'),
  ('auto-incident-20261130-kyiv-oblast-vyshhorodskyi-raion-19onkw6leq096'),
  ('auto-incident-20261202-kyiv-oblast-fastivskyi-raion-23k45jmi8lu5j'),
  ('auto-incident-20261202-kyiv-oblast-vyshhorodskyi-raion-10cxbxie4bwyy'),
  ('auto-incident-20261202-kyiv-oblast-brovarskyi-raion-3bc7w1dkqswwf'),
  ('auto-incident-20261209-kyiv-city-desnianskyi-district-0q6hwo88eitqw'),
  ('auto-incident-20261210-kyiv-oblast-buchanskyi-raion-1joy4k8s3rrc1');

-- One strike began late on 25 November and ended after midnight: seven injured
-- in all, counted as four on the 25th and seven on the 26th.
CREATE TABLE correction_0027_toll (external_id TEXT PRIMARY KEY, killed INTEGER, injured INTEGER, casualty_status TEXT NOT NULL);
INSERT INTO correction_0027_toll(external_id, killed, injured, casualty_status) VALUES
  ('auto-attack-20261125-kyiv-city', 0, 7, 'confirmed'),
  ('auto-attack-20261126-kyiv-city', 0, 0, 'unknown'),
  ('auto-attack-20261202-kyiv-oblast', 1, 3, 'confirmed');

-- Articles that describe the following day's strike.
CREATE TABLE correction_0027_unlink (external_id TEXT NOT NULL, url TEXT NOT NULL);
INSERT INTO correction_0027_unlink(external_id, url) VALUES
  ('auto-attack-20261129-kyiv-oblast', 'https://koda.gov.ua/vnochi-pid-udarom-voroga-perebuvaly-vyshgorodskyj-ta-fastivskyj-rajony-naslidky/'),
  ('auto-attack-20261202-kyiv-oblast', 'https://www.pravda.com.ua/news/2026/12/03/8065829/'),
  ('auto-attack-20261202-kyiv-oblast', 'https://koda.gov.ua/dvi-lyudyny-distaly-poranen-vnaslidok-ataky-vorozhyh-droniv-u-fastivskomu-rajoni/'),
  ('auto-attack-20261209-kyiv-city', 'https://www.pravda.com.ua/news/2026/12/10/8067171/'),
  ('auto-attack-20261210-kyiv-oblast', 'https://www.pravda.com.ua/news/2026/12/11/8067205/'),
  ('auto-attack-20261210-kyiv-oblast', 'https://koda.gov.ua/na-kyyivshhyni-vnaslidok-vorozhoyi-ataky-zagynuly-dvoye-lyudej-shhe-shestero-postrazhdaly/');

INSERT INTO research_correction_archive(migration, record_type, external_id, record_json)
SELECT '0027', 'attack', a.external_id, json_object('attack_date', a.attack_date, 'scope', a.scope,
  'threat_types', json(a.threat_types_json), 'summary', a.summary, 'verification', a.verification,
  'confidence', a.confidence, 'killed', a.killed, 'injured', a.injured, 'casualty_status', a.casualty_status,
  'source_item_ids', (SELECT json_group_array(s.source_item_id) FROM attack_sources s WHERE s.attack_id = a.id))
FROM attacks a
WHERE a.external_id IN (SELECT external_id FROM correction_0027_remove
  UNION SELECT external_id FROM correction_0027_toll UNION SELECT external_id FROM correction_0027_unlink);

INSERT INTO research_correction_archive(migration, record_type, external_id, record_json)
SELECT '0027', 'incident', i.external_id, json_object('incident_date', i.incident_date, 'scope', i.scope,
  'admin_area', i.admin_area, 'summary', i.current_summary, 'impact_kind', i.impact_kind,
  'verification', i.verification, 'attack_external_id', i.attack_external_id,
  'updates', (SELECT json_group_array(json_object('killed', u.killed, 'injured', u.injured, 'is_current', u.is_current))
              FROM incident_updates u WHERE u.incident_id = i.id),
  'source_item_ids', (SELECT json_group_array(s.source_item_id) FROM incident_sources s WHERE s.incident_id = i.id))
FROM incidents i
WHERE i.external_id IN (SELECT external_id FROM correction_0027_remove)
   OR i.external_id = 'auto-incident-20261126-kyiv-city-kyiv-126h5763fqbn8';

DELETE FROM attack_sources
WHERE EXISTS (
  SELECT 1 FROM correction_0027_unlink c
  JOIN attacks a ON a.external_id = c.external_id
  JOIN source_items si ON si.url = c.url
  WHERE a.id = attack_sources.attack_id AND si.id = attack_sources.source_item_id
);

DELETE FROM incidents WHERE external_id IN (SELECT external_id FROM correction_0027_remove);
DELETE FROM attacks WHERE external_id IN (SELECT external_id FROM correction_0027_remove);

UPDATE incident_updates
SET killed = NULL, injured = NULL
WHERE incident_id IN (SELECT id FROM incidents WHERE external_id = 'auto-incident-20261126-kyiv-city-kyiv-126h5763fqbn8');

UPDATE attacks
SET killed = (SELECT t.killed FROM correction_0027_toll t WHERE t.external_id = attacks.external_id),
    injured = (SELECT t.injured FROM correction_0027_toll t WHERE t.external_id = attacks.external_id),
    casualty_status = (SELECT t.casualty_status FROM correction_0027_toll t WHERE t.external_id = attacks.external_id),
    updated_at = CURRENT_TIMESTAMP
WHERE external_id IN (SELECT external_id FROM correction_0027_toll);

DROP TABLE correction_0027_remove;
DROP TABLE correction_0027_toll;
DROP TABLE correction_0027_unlink;
