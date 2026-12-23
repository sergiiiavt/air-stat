# Historical research pipeline

Production historical and daily incident research is Cloudflare-native. It does not depend on a ChatGPT scheduled task and it does not require a GitHub commit for every researched day.

```text
Cloudflare cron
  every minute -> check D1 throttle / active lease -> claim at most one historical event date
          -> scan official KODA + Kyiv City publication archives
          -> supplement with one GDELT query / Google News RSS fallback
          -> provider cooldown on throttling; transient failures requeue without burning retries
          -> fetch underlying publisher pages
          -> Workers AI structured extraction
          -> deterministic validation / normalization
          -> conservative D1 upsert + evidence links
          -> done / retry / needs_review

  recent -> minute cron, internally throttled to roughly hourly
          -> choose least recently attempted publication date in the rolling seven-day window
          -> discover that day's publications with independent Google News discovery
          -> determine original event date
          -> same persistence path

D1
  automated_research_days   campaign queue and durable state
  automated_research_runs   audit trail for every run
  sources / source_items    evidence
  attacks / incidents       normalized product data
```

## Campaign

The historical campaign starts on `2022-02-24` and advances every day through **today minus seven days (Europe/Kyiv)**. The most recent seven publication days are handled by the independent hourly recent-research runner. Migration `0020_full_war_history_queue.sql` idempotently seeds `2022-02-24`–`2026-03-18`, while migration 0014 retains the original 2026 queue; the Worker appends new eligible dates automatically without resetting existing D1 statuses.

Each row in `automated_research_days` is one date with one of these states:

- `pending` — not processed yet;
- `running` — leased by the current Worker invocation;
- `retry` — a previous attempt failed or its lease expired;
- `done` — a research pass completed with evidence or with available discovery candidates; `no-findings` does **not** prove there were no incidents;
- `needs_review` — automatic attempts were exhausted **or** no relevant historical source candidates were discovered; the date requires explicit review and is not counted as complete.

Before selection, the Worker reconciles the queue against `research_files`. Any event date already represented by a validated/imported curated GitHub research file is marked `done` with its imported timestamp and is not researched again. Backfill selection then orders the remaining dates by attempt count first, prioritises dates that have an `alert_events` row, then by date. A missing alert row is not evidence that the day was quiet.

## Historical search

For event date E the Worker searches publications from E through E+14. The first part finds reports about the event itself; the later part captures casualty, damage and location clarifications that belong to the original event date.

Historical discovery starts with the official Kyiv Oblast (KODA) publication archive, the dated Ukrainska Pravda daily archive for the event day and the following day (full article bodies), and official Kyiv City publications when the window reaches the current days (the Kyiv City page lists only the latest news). Findings about a different date are dropped from a historical job instead of failing it; they are researched on their own date. Migration 0023 requeued every date whose automated evidence rested only on Google News headlines, reset headline-only casualty counts to unknown and removed headline-only incidents so those dates are rebuilt from article bodies. One bounded GDELT query is supplementary rather than a gate; Google News RSS is used as an additional fallback when official/index coverage is incomplete or candidate volume is low. A date may complete with no findings when at least one discovery provider completed successfully; one provider outage degrades source breadth instead of failing the whole run. A hard discovery failure is reserved for the case where every provider is unavailable. An HTTP 429 places GDELT in a shared cooldown so later dates do not repeat the same failing request pattern. Temporary discovery/network failures requeue the date without consuming its per-date retry budget. Candidates are balanced across sources, publisher hydration is bounded and timed out, and publisher redirects are followed before evidence is stored. Google News RSS links are not fetched: they resolve to a Google-hosted page rather than the publisher article, so their RSS headline is kept as discovery-only evidence and the Google link remains the stored URL. Findings supported only by Google News headlines (discovery-only candidates) may confirm that an attack occurred but cannot create an incident or casualty counts, in line with the rule that headlines and snippets are not sufficient evidence. A model finding that carries no fact (an empty non-incident entry, or no valid supporting source) is dropped; a supported incident whose summaries were left empty is labelled from its own damage description and its incident summary labels the attack; any other malformed finding still aborts the scan, and the run error lists the rejection reasons.

Dates that have just left the recent window (up to nine days old) also read the official Kyiv City Telegram feeds. When a batch returns no findings although its articles name a district and a consequence, it is read again in pairs; if the result is still empty, the run is stored with the warning `No findings although N source(s) report local consequences`. Such a date is a gap to check, not a quiet day.

