import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { D1_BIND_BATCH_SIZE, chunkValues } from '../worker/query-utils.mjs';

const incidentIds = Array.from({ length: 546 }, (_, index) => index + 1);
const chunks = chunkValues(incidentIds);

assert.ok(chunks.length > 1, 'Long ranges must be split across multiple D1 queries');
assert.ok(
  chunks.every((chunk) => chunk.length <= D1_BIND_BATCH_SIZE),
  'No source query may exceed the configured D1 bind batch size',
);
assert.deepEqual(
  chunks.flat(),
  incidentIds,
  'Batching must preserve every incident id in its original order',
);

assert.deepEqual(chunkValues([]), [], 'Empty input should not produce queries');
assert.throws(() => chunkValues([1], 0), /positive integer/);

console.log(
  `Query batching validation passed: ${incidentIds.length} ids -> ${chunks.length} queries, max ${D1_BIND_BATCH_SIZE} binds each`,
);

// The daily_stats view aggregates all alerts before any date filter. Reading it
// per request (213,000 rows for one day) overloaded D1 with four readers.
const worker = readFileSync(new URL('../worker/index.ts', import.meta.url), 'utf8');
const rangeHandler = worker.slice(worker.indexOf('const RANGE_ALERT_COUNTS_SQL'), worker.indexOf('async function apiBallistic('));
assert.ok(!/FROM daily_stats/.test(rangeHandler), '/api/range must not read the whole-history view');
const alertQueries = rangeHandler.split('FROM alert_events').slice(1);
assert.equal(alertQueries.length, 3);
for (const query of alertQueries) {
  assert.match(query.slice(0, 260), /local_date >= \?\d? AND local_date <= \?/, 'every alert query of /api/range is bounded by date');
}
console.log('Range queries are bounded by date.');
