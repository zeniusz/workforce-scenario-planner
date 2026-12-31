// Reads a scenario typed in plain words, such as "hydrogen grows 20% in Germany
// with €1 million". Numbers, times and countries follow fixed rules. Only an
// unfamiliar name for a business area goes to the language model.

const AREA_WORDS = {
  automation: /\b(automation|automate[ds]?|robots?|robotics|motion control|machine vision)\b/i,
  semiconductor: /\b(semi-?conductors?|semicon|chips?|chipmak\w+|wafers?|fabs?)\b/i,
  hydrogen: /\b(hydrogen|h2|electroly[sz]\w+|fuel cells?)\b/i,
  digital: /\b(digital|software|iot|cloud|data services|remote monitoring|connected (?:products|services|devices))\b/i,
};
// What the language model compares an unfamiliar name with
export const AREA_ABOUT = {
  automation: "Industrial automation: robots, drives and automated production lines in factories",
  semiconductor: "Equipment for making microchips and electronics: vacuum, gas flow and cleanrooms",
  hydrogen: "Hydrogen compressors, filling stations and clean energy",
  digital: "Digital services: software, apps, data and connected machines",
};
const AREA_LEAST = 0.3;

// Other names and nationalities, next to the official names
const COUNTRY_WORDS = {
  AT: "austrian?s?", DE: "germans?", CN: "chinese", IN: "indians?", IT: "italians?", FR: "french", ES: "spanish", CZ: "czech republic|czechs?", PL: "polish",
  HU: "hungarians?", RO: "romanians?", GB: "britain|great britain|england|british", NL: "holland|dutch", BE: "belgians?", CH: "swiss", SE: "swedish", NO: "norwegians?",
  FI: "finnish", DK: "danish", PT: "portuguese", SK: "slovaks?", SI: "slovenians?", HR: "croatians?", TR: "turkey|turkiye|turkish", AE: "emirates|dubai", SA: "saudis?",
  EG: "egyptians?", ZA: "south africans?", NG: "nigerians?", BR: "brazilians?", MX: "mexicans?", AR: "argentin\\w+", CO: "colombians?", CA: "canadians?", JP: "japanese",
  KR: "korea|koreans?", SG: "singaporeans?", TH: "thai", AU: "australians?", US: "united states|(?<!south |latin )america|(?<!south |latin )americans?",
};
const SHORT_CODES = { US: /\b(US|USA|U\.S\.(A\.)?)(?![\w])/, GB: /\bUK\b/, AE: /\bUAE\b/ }; // in capitals only: "us" is also a word
const REGION_WORDS = { Europe: /\beurope(an)?\b|\bEU\b/i, Americas: /\bamericas\b/i, "Asia-Pacific": /\basian?\b|\basia-pacific\b|\bAPAC\b/i, "Middle East and Africa": /\bmiddle east\b|(?<!south )\bafrican?\b/i };

const SMALL = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, nine: 9, ten: 10, twelve: 12, eighteen: 18, twenty: 20, thirty: 30, "half a": 0.5 };
const NUMBER = String.raw`(?:\d[\d.,]*|half an?|an?|one|two|three|four|five|six|nine|ten|twelve|eighteen|twenty|thirty)`;
const UNIT = String.raw`(?:millions?|mio\.?|mn|m|thousand|k|tsd\.?)(?![a-z])`;
const FILLER = new Set(`a an and the to of for on in at by with within our we us i it is are be will would should want wants need needs have has had let lets please if what when then than that this from into over up
  grow grows growing growth grew increase increases increasing raise expand expands expanding expansion bigger more extra additional additionally also add plus only just about around roughly approximately
  next coming year years month months quarter business businesses area unit division team teams people staff country countries site sites all everywhere worldwide global globally except without excluding not but no
  budget money cost costs spend spending euro euros eur million thousand percent per each every end mid middle start early late until before of plan planning scenario set make change same keep there them they
  give giving cut reduce lower hello hi want remove drop faster quickly fast after during as well company double triple half some can could do does goes go going get gets one two three four five six nine ten twelve eighteen twenty thirty`.split(/\s+/));

function toNumber(text) {
  const t = text.toLowerCase().trim();
  if (t in SMALL) return SMALL[t];
  if (t.startsWith("half")) return 0.5;
  const s = t.replace(/[.,]+$/, "");
  // 1.000.000 and 500,000 group thousands; 1,5 and 1.5 are decimals
  if (/^\d{1,3}([.,]\d{3})+$/.test(s)) return +s.replace(/[.,]/g, "");
  return +s.replace(/,(?=\d{1,2}$)/, ".").replace(/,/g, "");
}

