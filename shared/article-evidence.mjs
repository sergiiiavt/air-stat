/**
 * Ukrainska Pravda pages repeat the headline in the browser title, before the
 * whole site menu, and append same-topic recommendations after the article.
 * Plain HTML-to-text extraction therefore yields a menu, the article, a
 * background section about earlier attacks and links to unrelated stories.
 *
 * Only the article itself is evidence. Until December 2026 the text started at
 * the first headline, so about 1,500 characters of menu used up most of the
 * 2,200 characters read for a historical date, and every historical search
 * returned nothing. If a headline is absent from the retrieved page, unrelated
 * page chrome is not fed to incident detection.
 */
const FOOTER = /Шановні читачі, просимо дотримуватись|Головне сьогодні|Щоденна новинна розсилка|Підпишіться на розсилку|Останні новини|Всі новини/iu;
/** Sections that retell earlier events; their tolls belong to other dates. */
const BACKGROUND = /(?:Що передувало|Передісторія|Що було раніше|Нагадаємо|Нагадуємо)\s*:/iu;
const MENU_END = 'Спецпроєкти Блоги Архів';
/** The menu, printed twice, comes before the article; a match after these is the page footer. */
const AFTER_ARTICLE = /Шановні читачі|Щоденна новинна розсилка|Підпишіться на розсилку|Останні новини Реклама/iu;
const MIN_BODY_CHARS = 40;
const MIN_CHARS_BEFORE_BACKGROUND = 120;

function occurrences(text, value) {
  const found = [];
  for (let index = text.indexOf(value); index >= 0; index = text.indexOf(value, index + value.length)) found.push(index);
  return found;
}

function upTo(text, pattern, minimum = 0) {
  const end = text.search(pattern);
  return (end < minimum ? text : text.slice(0, end)).trim();
}

/** "Headline | menu | article" when the article's own headline was reworded. */
function withoutMenu(text, title) {
  const limit = text.search(AFTER_ARTICLE);
  const end = text.lastIndexOf(MENU_END, limit < 0 ? Infinity : limit);
  return end < 0 ? text : `${title} ${text.slice(end + MENU_END.length).trim()}`;
}

export function pravdaArticleEvidence(pageText, headline) {
  const text = String(pageText ?? '').replace(/\s+/g, ' ').trim();
  const title = String(headline ?? '').replace(/\s+/g, ' ').trim();
  if (!title) return '';
  const plainTitle = title.replace(/^(оновлено|updated)\s+/iu, '');
  const starts = [...new Set([title, plainTitle].flatMap((value) => occurrences(text, value)))].sort((a, b) => b - a);
  if (!starts.length) return title;

  // The last headline that is followed by a body is the article's own.
  const articles = starts.map((start) => upTo(withoutMenu(text.slice(start), title), FOOTER));
  const article = articles.find((value) => value.length >= title.length + MIN_BODY_CHARS)
    ?? articles.reduce((longest, value) => (value.length > longest.length ? value : longest), title);
  return upTo(article, BACKGROUND, title.length + MIN_CHARS_BEFORE_BACKGROUND);
}