The extraction model receives only code-selected candidates. It cannot invent a source URL: output references candidates by integer index and runtime validation rejects indexes outside that set.

Each historical candidate is read up to 2,200 characters. Until 23 Dec 2026 the text of an Ukrainska Pravda page started at the browser title, so the site menu filled most of that limit and every historical search from 25 Nov returned nothing; earlier years were searched with the same defect. `shared/article-evidence.mjs` now starts at the article's own headline and stops before the background section ("Що передувало"), whose tolls belong to earlier dates. A finding whose articles the next day's attack already cites is skipped. Migration 0025 requeued the empty dates from 24 Sep to 16 Dec 2026.

## Recent/daily search

Recent incident research is driven by the minute cron and is internally throttled to roughly one successful pass per hour (10-minute cadence while unscanned publication days remain). Each pass scans one publication day, rotating through the rolling seven-day window. The recent path is intentionally simple and news-first: direct Ukrainska Pravda RSS/daily archives and Suspilne Kyiv are primary; Google News RSS is always used as independent date-specific discovery; KODA/Kyiv City are supplementary confirmation; official Kyiv City Telegram channels (KMVA `VA_Kyiv` and the mayor's `vitaliy_klitschko`) are read from their plain public feeds for **every** publication day in the window, because their post bodies name the affected districts; GDELT is not queried for recent collection. One healthy news source is sufficient to run, so failure of an unrelated provider cannot suppress otherwise usable evidence. The recent runner is single-flight across minute cron invocations and D1 enforces that invariant with a partial unique index. Evidence-matched automated incidents are updated in place only when the evidence signature is unambiguous; if one source supports multiple same-area/same-impact incidents, their stable incident identities stay separate. For Kyiv City, every explicitly mentioned district in a source is audited for a physical consequence before extraction finishes, preventing secondary districts from being silently omitted. Up to 36 candidates **per selected publication day** are balanced across direct media, Google News and officials, and extracted in bounded AI batches. The complete seven-day sweep takes multiple hourly passes, with each day visible separately in progress. A failed attempt can retry after 2 minutes instead of suppressing the rest of the day. The rolling window still captures later casualty/damage clarifications for earlier event dates.

Each extracted finding has an original event date:

- same-day report -> current event date;
- later clarification -> older event date;
- repeated coverage of the same physical incident -> evidence is attached without creating a duplicate; separate physical incidents in the same district/raion and day keep separate stable identities.

A successful recent pass records its attempt/success timestamps in D1 but does not mark the publication day permanently complete; later passes can still discover newly published material.

## AI boundary

Workers AI performs narrow structured extraction. It is not trusted to choose storage identity, coordinates or source URLs.

Deterministic code owns:

- candidate source URLs;
- stable generated IDs for genuinely new records;
- date and scope constraints;
- canonical area normalization;
- public map centroids/precision;
- deduplication and ambiguous-match rejection;
- D1 writes;
- leases, retries and completion state.

The model owns only evidence-grounded extracted facts such as threat type, summary, explicitly reported casualties/damage and the reported administrative area.

## Casualties and unknown values

Silence is not zero.

- Attack casualties may be `{ "killed": null, "injured": null, "status": "unknown" }`.
- Incident casualties use the same unknown/null representation when the source does not explicitly provide an area-specific total or explicitly report zero casualties.
- Numeric zero is stored only when supported by the source.
- Attack aggregate queries exclude rows with `casualty_status = 'unknown'`.

## Conservative update policy

Existing curated/verified records are protected from weaker automated output.

- New records may be created when there is no matching existing event/scope/area record.
- New evidence is attached to an existing unique match.
- Casualties may upgrade from unknown to a source-supported known value.
- Summary/verification/confidence replacement normally requires at least official evidence and must not lower the existing verification/confidence level. A one-time migration of an old automated area/day row may replace its collapsed summary with rediscovered physical-incident detail; after that migration, normal conservative-update rules resume.
- Multiple existing candidates for the same automatic match are treated as ambiguous and skipped rather than guessed.

## Location safety

The automated model never returns public coordinates.

Canonical Kyiv districts and Kyiv Oblast raions still use deterministic coarse mappings. For Kyiv City incidents only, automation may additionally carry an explicitly source-supported civilian neighborhood or street label. Building/unit numbers are removed, potentially sensitive infrastructure labels are rejected, and code may resolve the remaining label through a bounded geocoder. Any resolved coordinate is rounded to 0.01° and published only with a generalized 1.5–2 km display radius. Geocoder failure or uncertainty falls back to the coarse administrative mapping.

The automated path still does not publish exact recent impact addresses, military locations, air-defence positions, trajectories, or critical-infrastructure locations. Curated/manual research may use the stricter precision rules in `docs/MAP_LOCATION_POLICY.md` for historical-safe public locations.

## Reliability

Historical backfill piggybacks on the established minute Worker cron. D1 throttles starts to roughly one date every five minutes, with a lease and durable retry state. The multi-year queue can require many days even with healthy sources, and rate limits or manual-review gaps can extend the process. Recent collection continues independently throughout.

A claimed date receives a 20-minute lease. On a later invocation, an expired `running` row becomes `retry`. Non-transient processing failures increment `attempts`; after five such failures the date becomes `needs_review`, allowing the campaign to continue. Provider throttling and temporary network/discovery failures do not consume this retry budget and trigger a short shared backfill cooldown instead. Curated archive reconciliation also clears obsolete retry/review state for dates that have since been imported manually.

`automated_research_runs` records start/finish status and discovery/finding/write/ambiguity counts plus any error. This makes silent stalls visible without depending on the failing process to update a GitHub file.

## Progress API

`refreshNativeResearchStatus()` projects D1 state onto the established `researchBackfill` API shape. The Worker entry point additionally attaches a daily-analysis ledger derived from `automated_research_runs`.

- native state version: `4`;
- mode: `cloudflare-native-event-date`;
- `/api/status` and `/api/progress` use this state after migration 0014 exists;
- `/progress` presents recent daily health first, followed by an expandable historical drill-down that is open during an incomplete campaign;
- archive coverage is calculated from actual `attacks`/`incidents` event dates in D1 rather than only from imported GitHub JSON files;
- historical aggregate totals refer to the **entire** queue; the optional `days` field is limited to the latest 30 dates, with `dayDetailWindow: 30`, to keep `/api/progress` lightweight;
- `GET /api/history-progress?status=all&page=1` exposes 40 historical dates per page and the latest 12 backfill runs. Filter values: `all`, `pending`, `running`, `retry`, `needs_review`, `done`. The endpoint includes attempts, timestamps, findings, outcomes and errors. It is read-only, parameter-validated and separately polled every 15 seconds while the historical section is expanded;
- `needs_review` dates prevent `pipelineStatus: complete` even when there are no pending dates;
- `researchBackfill.dailyDays` lists every Europe/Kyiv calendar date from the first recorded daily run through today, newest first;
- each daily row is evaluated only against recent runs whose **selected publication date** equals the row date; a scan of another day cannot certify it;
- a row is `completed` once a scan of that date succeeds; otherwise it is `in_progress` while a scan of that date is active, `failed` when only failed attempts exist for that date, and `pending` when no attempt exists;
- a later successful scan of the same publication date clears that date's stale failure; a success from another date cannot do so;
- daily rows include attempts/successes/failures for **that publication date only** and the timestamps/discovery/finding/write counts from its latest successful scan when one exists.

The daily ledger answers whether that publication date has been successfully scanned individually. It is operational status, not proof that incident coverage for that day is complete.

## Legacy/manual inbox

`data/inbox/*.json`, `scripts/research-pipeline.mjs` and `.github/workflows/research-pipeline.yml` remain as an explicit manual correction path for the curated GitHub archive.

The legacy workflow runs only on:

- a push that creates/changes `data/inbox/**`;
- manual workflow dispatch.

It has no scheduled cron and is not the production backfill scheduler.

## Deployment/validation

Runtime changes follow the normal PR flow. CI must pass the repository validators, build and Cloudflare dry-run. On merge to `main`, the deploy job:

1. applies D1 migrations;
2. deploys Worker/static assets including the Workers AI binding and crons;
3. runs production smoke checks;
4. requires native research state version 4.

Production smoke verifies the deployed recent-research model, window and code revision plus recent collector activity. A newly deployed research revision may need a later cron invocation to complete its first successful scan; that asynchronous applied-revision state is surfaced as a warning and does not block an otherwise unrelated application deploy.

After every deploy, re-read the current project docs/instructions and verify production status before considering the change complete.
