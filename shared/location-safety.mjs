// Names of sites the map policy never publishes (docs/MAP_LOCATION_POLICY.md).
//
// JavaScript's \b and \w are ASCII-only, so Cyrillic words need explicit letter
// boundaries: the former `\bппо\b` and `критичн\w*` alternatives never matched.
const word = (body) => String.raw`(?<!\p{L})(?:${body})(?!\p{L})`;

const SITES = [
  String.raw`\bbridges?\b`, word('міст|мост[уаи]?|мостом'),
  'substation', 'підстанц', 'електростан', word('тец|тес|гес'),
  'power (?:plant|station)', String.raw`\b(?:chp|tpp|hpp)\b`,
  'water (?:facility|intake|pumping|treatment)', String.raw`водозаб|насосн\p{L}* станц|водоканал`,
  'airport|airfield|аеропорт|аеродром',
  'military|військов', 'critical infrastructure', String.raw`критичн\p{L}*\s+інфраструкт`,
];
const OTHER_LOCATIONS = ['railway|railroad|залізнич|вокзал', 'air.?defen', word('ппо')];
const SITE = new RegExp(SITES.join('|'), 'iu');
const LOCATION = new RegExp([...SITES, ...OTHER_LOCATIONS].join('|'), 'iu');

/** True when a location hint must not be geocoded or shown. */
export function namesSensitiveLocation(text) {
  return LOCATION.test(String(text ?? ''));
}

/** Public wording for an automated summary that names a protected site. */
export function publicIncidentSummary(summary) {
  const value = String(summary ?? '');
  if (!SITE.test(value)) return summary;
  return /\p{Script=Cyrillic}/u.test(value) ? 'Пошкоджено об’єкт інфраструктури' : 'Infrastructure damage reported';
}