// `now` is the date the horizon counts from
export function readScenario(text, { countries, state, now = new Date() }) {
  const found = {}, notes = [];
  let rest = ` ${text.replace(/\s+/g, " ")} `;
  const take = (pattern) => {
    const m = pattern.exec(rest);
    if (m) rest = `${rest.slice(0, m.index)} | ${rest.slice(m.index + m[0].length)}`;
    return m;
  };
  const re = (source) => new RegExp(source, "i");

  // Budget
  const grown = take(re(String.raw`\bbudget\b[^|%\d]{0,25}\bby (${NUMBER}) ?(?:%|per ?cent)`));
  if (take(/\b(halve|cut) the budget( in half| by half)?\b(?! (by|to))/i)) found.budget = state.budget / 2;
  else if (take(/\bhalf (of )?(the|our|that|this) (budget|money)\b/i)) found.budget = state.budget / 2;
  else if (take(/\b(double|twice) (the|our) (budget|money)\b/i)) found.budget = state.budget * 2;
  else if (grown) {
    const down = /cut|lower|reduc|shrink|less|decreas/i.test(text.slice(0, text.indexOf("%")));
    found.budget = state.budget * (1 + ((down ? -1 : 1) * toNumber(grown[1])) / 100);
  } else {
    const amount = String.raw`(${NUMBER})(?: ?(${UNIT}))?`;
    const before = take(re(String.raw`(?:€|\beuros?|\beur) ?${amount}(?: (more|extra|additional|less))?`));
    const after = before ?? take(re(String.raw`\b${amount} ?(more|extra|additional|less)? ?(?:€|euros?\b|eur\b)`));
    const plain = after ? null : take(re(String.raw`\b(${NUMBER}) ?(millions?|mio\.?|mn|m|k|thousand)(?![a-z])(?: (more|extra|additional|less))?`))
      ?? take(re(String.raw`\bbudget(?: of| is| to|:)? ?(\d[\d.,]*)()`));
    const m = after ?? plain;
    if (m) {
      const unit = (m[2] ?? "").toLowerCase();
      const value = toNumber(m[1]) * (/^m/.test(unit) ? 1e6 : unit ? 1e3 : 1);
      const near = text.toLowerCase();
      const less = m[3] === "less" || /\b(cut|reduce|lower)\b[^.]*\bbudget\b[^.]*\bby\b/.test(near);
      const more = /more|extra|additional/i.test(m[3] ?? "") || /\b(raise|increase|add)\b[^.]*\bbudget\b[^.]*\bby\b/.test(near) || /\b(extra|additional|another)\b\s*(€|\d)/.test(near);
      found.budget = less ? state.budget - value : more ? state.budget + value : value;
      if (/\$|\bdollars?\b|£|\bpounds?\b/.test(text)) notes.push("Amounts are read as euros.");
    } else if (/\$|£/.test(text)) notes.push("Give the budget in euros.");
  }

  // Growth
  const percent = take(re(String.raw`(-|−)?\b(${NUMBER}) ?(?:%|per ?cent\b)(?! of (?:the|all|our) (?:roles|jobs|positions|people|gap))(?: growth| more| bigger)?( (?:a|per|each|every) year| annually| yearly| p\.a\.)?`));
  let yearly = false;
  if (percent) {
    const near = text.toLowerCase();
    if (percent[1] || /\b(shrink\w*|declin\w*|decreas\w*|fall\w*|drops? by|cuts? by)\b/.test(near) && !/\b(grow\w*|increas\w*)\b/.test(near)) notes.push("Only growth can be planned, not a decline.");
    else { found.growth = toNumber(percent[2]) / 100; yearly = !!percent[3]; }
  } else if (take(/\bdoubl(e|es|ing)\b/i)) found.growth = 1;
  else if (take(/\bby (a|one) quarter\b/i)) found.growth = 0.25;
  else if (take(/\bby (a|one) third\b/i)) found.growth = 1 / 3;
  else if (take(/\bby (a )?half\b/i)) found.growth = 0.5;

  // Time
  const span = take(re(String.raw`\b(${NUMBER})( and a half)?[ -](more |extra |additional )?(years?|months?|quarters?)( and a half| more| longer)?\b`));
  const until = span ? null : take(/\b(?:by|until|before|till)( the)?( end of| mid| middle of| start of| early| late)? ?(20\d\d)\b/i);
  if (span) {
    const unit = /year/i.test(span[4]) ? 12 : /quarter/i.test(span[4]) ? 3 : 1;
    const n = (toNumber(span[1]) + (span[2] || /half/.test(span[5] ?? "") ? 0.5 : 0)) * unit;
    found.months = span[3] || /more|longer/.test(span[5] ?? "") ? state.months + n : n;
  } else if (until) {
    const month = /mid/i.test(until[2] ?? "") ? 6 : /start|early/i.test(until[2] ?? "") ? 0 : 12;
    found.months = (+until[3] - now.getFullYear()) * 12 + month - (now.getMonth() + (now.getDate() > 15 ? 1 : 0));
    if (found.months < 1) { delete found.months; notes.push(`${until[3]} is too soon to plan for.`); }
  } else if (take(/\bnext year\b/i)) found.months = 12;
  else if (take(/\b(another|one more|an extra) year\b/i)) found.months = state.months + 12;
  if (yearly && found.growth) found.growth = (1 + found.growth) ** ((found.months ?? state.months) / 12) - 1;

  // Business area
  const areas = Object.keys(AREA_WORDS).filter((id) => AREA_WORDS[id].test(rest));
  if (areas.length) {
    found.area = areas.sort((a, b) => rest.search(AREA_WORDS[a]) - rest.search(AREA_WORDS[b]))[0];
    if (areas.length > 1) notes.push("One business area at a time: the first one was used.");
    for (const id of areas) rest = rest.replace(new RegExp(AREA_WORDS[id].source, "gi"), " ");
  }

  // Countries: named, by region, or all; "except" and "without" take them away
  const cut = rest.search(/\b(except|without|excluding|but not|not in|remove|drop)\b/i);
  const parts = cut < 0 ? [rest, ""] : [rest.slice(0, cut), rest.slice(cut)];
  const names = countries.map((c) => ({ ...c, pattern: new RegExp(`\\b(${c.name.replace("Türkiye", "Türkiye|turkiye")}${COUNTRY_WORDS[c.id] ? `|${COUNTRY_WORDS[c.id]}` : ""})(?![a-z])`, "gi") }));
  const [wanted, unwanted] = parts.map((part) => {
    const ids = new Set();
    let left = part;
    // Longer names first, so "South Africa" is not read as the region
    for (const c of names) {
      if (c.pattern.test(left) || SHORT_CODES[c.id]?.test(left)) ids.add(c.id);
      left = left.replace(c.pattern, " ");
      if (SHORT_CODES[c.id]) left = left.replace(new RegExp(SHORT_CODES[c.id].source, "g"), " ");
    }
    for (const [region, pattern] of Object.entries(REGION_WORDS)) {
      if (!pattern.test(left)) continue;
      for (const c of countries) if (c.region === region) ids.add(c.id);
      left = left.replace(new RegExp(pattern.source, "gi"), " ");
    }
    rest = rest.replace(part, left);
    return ids;
  });
  const all = /\b(all (the )?(countries|sites|locations)|everywhere|world-?wide|globally)\b/i.test(parts[0]);
  if (wanted.size || unwanted.size || all) {
    const base = all ? countries.map((c) => c.id) : wanted.size ? [...wanted] : [...state.countries];
    if (wanted.size && /\b(add|also in|as well)\b/i.test(parts[0]) && !all) base.unshift(...state.countries.filter((c) => !wanted.has(c)));
    found.countries = base.filter((id) => !unwanted.has(id));
    found.named = [...wanted].filter((id) => !all);
  }

  // Words nothing has explained may name the business in another way
  const left = rest.toLowerCase().match(/[a-zäöüß][a-zäöüß'-]+/g)?.filter((w) => !FILLER.has(w)) ?? [];
  return { found, notes, left: found.area ? "" : left.join(" ") };
}

// The closest area for an unfamiliar name, or null
export function closestArea(vector, areaVectors, similarity) {
  const [best] = Object.entries(areaVectors).map(([id, v]) => [id, similarity(vector, v)]).sort((a, b) => b[1] - a[1]);
  return best[1] >= AREA_LEAST ? best[0] : null;
}
