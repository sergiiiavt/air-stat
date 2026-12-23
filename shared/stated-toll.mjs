// Checks that a casualty count is written in the source, not produced by the
// extraction model. The December 2026 review found days where the model copied
// the number of injured into the number of killed (10 Oct 2026: "four people
// were injured" became 4 killed and 4 injured).

const DEATHS = 'загин|загибл|вбит|вбил|убит|убил|помер|жертв|забра(?:в|ла|ло|ли) життя|тіл[ао]|killed|dead|death|died|bod(?:y|ies)';
const INJURIES = 'поран|постражд|потерпіл|травм|госпіталізов|звернул|injur|wounded|hurt|affected|hospitali[sz]ed';

/** Ukrainian and English number words by value; stems cover the case endings. */
const NUMBER_WORDS = [
  [1, 'один|одна|одне|одн(?:ого|ієї|ій|ому|им|ією|у)|one'],
  [2, 'дв(?:а|і|оє|ох|ом|ома)|two'],
  [3, 'тр(?:и|оє|ьох|ьом|ьома)|three'],
  [4, 'чотир(?:и|ьох|ьом|ма)|четвер(?:о|ох)|four'],
  [5, "п['’ʼ]?ят(?:ь|и|еро|ьох|ьом|ьма)|five"],
  [6, 'шіст(?:ь|ьох|ьом)|шести|шест(?:еро|ьох)|six'],
  [7, 'сім(?:ох|ом|ома)?|семи|семеро|сьом(?:а|и|ох)|seven'],
  [8, 'вісім(?:ох|ом)?|восьм(?:и|еро|ох)|eight'],
  [9, "дев['’ʼ]?ят(?:ь|и|еро|ьох|ьом)|nine"],
  [10, 'десят(?:ь|и|еро|ьох|ьом)|ten'],
  [11, String.raw`одинадцят\p{L}*|eleven`],
  [12, String.raw`дванадцят\p{L}*|twelve`],
  [13, String.raw`тринадцят\p{L}*|thirteen`],
  [14, String.raw`чотирнадцят\p{L}*|fourteen`],
  [15, String.raw`п['’ʼ]?ятнадцят\p{L}*|fifteen`],
  [16, String.raw`шістнадцят\p{L}*|sixteen`],
  [17, String.raw`сімнадцят\p{L}*|seventeen`],
  [18, String.raw`вісімнадцят\p{L}*|eighteen`],
  [19, String.raw`дев['’ʼ]?ятнадцят\p{L}*|nineteen`],
  [20, 'двадцят(?:ь|и|еро|ьох)|twenty'],
];

const TENS = [[20, 'двадцят'], [30, 'тридцят'], [40, 'сорок'], [50, "п['’ʼ]?ятдесят"], [60, 'шістдесят'],
  [70, 'сімдесят'], [80, 'вісімдесят'], [90, "дев['’ʼ]?яност"]];

/** "Загинули мама та вітчим": two people named without a numeral. */
const PERSON = String.raw`(?:жінк|чоловік|мам|мат|батьк|вітчим|син|доньк|дідус|бабус|хлоп|дівч|дитин)\p{L}{0,4}`;
const PAIR = new RegExp(String.raw`(?:загин|вбил|вбит|убит)\p{L}*[^.;,]{0,25}${PERSON} (?:та|і|й|з|із|зі) ${PERSON}|подружжя`, 'iu');

/** "A man was killed", "загинула жінка": one person without a numeral. */
const SINGLE_DEATH = [
  /загинув(?!ш)|загинула|є загибл(?:ий|а)/iu,
  /загибл(?:ий|а|ого|ої)(?!\p{L})/iu,
  /вбит(?:а|ий|о)(?!\p{L})|помер(?:ла)?(?!\p{L})/iu,
  /вбил[аио] (?:\p{L}+ )?(?:людину|жінку|чоловіка|дитину)/iu,
  /(?:a|one) (?:\w+ ){0,2}(?:was killed|died)/iu,
];
const NO_DEATHS = [
  /загибл\p{L}* (?:немає|нема)/iu,
  /загибл\p{L}* (?:і|та|й|чи) [\p{L} ]{1,40}(?:немає|нема)/iu,
  /без (?:загиблих|жертв)|no (?:deaths|fatalities)/iu,
];
const matchesAny = (patterns, text) => patterns.some((pattern) => pattern.test(text));

