// The date an article states for a strike, read from its own text.
//
// A historical search also reads the next day's articles, because results of an
// evening strike are published in the morning. The model then books strikes
// "on the night of 30 September" under 29 September (found on 23 Dec 2026).
import { shiftDate } from './incident-consolidation.mjs';

const MONTHS = ['січня', 'лютого', 'березня', 'квітня', 'травня', 'червня',
  'липня', 'серпня', 'вересня', 'жовтня', 'листопада', 'грудня'];
const MONTH = `(${MONTHS.join('|')})(?!\\p{L})`;
/** Any calendar date. A date followed by a clock time is the byline. "2 та 3 грудня" names two. */
const STATED = new RegExp(String.raw`(?<![\d.])(?:(\d{1,2}) ?(?:та|і|й|-|–) ?)?(\d{1,2}) ${MONTH}(?!,? \d{1,2}:\d{2})`, 'giu');
/** "У ніч на середу, 30 вересня", "Впродовж доби 11 листопада", "Внаслідок атаки на Київ 23 грудня". */
const STRIKE_TIME = 'ніч (?:на|проти)|вночі|уночі|вранці|зранку|увечері|ввечері|вдень|удень|впродовж|протягом|атак[аиуі]|удар(?:у|ом|и|ів)?|обстріл(?:у|ом|и|ів)?';
const STRIKE_DATE = new RegExp(String.raw`(?<!\p{L})(?:${STRIKE_TIME})(?: \p{L}+,?){0,3} \d{1,2} ${MONTH}`, 'iu');

/** The year that puts a day and month closest to the reference date. */
function nearestDate(day, month, reference) {
  const year = Number(reference.slice(0, 4));
  const candidates = [year - 1, year, year + 1]
    .map((value) => `${value}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`);
  const distance = (value) => Math.abs(Date.parse(`${value}T12:00:00Z`) - Date.parse(`${reference}T12:00:00Z`));
  return candidates.reduce((best, value) => (distance(value) < distance(best) ? value : best), candidates[1]);
}

export function statedDates(text, reference) {
  const dates = [...String(text ?? '').matchAll(STATED)].flatMap(([, first, last, month]) => [first, last]
    .filter(Boolean).map((day) => nearestDate(Number(day), MONTHS.indexOf(month.toLowerCase()) + 1, reference)));
  return [...new Set(dates)];
}

/**
 * The finding's date, corrected when its articles name exactly one date, a
 * neighbouring one, and state it as the time of a strike. Articles that name
 * several dates, or none, prove nothing.
 */
export function statedEventDate(eventDate, texts) {
  const dates = new Set(texts.flatMap((text) => statedDates(text, eventDate)));
  if (dates.size !== 1 || !texts.some((text) => STRIKE_DATE.test(text))) return eventDate;
  const [stated] = dates;
  return [shiftDate(eventDate, -1), shiftDate(eventDate, 1)].includes(stated) ? stated : eventDate;
}
