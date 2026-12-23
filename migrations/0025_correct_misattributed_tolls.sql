-- Corrections found in the 23 Dec 2026 review. Every row is addressed by its
-- exact external id; the evidence for each is in docs/DATA_CORRECTIONS.md.

-- 1. Not attacks: the Brovary helicopter crash of 18 Jan 2023 (stored under
--    three dates) and the Kyiv shooting of 18 Apr 2026.
-- 2. The same strike stored again under the date of a later article: 17 Jun
--    2025 as 20 Jun, 26 Oct 2025 as 24 and 27 Oct, 6 Jul 2026 as 4 and 5 Jul.
DELETE FROM incidents
WHERE external_id IN (
  'auto-incident-20230117-kyiv-oblast-kyiv-oblast-2a3zupgwc6vgn',
  'auto-incident-20230118-kyiv-oblast-kyiv-oblast-0l6boydi98xq8',
  'auto-incident-20230119-kyiv-city-kyiv-1mybes49k8oqa',
  'auto-incident-20260418-kyiv-city-kyiv',
  'auto-incident-20250620-kyiv-city-kyiv-1sx1l7tqymgzd',
  'auto-incident-20251024-kyiv-city-kyiv-30a5u7t7y5a21',
  'auto-incident-20251027-kyiv-city-kyiv-1st3sn4vtr49q',
  'auto-incident-20260704-kyiv-oblast-kyiv-oblast-0ovmzsb72em09',
  'auto-incident-20260705-kyiv-oblast-kyiv-oblast'
);

DELETE FROM attacks
WHERE external_id IN (
  'auto-attack-20230117-kyiv-oblast',
  'auto-attack-20230118-kyiv-oblast',
  'auto-attack-20230119-kyiv-city',
  'auto-attack-20260418-kyiv-city',
  'auto-attack-20250620-kyiv-city',
  'auto-attack-20251024-kyiv-city',
  'auto-attack-20251027-kyiv-city',
  'auto-attack-20260704-kyiv-oblast',
  'auto-attack-20260705-kyiv-oblast'
);

-- 3. The 17 Jun 2025 attack was stored under 18 Jun, the end of rescue work.
UPDATE attacks
SET attack_date = '2025-06-17', updated_at = CURRENT_TIMESTAMP
WHERE external_id = 'auto-attack-20250618-kyiv-city';

UPDATE incidents
SET incident_date = '2025-06-17', updated_at = CURRENT_TIMESTAMP
WHERE external_id = 'auto-incident-20250618-kyiv-city-solomianskyi-district-0uq0m5bn3ffij';

-- 4. Tolls of another place or day: 18 killed / 130 injured on 23 Jan 2024 is
--    the nationwide count; the 20 Oct and 23 Nov 2026 rows repeat the previous
--    day's strike. Unknown is not zero.
UPDATE attacks
SET killed = 0, injured = 0, casualty_status = 'unknown', updated_at = CURRENT_TIMESTAMP
WHERE external_id IN (
  'auto-attack-20240124-kyiv-city',
  'auto-attack-20261020-kyiv-oblast',
  'auto-attack-20261123-kyiv-oblast'
);

-- 5. Tolls frozen at the first report.
UPDATE attacks
SET killed = 3, casualty_status = 'confirmed', updated_at = CURRENT_TIMESTAMP
WHERE external_id = 'auto-attack-20261019-kyiv-oblast' AND killed < 3;

UPDATE attacks
SET killed = 15, injured = 40, casualty_status = 'confirmed', updated_at = CURRENT_TIMESTAMP
WHERE external_id = 'auto-attack-20261122-kyiv-oblast' AND killed < 15;

UPDATE attacks
SET killed = 10, injured = 59, casualty_status = 'confirmed', updated_at = CURRENT_TIMESTAMP
WHERE external_id = 'auto-attack-20261202-kyiv-city' AND killed < 10;

-- 6. Historical research returned no findings for every date from 25 Nov, even
--    for 2 Dec 2026. Run these dates again with the corrected discovery.
UPDATE automated_research_days
SET status = 'pending', attempts = 0, last_started_at = NULL, lease_expires_at = NULL,
    completed_at = NULL, last_error = NULL, outcome = NULL, findings_count = 0,
    updated_at = CURRENT_TIMESTAMP
WHERE status <> 'running'
  AND event_date BETWEEN '2026-11-25' AND '2026-12-16'
  AND COALESCE(outcome, 'no-findings') = 'no-findings';
