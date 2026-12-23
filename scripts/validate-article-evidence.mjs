import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pravdaArticleEvidence } from '../shared/article-evidence.mjs';

const title = 'Реактивні дрони атакували Київ: у Деснянському районі пошкоджена поліклініка';
const htmlText = [
  'Новини Головне УП. Ранок',
  title,
  'Вдень 12 серпня у Деснянському районі пошкоджено поліклініку.',
  'У Дарницькому районі пошкоджена нежитлова будівля.',
  'Шановні читачі, просимо дотримуватись Правил коментування',
  'Головне сьогодні У Солом’янському районі дрон влучив у магазин: постраждалі.',
].join(' ');
const evidence = pravdaArticleEvidence(htmlText, title);
assert.match(evidence, /Деснянському районі/);
assert.match(evidence, /Дарницькому районі/);
assert.doesNotMatch(evidence, /Солом’янському районі/, 'Related stories must not become incident evidence');
assert.equal(pravdaArticleEvidence('Site navigation unrelated news',title), title,
  'Unavailable article body must not create unsupported incidents');
assert.equal(pravdaArticleEvidence(htmlText,''), '');
assert.match(pravdaArticleEvidence(htmlText, 'оновлено ' + title), /Деснянському районі/,
  'Archived updated-tag headlines must still match the real article title');
assert.equal(pravdaArticleEvidence(title + ' У Києві пошкоджено будинок. Головне сьогодні Раніше інша атака',title),
  title + ' У Києві пошкоджено будинок.');

// The real page order: browser title, menu (printed twice), headline, article,
// background about an earlier strike, comments and related stories.
const menu = 'Українська правда Укр Рос Eng Розділи Новини Колонки Всі новини Подкасти Спецпроєкти Блоги Архів '.repeat(2);
const body = 'У Дарницькому районі дрон влучив у будинок, загинула одна людина. '.repeat(3).trim();
const page = (browserTitle) => `${browserTitle} | Українська правда ${menu}${title} Іван Д'яконов — 12 серпня, 10:00 ${body} `
  + 'Що передувало: 11 серпня в Києві загинули 9 людей. Шановні читачі, просимо дотримуватись Правил Останні новини інше '
  + 'Подкасти Спецпроєкти Блоги Архів';
for (const [name, browserTitle, headline] of [
  ['the same headline', title, title],
  ['a reworded headline', 'Атака на Київ 12 серпня', 'Атака на Київ 12 серпня'],
]) {
  const article = pravdaArticleEvidence(page(browserTitle), headline);
  assert.match(article, /загинула одна людина/, `The article body must survive with ${name}`);
  assert.doesNotMatch(article, /Спецпроєкти|Всі новини/, `The site menu must be removed with ${name}`);
  assert.doesNotMatch(article, /9 людей|Останні новини/, 'Background and related stories belong to other events');
  assert.ok(article.indexOf('загинула') < 300, 'The body must start within the text limit of a historical search');
}

const worker = readFileSync(new URL('../worker/automated-research.ts', import.meta.url), 'utf8');
const audit = readFileSync(new URL('./audit-production-completeness.mjs', import.meta.url), 'utf8');
const refine = readFileSync(new URL('./refine-completeness-report.mjs', import.meta.url), 'utf8');
assert.match(worker, /pravdaArticleEvidence\(/, 'Recent collection must isolate article text');
assert.match(audit, /pravdaArticleEvidence\(/, 'Independent audit must exclude recommendations');
assert.match(refine, /pravdaArticleEvidence\(/, 'Audit refinement must exclude recommendations');
console.log('Article evidence boundary regression checks passed.');