function numberWords(count) {
  const unit = (value) => NUMBER_WORDS.find(([number]) => number === value)?.[1] ?? '';
  if (count <= 20) return unit(count);
  const tens = TENS.find(([value]) => value === count - (count % 10))?.[1];
  if (!tens) return '';
  return count % 10 === 0 ? String.raw`${tens}\p{L}*` : String.raw`${tens}\p{L}* (?:${unit(count % 10)})`;
}

function numberPattern(count) {
  const digits = String.raw`(?<![\d.,:-])${count}(?![\d:]|[.,]\d|-\p{L}*(?:річн|рок|поверх))`;
  const words = numberWords(count);
  return words ? String.raw`(?:${digits}|(?<!\p{L})(?:${words})(?!\p{L}))` : digits;
}

/** Text between a number and its verb must not reach another category's words. */
function sentenceStates(sentence, count, own, other) {
  const gap = String.raw`(?:(?!${other})[^;]){0,45}?`;
  const number = numberPattern(count);
  return new RegExp(`${number}${gap}(?:${own})`, 'iu').test(sentence)
    || new RegExp(String.raw`(?:${own})\p{L}*${gap}${number}(?![^,;.]{0,25}(?:${other}))`, 'iu').test(sentence);
}

const sentences = (text) => String(text ?? '').split(/(?<=[.!?…])\s+|\n+/u);

export function statesDeaths(text, killed) {
  return sentences(text).some((sentence) => !matchesAny(NO_DEATHS, sentence)
    && (sentenceStates(sentence, killed, DEATHS, INJURIES) || (killed === 1 && matchesAny(SINGLE_DEATH, sentence))
      || (killed === 2 && /загин|вбил|вбит|убит/iu.test(sentence) && PAIR.test(sentence))));
}

export function statesInjuries(text, injured) {
  return sentences(text).some((sentence) => sentenceStates(sentence, injured, INJURIES, DEATHS)
    || (injured === 1 && /(?:постраждав|постраждала|поранен(?:о|ий|а) |травмован(?:о|ий|а) |(?:was|one) injured)/iu.test(sentence)));
}

const UNCOUNTED_INJURIES = 5;

/**
 * A toll with unsupported deaths keeps only its supported injuries. Returns
 * null when neither number is stated: unknown is not zero.
 */
export function supportedToll(toll, texts) {
  const killed = Number(toll.killed ?? 0);
  const injured = Number(toll.injured ?? 0);
  const deaths = killed === 0 || texts.some((text) => statesDeaths(text, killed));
  // Reports often describe a few injured people without counting them ("a boy
  // and his mother"), so only larger numbers must be stated.
  const injuries = injured <= UNCOUNTED_INJURIES || texts.some((text) => statesInjuries(text, injured));
  if (deaths && injuries) return { killed, injured };
  if (deaths && killed > 0) return { killed, injured: 0 };
  if (injuries && injured > 0) return { killed: 0, injured };
  return null;
}

/** Sources whose own article text was read; headlines are not evidence of a toll. */
function evidenceTexts(finding, candidates) {
  return finding.sourceIndexes.map((index) => candidates[index])
    .filter((candidate) => candidate && candidate.discoveryOnly !== true)
    .map((candidate) => `${candidate.title}\n${candidate.text}`);
}

/** Drops casualty numbers of a finding that none of its sources states. */
export function applyStatedTollPolicy(finding, candidates) {
  const texts = evidenceTexts(finding, candidates);
  const checked = (killed, injured, status) => {
    if (status === 'unknown' || !(killed + injured)) return { killed, injured, status };
    const toll = supportedToll({ killed, injured }, texts);
    return toll ? { ...toll, status } : { killed: null, injured: null, status: 'unknown' };
  };
  const attack = checked(finding.attackKilled, finding.attackInjured, finding.attackCasualtyStatus);
  const incident = checked(finding.incidentKilled, finding.incidentInjured, finding.incidentCasualtyStatus);
  return {
    ...finding,
    attackKilled: attack.killed, attackInjured: attack.injured, attackCasualtyStatus: attack.status,
    incidentKilled: incident.killed, incidentInjured: incident.injured, incidentCasualtyStatus: incident.status,
  };
}
