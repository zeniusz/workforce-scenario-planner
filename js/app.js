import { ASSUMPTIONS as assumptions, makePlan, prepare } from "./engine.js";
import { ROUTES, count, drawCurve, el, euros, filledAt } from "./charts.js";
import { adLines, adPhrases, decodeVectors, embed, makeMatcher, phrases, similarity } from "./skills.js";
import { AREA_ABOUT, closestArea, readScenario } from "./scenario.js";
import { answer, understand } from "./ask.js";
import { drawReport } from "./report.js";

const $ = (id) => document.getElementById(id);
const VIEWS = ["shortfall", "options", "plan", "role"];
const WAYS = ["mix", "hire", "retrain"];

const EXAMPLES = {
  "Smart valve specialist": "Fits sensors to compressor valves, reads the vibration data and warns customers before a part wears out",
  "A job ad": `Robot cell engineer (m/f/d)

Your tasks
- Program robots and PLCs for new assembly cells
- Choose cameras that check every finished part
- Start up the cells at our plants in Austria and Germany
- Train operators and write the manuals

Your profile
- Knowledge of machine safety rules
- Good English and willing to travel

We offer
- Flexible hours and a company pension`,
};

// How the report lists them: name, unit, shown value = stored value x scale
const ASSUMPTION_FIELDS = {
  hireFee: ["Recruiting cost", "% of yearly pay", 100],
  onboarding: ["Onboarding a new hire", "€", 1],
  rampMonths: ["Getting a new hire up to speed", "months", 1],
  coursePerMonth: ["Courses for one person", "€ a month", 1],
  studyShare: ["Working time spent learning", "%", 100],
  monthsPerLevel: ["Learning one skill level", "months", 1],
  moveInCountry: ["Moving within a country", "€", 1],
  moveInRegion: ["Moving within a region", "€", 1],
  moveWorld: ["Moving to another region", "€", 1],
  takeUp: ["Accept a new role if theirs ends", "% of people", 100],
  releaseCap: ["Most that can leave any other team", "% of team", 100],
  leavers: ["Leavers and retirements", "% of usual", 100],
};

let data, matcher, plan;
let view = "shortfall";
let chosen = "mix";
let found = null; // the described role being edited
const state = { area: "automation", growth: 0.15, countries: ["AT", "DE", "US"], months: 24, budget: 500000, first: [], extra: [] };

// ---- Scenario and address bar ----

const clamp = (n, low, high) => Math.min(high, Math.max(low, n));
const areaName = () => data.areas.find((a) => a.id === state.area).name;

function countriesOf(area) {
  const people = new Map();
  for (const team of data.teams) {
    if (data.roles.get(team.role).area === area) people.set(team.country, (people.get(team.country) ?? 0) + team.people);
  }
  return [...people].sort((a, b) => b[1] - a[1]);
}

function readAddress() {
  const q = new URLSearchParams(location.hash.slice(1));
  const number = (key, low, high, fallback) => (q.has(key) && Number.isFinite(+q.get(key)) ? clamp(Math.round(+q.get(key)), low, high) : fallback);
  view = VIEWS.includes(q.get("view")) ? q.get("view") : "shortfall";
  if (data.areas.some((a) => a.id === q.get("area"))) state.area = q.get("area");
  state.growth = number("growth", 0, 50, state.growth * 100) / 100;
  state.months = number("months", 3, 36, state.months);
  state.budget = number("budget", 0, 20000000, state.budget);
  chosen = WAYS.includes(q.get("way")) ? q.get("way") : "mix";
  const available = countriesOf(state.area).map(([code]) => code);
  const wanted = (q.get("in") ?? state.countries.join("-")).split("-").filter((c) => available.includes(c));
  state.countries = wanted.length ? wanted : available.slice(0, 3);
  state.extra = q.getAll("role").slice(0, MOST_ADDED).map(readRole).filter((x, i, all) => x && all.findIndex((y) => y?.role.id === x.role.id) === i);
  state.first = (q.get("first") ?? "").split("-").filter(isRole);
}

// An added role in the address: id~name~people~country~skill.level-skill.level
const MOST_ADDED = 8;
const isRole = (id) => data.roles.has(id) || state.extra.some((x) => x.role.id === id);
const writeRole = ({ role, count: n, country }) =>
  [role.id, role.name.replaceAll("~", " "), n, country, Object.entries(role.skills).map((s) => s.join(".")).join("-")].join("~");

function readRole(text) {
  const [id, name, people, country, list = ""] = text.split("~");
  const skills = Object.fromEntries(list.split("-").map((s) => s.split(".")).filter(([skill, level]) => data.skills.has(skill) && /^[1-4]$/.test(level)).map(([skill, level]) => [skill, +level]));
  if (!/^n\d{1,3}$/.test(id) || !data.countries.has(country) || !Object.keys(skills).length) return null;
  return { role: newRole(id, name, skills), country, count: clamp(Math.round(+people) || 1, 1, 50) };
}

function address() {
  const q = new URLSearchParams({ view, area: state.area, growth: Math.round(state.growth * 100), in: state.countries.join("-"), months: state.months, budget: state.budget });
  if (chosen !== "mix") q.set("way", chosen);
  const first = state.first.filter(isRole);
  if (first.length) q.set("first", first.join("-"));
  for (const x of state.extra) q.append("role", writeRole(x));
  return `#${q}`;
}

// Country names as they read inside a sentence
const inText = (code) => (["US", "GB", "NL", "AE"].includes(code) ? "the " : "") + data.countries.get(code).name;

function listNames(names) {
  return names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

const where = () => (state.countries.length > 3 ? count(state.countries.length, "country", "countries") : listNames(state.countries.map(inText)));

// ---- Views ----

function go(next) {
  view = next;
  history.pushState(null, "", address());
  render();
  scrollTo(0, 0);
  $(`view-${view}`).querySelector("h1").focus({ preventScroll: true });
}

// Charts measure their width, so only the step in view is drawn
function render() {
  for (const name of VIEWS) $(`view-${name}`).hidden = name !== view;
  for (const link of document.querySelectorAll(".top nav a")) {
    if (link.dataset.view === view) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  $("tip").hidden = true;
  if (view === "shortfall") drawShortfall();
  if (view === "options") drawOptions();
  if (view === "plan") drawPlan();
  if (view === "role" && found) drawMatch();
}

function update(typingIn) {
  $("answer").replaceChildren();
  plan = makePlan(data, state, assumptions);
  showScenario(typingIn);
  history.replaceState(null, "", address());
  render();
}

// ---- The shortfall ----

// Whole numbers per role that add up to the totals: today - leaving + short = needed
function byRole(gaps, growth) {
  const roles = new Map();
  for (const r of gaps.rows) {
    const row = roles.get(r.role.id) ?? { role: r.role, today: 0, exact: 0, short: 0 };
    row.today += r.today;
    row.exact += r.leavers + r.retirements;
    row.short += r.gap;
    roles.set(r.role.id, row);
  }
  const rows = [...roles.values()];
  let left = gaps.leavers + gaps.retirements;
  for (const r of rows) left -= r.leaving = growth ? Math.floor(r.exact) : Math.min(r.short, Math.floor(r.exact));
  const order = [...rows].sort((a, b) => b.exact - b.leaving - (a.exact - a.leaving));
  for (let i = 0; left > 0 && i < order.length * 3; i++) {
    const r = order[i % order.length];
    if (r.leaving < r.today && r.leaving < r.short) { r.leaving++; left--; }
  }
  for (const r of rows) {
    r.staying = r.today - r.leaving;
    r.needed = r.staying + r.short;
  }
  return rows.sort((a, b) => b.short - a.short);
}

// Jobs in the chosen countries whose work ends within the period
function endingWork() {
  const jobs = new Map();
  for (const t of data.teams) {
    const role = data.roles.get(t.role);
    if (!state.countries.includes(t.country) || role.area === state.area) continue;
    const ending = Math.floor(Math.min(t.people, (t.endingPerYear * state.months) / 12));
    if (!ending) continue;
    const job = jobs.get(t.role) ?? { name: role.name, people: 0 };
    job.people += ending;
    jobs.set(t.role, job);
  }
  return [...jobs.values()].sort((x, y) => y.people - x.people);
}

function drawShortfall() {
  const { gaps } = plan;
  const rows = byRole(gaps, state.growth);
  const total = (key) => rows.reduce((sum, r) => sum + r[key], 0);
  $("shortfall-title").textContent = gaps.gap
    ? `${areaName()} will be ${count(gaps.gap, "person", "people")} short.`
    : "You already have the people you need.";

  const most = Math.max(...rows.map((r) => r.needed), 1);
  $("roles").replaceChildren(el("table", {},
    el("thead", {}, el("tr", {}, ["Job", "Today", "Leave or retire", "Needed", "Short"].map((h) => el("th", { scope: "col" }, h)), el("th.bar-col", { scope: "col" }, el("span.key", {}, el("i.staying"), "still there "), el("span.key", {}, el("i.open-fill"), "short")))),
    el("tbody", {}, rows.map((r) => el("tr", {},
      el("th", { scope: "row" }, r.role.name),
      el("td", {}, r.today), el("td", {}, r.leaving), el("td", {}, r.needed), el("td.strong", {}, r.short),
      el("td.bar-col", {}, el("span.stack", { "aria-hidden": "true" },
        r.staying ? el("i.staying", { style: `width:${(100 * r.staying) / most}%` }) : null,
        r.short ? el("i.open-fill", { style: `width:${(100 * r.short) / most}%` }) : null))))),
    el("tfoot", {}, el("tr", {}, el("th", { scope: "row" }, "Total"), ["today", "leaving", "needed", "short"].map((k) => el("td", {}, total(k))), el("td.bar-col")))));

  const ending = endingWork();
  const people = ending.reduce((sum, job) => sum + job.people, 0);
  $("ending-title").textContent = people
    ? `${count(people, "person", "people")} who will need a new role`
    : "Nobody here will need a new role";
  const lines = innerWidth > 700 ? 6 : 3;
  const shown = ending.slice(0, lines), rest = ending.slice(lines);
  const line = (name, n) => el("tr", {}, el("th", { scope: "row" }, name), el("td.strong", {}, n));
  $("ending").replaceChildren(...(people ? [el("table", {},
    el("thead", {}, el("tr", {}, ["Job", "People"].map((h) => el("th", { scope: "col" }, h)))),
    el("tbody", {}, shown.map((job) => line(job.name, job.people)),
      rest.length ? line(count(rest.length, "other job"), rest.reduce((sum, job) => sum + job.people, 0)) : null))] : []));
}

// ---- The options ----

// How many of the urgent roles are needed, and filled by a strategy
function urgent(strategy) {
  const isFirst = (row) => state.first.includes(row.role.id);
  return {
    needed: plan.gaps.rows.filter(isFirst).reduce((sum, r) => sum + r.gap, 0),
    filled: strategy.steps.filter((s) => isFirst(s.demand)).reduce((sum, s) => sum + s.people, 0),
  };
}

function verdict() {
  const { gaps, strategies: { mix, hire, retrain } } = plan;
  if (!gaps.gap) return "There is nothing to fill in this scenario.";
  if (!mix.filled) return "No option can fill a role with this time and budget.";
  const best = Math.max(hire.filled, retrain.filled);
  if (mix.filled > best) return `Combining hiring and retraining fills ${mix.filled} of ${gaps.gap} roles, ${mix.filled - best} more than either alone.`;
  if (urgent(mix).needed) return "The combined plan fills your urgent roles first, even if another option fills more roles.";
  const single = mix.filled === hire.filled ? hire : retrain;
  if (mix.cost < single.cost) return `Combining hiring and retraining fills the same ${mix.filled} roles for ${euros(single.cost - mix.cost)} less.`;
  return `Combining hiring and retraining adds nothing here: ${single.name.toLowerCase()} does as well.`;
}

// Why the rest stays open
function limit(strategy) {
  if (!strategy.open) return "";
  const most = strategy.curve.at(-1);
  if (strategy.filled < most.filled) return `The budget runs out. ${most.filled === strategy.filled + strategy.open ? "All " : ""}${most.filled} could be filled for about ${euros(Math.ceil(most.cost / 10000) * 10000)}.`;
  return strategy.key === "retrain" ? "Too few people have skills close enough." : "More money would not help: there is not enough time or hiring capacity.";
}

function bar(strategy, scale) {
  return el("span.stack", { "aria-hidden": "true" },
    Object.keys(ROUTES).filter((kind) => strategy[kind]).map((kind) => el("i", { style: `width:${(100 * strategy[kind]) / scale}%;background:${ROUTES[kind].color}` })),
    strategy.open ? el("i.open-fill", { style: `width:${(100 * strategy.open) / scale}%` }) : null);
}

function drawOptions() {
  const { gaps } = plan;
  $("options-title").textContent = verdict();
  const all = WAYS.map((key) => plan.strategies[key]);
  const focused = document.activeElement?.name === "way";
  const on = (s) => (s.key === chosen ? "td.on" : "td");
  const rows = [
    ["Roles filled", (s) => [el("b", {}, s.filled), ` of ${gaps.gap}`, bar(s, gaps.gap || 1)]],
    ["Cost", (s) => euros(s.cost)],
    ["Ready after", (s) => (s.filled ? count(s.readyIn, "month") : "No one")],
    ["Jobs saved", (s) => s.kept],
    all.some((s) => urgent(s).needed) && ["Urgent roles filled", (s) => `${urgent(s).filled} of ${urgent(s).needed}`],
  ].filter(Boolean);
  $("ways").replaceChildren(el("table", {},
    el("thead", {}, el("tr", {}, el("td"), all.map((s) => {
      const radio = el("input", { type: "radio", name: "way", value: s.key, onchange: () => { chosen = s.key; $("answer").replaceChildren(); history.replaceState(null, "", address()); render(); } });
      radio.checked = s.key === chosen;
      return el(s.key === chosen ? "th.on" : "th", { scope: "col" }, el("label.way", {}, radio, s.name));
    }))),
    el("tbody", {}, rows.map(([name, value]) => el("tr", {}, el("th", { scope: "row" }, name), all.map((s) => el(on(s), {}, value(s))))))));
  if (focused) $("ways").querySelector("input:checked").focus();
  drawCurve($("curve"), plan, (budget) => { state.budget = budget; update(); });
}

// ---- The plan, one block for every role ----

function drawPlan() {
  const { gaps } = plan;
  const strategy = plan.strategies[chosen];
  $("plan-title").textContent = !gaps.gap ? "There is nothing to fill."
    : !strategy.filled ? `None of the ${count(gaps.gap, "role")} can be filled.`
    : `${strategy.filled} of ${gaps.gap} roles filled for ${euros(strategy.cost)}, ready in ${count(strategy.readyIn, "month")}`;

  const groups = new Map();
  for (const r of gaps.rows) {
    if (!r.gap) continue;
    const g = groups.get(r.role.id) ?? { role: r.role, gap: 0, filled: 0, cost: 0, steps: [] };
    g.gap += r.gap;
    groups.set(r.role.id, g);
  }
  for (const s of strategy.steps) {
    const g = groups.get(s.demand.role.id);
    g.filled += s.people;
    g.cost += s.total;
    g.steps.push(s);
  }
  const isUrgent = (g) => state.first.includes(g.role.id);
  const list = [...groups.values()].sort((a, b) => isUrgent(b) - isUrgent(a) || (b.filled > 0) - (a.filled > 0) || b.gap - a.gap);
  const opened = new Set([...document.querySelectorAll(".line[open]")].map((d) => d.dataset.line));
  const focused = document.activeElement?.dataset?.first;
  const tick = state.months > 18 ? 6 : state.months > 8 ? 3 : 1;
  const marks = Array.from({ length: Math.floor(state.months / tick) + 1 }, (_, i) => i * tick);
  $("groups").hidden = !list.length;
  $("groups").replaceChildren(
    el("div.head", { "aria-hidden": "true" }, el("span", {}, "Who"),
      el("span.months", {}, marks.map((m) => el("i", { style: `left:${(100 * m) / state.months}%` }, m ? m : "Month 0"))), el("span.cost", {}, "Cost")),
    ...list.map((g) => {
      const box = el("input", { type: "checkbox", "data-first": g.role.id, "aria-label": `${g.role.name} is urgent`, onchange: () => {
        state.first = box.checked ? [...state.first, g.role.id] : state.first.filter((x) => x !== g.role.id);
        update();
      } });
      box.checked = isUrgent(g);
      return el("section.group", { "aria-label": g.role.name },
        el("header", {},
          el("div.job", {}, el("h2", {}, g.role.name), el("span.filled", {}, `${g.filled} of ${g.gap} filled`)),
          list.length > 1 ? el("label.urgent", {}, box, "Urgent") : null,
          el("span.cost", {}, g.cost ? euros(g.cost) : "")),
        joinSteps(g.steps).map((line) => planLine(line, opened)));
    }),
    strategy.open ? el("p.left", {}, el("b", {}, `${count(strategy.open, "role")} still open.`), ` ${limit(strategy)}`) : "");
  if (focused) $("groups").querySelector(`[data-first="${focused}"]`)?.focus();
  $("added-box").hidden = !state.extra.length;
  $("added").replaceChildren(...addedRoles());
  drawQuestions(strategy, list);
}

// ---- Questions, answered by the planner itself ----

function drawQuestions(strategy, groups) {
  const { gaps } = plan;
  const more = 200000, extra = 6;
  const questions = [
    strategy.open && [`Which ${strategy.open === 1 ? "role is" : `${strategy.open} roles are`} still open?`, () =>
      `${groups.filter((g) => g.gap > g.filled).map((g) => `${g.gap - g.filled} ${g.role.name}${g.gap - g.filled === 1 ? "" : "s"}`).join(", ")}.`],
    strategy.open && [`What if we had ${euros(more)} more?`, () => {
      const n = filledAt(strategy.curve, state.budget + more) - strategy.filled;
      return n ? `${n} more ${n === 1 ? "role" : "roles"} would be filled, ${strategy.filled + n} of ${gaps.gap}.` : "Nothing would change. Time and people are the limit, not money.";
    }],
    state.months + extra <= 36 && [`What if we had ${extra} more months?`, () => {
      const later = makePlan(data, { ...state, months: state.months + extra }, assumptions);
      const s = later.strategies[chosen];
      return `More people would leave by then, so ${later.gaps.gap} would be missing instead of ${gaps.gap}. The same budget would fill ${s.filled} instead of ${strategy.filled}.`;
    }],
    strategy.steps.length && ["What happens if we only hire?", () => {
      const { hire, mix } = plan.strategies;
      return `Hiring alone fills ${hire.filled} roles for ${euros(hire.cost)}. The combined plan fills ${mix.filled} for ${euros(mix.cost)} and saves ${count(mix.kept, "job")} of people whose work is ending.`;
    }],
  ].filter(Boolean);
  $("questions").replaceChildren(...questions.map(([question, answer]) => {
    const details = el("details", { name: "question" }, el("summary", {}, question));
    details.addEventListener("toggle", () => { if (details.open && details.children.length === 1) details.append(el("p", {}, answer())); });
    return details;
  }));
}

// Steps with the same job, route and country make one line
function joinSteps(steps) {
  const lines = new Map();
  for (const s of steps) {
    const key = [s.demand.role.id, s.demand.country, s.kind, s.team?.role ?? ""].join("|");
    const line = lines.get(key) ?? { key, kind: s.kind, country: s.demand.country, people: 0, cost: 0, months: 0, steps: [] };
    line.people += s.people;
    line.cost += s.total;
    line.months = Math.max(line.months, s.months);
    line.steps.push(s);
    lines.set(key, line);
  }
  return [...lines.values()].sort((a, b) => b.people - a.people);
}

const siteOf = (s) => (s.team.country === s.demand.country ? s.team.siteName : `${s.team.siteName}, ${data.countries.get(s.team.country).name}`);

function planLine(line, opened) {
  const [first] = line.steps;
  const hire = line.kind === "hire";
  const color = ROUTES[line.kind].color;
  const ready = Math.ceil(line.months - 1e-9);
  const details = el("details.line", { "data-line": line.key }, el("summary", {},
    el("span.who", {}, el("b", {}, line.people), ` ${hire ? "new hire" : data.roles.get(first.team.role).name}${line.people === 1 ? "" : "s"}, ${data.countries.get(line.country).name}`),
    el("span.time", {}, el("i", { style: `width:${Math.min(100, (100 * line.months) / state.months)}%;background:${color}` }), el("em", {}, `${ROUTES[line.kind].name}, ${count(ready, "month")}`)),
    el("span.cost", {}, euros(line.cost))));
  const fill = () => {
    if (!details.open || details.children.length > 1) return;
    if (hire) return details.append(explain(first));
    details.append(el("div.sites", {}, line.steps.map((s) => el("details.site", { open: line.steps.length === 1 },
      el("summary", {}, `${s.people} from ${siteOf(s)}, ${euros(s.total)}`), explain(s)))));
  };
  details.addEventListener("toggle", fill);
  if (opened.has(line.key)) { details.open = true; fill(); }
  return details;
}

function addedRoles() {
  return state.extra.map((x, i) => el("div.added", {},
    `${x.count} × ${x.role.name} in ${inText(x.country)} ${x.count === 1 ? "was" : "were"} added by you.`,
    el("button.quiet", { type: "button", onclick: () => { state.extra.splice(i, 1); state.first = state.first.filter(isRole); update(); $("plan-title").focus(); } }, "Remove")));
}

const skillName = (id) => data.skills.get(id).name;
const months = (n) => `${+n.toFixed(1)} ${+n.toFixed(1) === 1 ? "month" : "months"}`;

function costList(rows, total) {
  return el("ul", {}, rows.filter(([, v]) => v).map(([name, v]) => el("li", {}, el("span", {}, name), el("span", {}, euros(v)))),
    el("li.sum", {}, el("span", {}, total[0]), el("span", {}, euros(total[1]))));
}

function explain(step) {
  const { demand, parts } = step;
  const country = data.countries.get(demand.country);
  const each = (n) => (step.people > 1 ? `${n} for one person` : n);
  if (step.kind === "hire") {
    return el("div.why", {},
      el("div", {}, el("h3", {}, "Cost"), costList([
        [`Recruiting, ${Math.round(assumptions.hireFee * 100)}% of ${euros(demand.role.pay * country.payIndex)} yearly pay`, parts.recruiting],
        ["Onboarding", parts.onboarding],
        [`Half output for ${months(assumptions.rampMonths)}`, parts.gettingUpToSpeed],
      ], [each("Total"), step.cost])),
      el("div", {}, el("h3", {}, "Time"), el("ul", {},
        el("li", {}, el("span", {}, "Until the first day"), el("span", {}, months(demand.role.hireMonths))),
        el("li", {}, el("span", {}, "Until fully productive"), el("span", {}, months(step.months))))));
  }
  const skills = [...step.fit.skills].sort((a, b) => b.share - a.share).map((s) => {
    const note = s.share >= 0.99 ? "has it" : s.via === s.skill ? "needs a higher level" : s.share > 0 ? `related: ${skillName(s.via)}` : "new";
    return el("li", {}, el("span", {}, skillName(s.skill)), el("span", {}, note));
  });
  const replacement = step.replaced
    ? `${step.replaced === step.people ? "Their" : `For ${step.replaced} of them, the`} current team still needs the role, so hiring a replacement is included.`
    : "";
  const rows = [
    [`Courses, ${months(step.training)}`, parts.course],
    [`Learning in ${Math.round(assumptions.studyShare * 100)}% of working time`, parts.timeToLearn],
    ["Moving", parts.relocation],
  ];
  const total = step.replaceCost ? [`Total for ${count(step.people, "person", "people")}`, step.total] : [each("Total"), step.cost];
  if (step.replaceCost) {
    if (step.people > 1) rows.forEach((r) => (r[1] *= step.people));
    rows.push([count(step.replaced, "replacement"), step.replaceCost]);
  }
  return el("div.why", {},
    el("div", {}, el("h3", {}, `Skills covered: ${Math.round(step.fit.share * 100)}%`), el("ul", {}, skills)),
    el("div", {}, el("h3", {}, "Cost"), costList(rows, total)),
    el("p.why-note", {}, `${replacement} Ready after ${months(step.months)}, including two months to hand over the old job.`.trim()));
}

// ---- Scenario form ----

function drawCountries() {
  $("countries").replaceChildren(...countriesOf(state.area).map(([code, people]) => {
    const box = el("input", { type: "checkbox", value: code, onchange: () => {
      if (!box.checked && state.countries.length === 1) return void (box.checked = true); // at least one stays
      state.countries = box.checked ? [...state.countries, code] : state.countries.filter((c) => c !== code);
      update();
    } });
    box.checked = state.countries.includes(code);
    return el("label", {}, box, data.countries.get(code).name, el("small", {}, people));
  }));
}

function showScenario(except) {
  const set = (id, value) => { if (id !== except) $(id).value = value; };
  set("area", state.area);
  set("growth", Math.round(state.growth * 100));
  set("months", state.months);
  set("budget", state.budget.toLocaleString("en-GB"));
  $("country-names").textContent = where();
  for (const box of $("countries").querySelectorAll("input")) box.checked = state.countries.includes(box.value);
}

// What was read, kept within what the planner can handle, and what had to be changed for that
function settle(read) {
  const next = { area: read.area ?? state.area }, notes = [];
  const within = (key, low, high, shown) => {
    if (read[key] === undefined) return;
    next[key] = clamp(read[key], low, high);
    if (Math.abs(next[key] - read[key]) > 1e-9) notes.push(shown(next[key] === low ? "least" : "most"));
  };
  within("growth", 0, 0.5, () => "50% is the most growth.");
  within("months", 3, 36, (end) => (end === "least" ? "3 months is the shortest time." : "36 months is the longest time."));
  within("budget", 0, 20000000, (end) => (end === "least" ? "The budget can't go below zero." : "€20 million is the largest budget."));
  if (next.growth !== undefined) next.growth = Math.round(next.growth * 100) / 100;
  if (next.months !== undefined) next.months = Math.round(next.months);
  if (next.budget !== undefined) next.budget = Math.round(next.budget);
  const available = countriesOf(next.area).map(([code]) => code);
  const asked = read.countries ?? state.countries;
  const kept = available.filter((c) => asked.includes(c));
  const missing = (read.named ?? []).filter((c) => !available.includes(c));
  if (missing.length && missing.length < 4) notes.push(`${data.areas.find((a) => a.id === next.area).name} has nobody in ${listNames(missing.map(inText))}.`);
  next.countries = kept.length ? kept : available.slice(0, 3);
  return { next, notes };
}

// A scenario typed in words sets the controls, which show how it was understood
function connectTyped() {
  const status = $("say-status");
  const places = { area: $("area").parentElement, growth: $("growth").parentElement, months: $("months").parentElement, budget: $("budget").parentElement, countries: $("country-box") };
  const clear = () => {
    status.replaceChildren();
    for (const place of Object.values(places)) place.classList.remove("changed");
  };
  // Changing a control by hand makes the message outdated
  document.querySelector(".controls").addEventListener("input", (e) => { if (e.target.id !== "scenario-text") clear(); });
  $("all-countries").addEventListener("click", clear);

  // The text box takes the place of the controls while in use
  const type = (on) => {
    $("controls").classList.toggle("typing", on);
    (on ? $("scenario-text") : $("type-it")).focus();
  };
  $("type-it").addEventListener("click", () => { clear(); type(true); });
  $("say").addEventListener("keydown", (e) => { if (e.key === "Escape" && $("controls").classList.contains("typing")) type(false); });
  $("cancel-typing").addEventListener("click", () => { clear(); type(false); });

  const apply = (next) => {
    Object.assign(state, next);
    drawCountries();
    update();
  };
  $("say").addEventListener("submit", async (e) => {
    e.preventDefault();
    const text = $("scenario-text").value.trim();
    clear();
    if (!text) return $("scenario-text").focus();
    const back = () => { if ($("controls").classList.contains("typing")) type(false); };
    const before = { area: state.area, growth: state.growth, months: state.months, budget: state.budget, countries: [...state.countries] };
    const { found: read, notes, left } = readScenario(text, { countries: [...data.countries.values()], state });
    if (left) {
      $("set-scenario").disabled = true;
      status.textContent = "Loading the AI model";
      try {
        const ids = Object.keys(AREA_ABOUT);
        const [typed, ...about] = await embed([left, ...Object.values(AREA_ABOUT)]);
        read.area = closestArea(typed, Object.fromEntries(ids.map((id, i) => [id, about[i]])), similarity) ?? undefined;
        if (read.area) notes.push(`“${left}” was read as ${data.areas.find((a) => a.id === read.area).name}.`);
        else if (Object.values(read).some((v) => v !== undefined)) notes.push(`“${left}” was not understood.`);
      } catch (error) {
        console.error(error);
        notes.push(`“${left}” was not understood: the AI model could not be loaded.`);
      }
      $("set-scenario").disabled = false;
    }

    const { next, notes: limits } = settle(read);
    notes.push(...limits);

    const same = (key) => (key === "countries" ? [...before.countries].sort().join() === [...next.countries].sort().join() : next[key] === undefined || next[key] === before[key]);
    const changed = Object.keys(places).filter((key) => !same(key));
    apply(next);
    if (changed.length) back();
    for (const key of changed) places[key].classList.add("changed");
    const understood = Object.keys(places).some((key) => read[key] !== undefined);
    if (!understood && !notes.length) notes.push("Name a business, a growth rate, a time, a budget or countries.");
    else if (!changed.length && !notes.length) notes.push("That is already the scenario.");
    if (changed.length && !notes.length) notes.push("Scenario changed.");
    status.append(notes.join(" "), changed.length ? el("button.quiet", { type: "button", onclick: () => { clear(); apply(before); ($("type-it")).focus(); } }, "Undo") : "");
  });
}

function connectScenario() {
  $("area").append(...data.areas.map((a) => el("option", { value: a.id }, a.name)));
  $("area").addEventListener("change", (e) => {
    state.area = e.target.value;
    const available = countriesOf(state.area).map(([code]) => code);
    const kept = state.countries.filter((c) => available.includes(c));
    state.countries = kept.length ? kept : available.slice(0, 3);
    drawCountries();
    update();
  });
  drawCountries();
  connectTyped();
  $("all-countries").addEventListener("click", () => {
    state.countries = countriesOf(state.area).map(([code]) => code);
    update();
  });
  const connect = (id, low, high, apply) => {
    $(id).addEventListener("input", (e) => {
      const typed = e.target.value.replace(/[^\d]/g, "");
      if (typed === "") return;
      apply(clamp(+typed, low, high));
      update(id);
    });
    // Leaving the field shows the value actually used
    $(id).addEventListener("change", () => showScenario());
  };
  connect("growth", 0, 50, (n) => (state.growth = n / 100));
  connect("months", 3, 36, (n) => (state.months = n));
  connect("budget", 0, 20000000, (n) => (state.budget = n));

  // The country list closes on a click elsewhere or Escape
  const box = $("country-box");
  document.addEventListener("click", (e) => { if (!box.contains(e.target)) box.open = false; });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && box.open) { box.open = false; box.querySelector("summary").focus(); }
  });
}

// ---- A role that doesn't exist yet ----

function connectDescribe() {
  $("examples").append(...Object.entries(EXAMPLES).map(([name, text]) =>
    el("button.quiet", { type: "button", onclick: () => { $("description").value = text; $("describe").requestSubmit(); } }, name)));
  $("describe").addEventListener("submit", async (e) => {
    e.preventDefault();
    const text = $("description").value.trim();
    const status = $("describe-status");
    if (text.length < 12) {
      status.textContent = "Write at least a short sentence about the work.";
      $("description").focus();
      return;
    }
    $("find").disabled = true;
    status.textContent = "Loading the AI model";
    const loading = (share) => (status.textContent = `Loading the AI model, ${Math.round(share * 100)}%`);
    try {
      let skills, name = Object.keys(EXAMPLES).find((k) => EXAMPLES[k] === text) ?? "New role";
      const isAd = text.length > 300 || text.split("\n").filter((l) => l.trim()).length > 3;
      if (isAd) {
        const lines = adLines(text), vectors = [];
        for (const line of lines) vectors.push(await embed(adPhrases(line), loading));
        skills = matcher.skillsInAd(lines, vectors);
        const title = text.split("\n")[0].replace(/\s*[([].*/, "").trim();
        name = title.length <= 40 && !/[.!?]$/.test(title) ? title : "New role";
      } else skills = matcher.skillsIn(text, await embed(phrases(text), loading));
      found = { name, skills: Object.fromEntries(skills.map((s) => [s.skill, s.level])), from: Object.fromEntries(skills.map((s) => [s.skill, s.line])) };
      status.textContent = skills.length
        ? "The AI can misread a description, so check the skills below."
        : "No known skill was recognised. Add the skills yourself, or describe the daily tasks in more detail.";
      drawMatch();
    } catch (error) {
      console.error(error);
      status.textContent = "The AI model could not be loaded. Check the internet connection and try again.";
    } finally {
      $("find").disabled = false;
    }
  });
}

function closestJobs(skills) {
  const people = new Map();
  for (const team of data.teams) people.set(team.role, (people.get(team.role) ?? 0) + team.people);
  return [...data.roles.values()]
    .map((role) => ({ role, people: people.get(role.id) ?? 0, fit: matcher.fit(role.skills, skills) }))
    .filter((j) => j.fit.share > 0.05)
    .sort((a, b) => b.fit.share - a.fit.share)
    .slice(0, 3);
}

function drawMatch(focusOn) {
  const box = $("match");
  const ids = Object.keys(found.skills);
  const quoted = ids.some((id) => found.from[id]);
  const jobs = ids.length ? closestJobs(found.skills) : [];
  const add = el("select", { id: "add-skill", "aria-label": "Add a skill", onchange: (e) => { found.skills[e.target.value] = 3; drawMatch("add-skill"); } },
    el("option", { value: "" }, "Add a skill"),
    [...data.skills.values()].filter((s) => !(s.id in found.skills)).sort((a, b) => a.name.localeCompare(b.name)).map((s) => el("option", { value: s.id }, s.name)));

  const learn = (fit) => fit.skills.filter((s) => s.share < 0.5).map((s) => skillName(s.skill).toLowerCase());
  const name = el("input", { id: "role-name", value: found.name, maxlength: 40, size: 24, oninput: (e) => (found.name = e.target.value) });
  const people = el("input", { type: "number", min: 1, max: 50, value: 5, id: "role-count" });
  const country = el("select", { id: "role-country" }, [...data.countries.values()].map((c) => el("option", { value: c.id }, c.name)));
  country.value = state.countries[0];

  box.hidden = false;
  box.replaceChildren(
    el("div", {}, el("h2", {}, "Skills this role needs"),
      el(quoted ? "ul.sources" : "ul.chips", {}, ids.map((id) => el("li", {}, el("span", {}, skillName(id), found.from[id] ? el("q", {}, found.from[id]) : null),
        el("button", { type: "button", "aria-label": `Remove ${skillName(id)}`, onclick: () => { delete found.skills[id]; drawMatch("add-skill"); } }, "×")))),
      add),
    el("div", {}, el("h2", {}, "Who already comes close"),
      jobs.length ? jobs.map((j) => {
        const missing = learn(j.fit);
        return el("div.close-job", {},
          el("div", {}, el("span", {}, el("b", {}, j.role.name), ` (${count(j.people, "person", "people")})`), el("span", {}, `${Math.round(j.fit.share * 100)}% covered`)),
          el("div.meter", {}, el("i", { style: `width:${j.fit.share * 100}%` })),
          el("small", {}, missing.length ? `To learn: ${listNames(missing)}` : "Has or nearly has every skill"));
      }) : el("p.note", {}, "Add at least one skill to see who comes close.")),
    ids.length && state.extra.length >= MOST_ADDED ? el("p.note", {}, `You can add up to ${MOST_ADDED} roles. Remove one in the plan first.`) : ids.length ? el("form.add-role", { onsubmit: (e) => { e.preventDefault(); addRole(+people.value, country.value); } },
      el("label", {}, "Role name", name), el("label", {}, "People", people), el("label", {}, "Country", country),
      el("button", { type: "submit" }, "Add to the plan")) : "");
  if (focusOn) $(focusOn)?.focus();
}

function newRole(id, name, skills) {
  // Pay and hiring time are taken from the closest existing jobs
  const nearest = closestJobs(skills);
  const weight = nearest.reduce((sum, j) => sum + j.fit.share, 0);
  const average = (key) => nearest.reduce((sum, j) => sum + j.role[key] * j.fit.share, 0) / weight;
  return {
    id, name: (name ?? "").trim().slice(0, 40) || "New role", area: null,
    pay: Math.round(average("pay") / 1000) * 1000, hireMonths: Math.round(average("hireMonths")), skills: { ...skills },
  };
}

function addRole(people, country) {
  const last = Math.max(0, ...state.extra.map((x) => +x.role.id.slice(1)));
  state.extra.push({ role: newRole(`n${last + 1}`, found.name, found.skills), country, count: clamp(Math.round(people) || 1, 1, 50) });
  $("answer").replaceChildren();
  plan = makePlan(data, state, assumptions);
  go("plan");
}

// ---- Questions in the user's own words ----

function connectAsk() {
  const status = $("answer");
  $("ask").addEventListener("submit", async (e) => {
    e.preventDefault();
    const text = $("question").value.trim();
    if (!text) return $("question").focus();
    $("ask-button").disabled = true;
    status.textContent = "Working it out";
    try {
      const asked = await understand(text, { data, state, plan, embed, onProgress: (share) => (status.textContent = `Loading the AI model, ${Math.round(share * 100)}%`) });
      const result = answer(asked, { data, state, plan, chosen, assumptions, settle, limit, inText, listNames, areaName });
      if (!result) status.textContent = "This plan can't answer that. Ask about roles, people, cost, time, or a change such as 6 more months.";
      else if (typeof result === "string") status.textContent = result;
      else status.replaceChildren(result.text, el("button.quiet", { type: "button", onclick: () => {
        Object.assign(state, result.next);
        drawCountries();
        update();
        $("plan-title").focus();
      } }, "Use this scenario"));
    } catch (error) {
      console.error(error);
      status.textContent = "The AI model could not be loaded. Check the internet connection and try again.";
    } finally {
      $("ask-button").disabled = false;
    }
  });
}

// ---- Share ----

// Built from the plan's own numbers, so nothing in it has to be checked against the app
function message() {
  const { gaps } = plan;
  const s = plan.strategies[chosen];
  const by = (kind) => s.steps.filter((x) => x.kind === kind).reduce((sum, x) => sum + x.people, 0);
  const ways = [
    by("hire") && count(by("hire"), "new hire"),
    by("retrain") && `${count(by("retrain"), "person", "people")} retrained`,
    by("move") && `${count(by("move"), "person", "people")} moved`,
  ].filter(Boolean);
  const link = new URL(address(), location.href);
  return {
    subject: `Workforce plan: ${areaName()}, ${gaps.gap ? `${count(gaps.gap, "person", "people")} short` : "no gap"}`,
    text: [
      `If ${areaName()} grows ${Math.round(state.growth * 100)}% in ${count(state.months, "month")} in ${where()}, ${gaps.gap ? `it will be ${count(gaps.gap, "person", "people")} short` : "we already have the people we need"}.`,
      s.filled ? `With a budget of ${euros(state.budget)} we can fill ${s.filled} of ${count(gaps.gap, "role")}: ${listNames(ways)}. This costs ${euros(s.cost)} and takes ${count(s.readyIn, "month")}.${s.kept ? ` ${count(s.kept, "person", "people")} whose work is ending ${s.kept === 1 ? "gets" : "get"} a new role.` : ""}`
        : gaps.gap ? `With a budget of ${euros(state.budget)} no role can be filled.` : "",
      s.open ? `${count(s.open, "role")} ${s.open === 1 ? "stays" : "stay"} open. ${limit(s)}` : "",
      "Example data: Norrvane Group is a fictional company.",
      `Open the plan: ${link}`,
    ].filter(Boolean).join("\n\n"),
  };
}

function connectShare() {
  const box = $("share"), text = $("share-text"), status = $("share-status"), email = $("share-email");
  let subject = "";
  const refresh = () => {
    status.textContent = "";
    email.href = `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text.value.replace(/\r?\n/g, "\r\n"))}`;
  };
  $("open-share").addEventListener("click", () => {
    const m = message();
    subject = m.subject;
    text.value = m.text;
    refresh();
    box.showModal();
    text.setSelectionRange(0, 0);
    text.scrollTop = 0;
  });
  text.addEventListener("input", refresh);
  email.addEventListener("click", (e) => {
    // Longer links are cut off or ignored by some email apps
    if (email.href.length > 2000) {
      e.preventDefault();
      status.textContent = "This message is too long to open as an email. Copy it instead.";
    } else status.textContent = "Opening your email app. Nothing is sent until you send it.";
  });
  $("share-copy").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(text.value);
      status.textContent = "Copied.";
    } catch {
      text.select();
      status.textContent = "Copying is blocked here. The text is selected, so press Ctrl+C.";
    }
  });
  $("share-pdf").addEventListener("click", () => { box.close(); savePdf(); });
  $("share-close").addEventListener("click", () => box.close());
  // A click beside the box closes it
  box.addEventListener("click", (e) => { if (e.target === box) box.close(); });
}

// ---- PDF report ----

function report() {
  drawReport($("report"), {
    data, plan, state, assumptions, chosen, area: areaName(), where: where(), verdict: verdict(), limit: limit(plan.strategies[chosen]),
    rows: byRole(plan.gaps, state.growth), fields: ASSUMPTION_FIELDS, ways: WAYS,
  });
}

function savePdf() {
  // The browser suggests the page title as the file name
  const title = document.title;
  document.title = `Workforce plan ${areaName()} ${new Date().toISOString().slice(0, 10)}`;
  addEventListener("afterprint", () => (document.title = title), { once: true });
  print();
}

// ---- Start ----

async function start() {
  const load = async (name) => {
    const response = await fetch(`data/${name}`);
    if (!response.ok) throw new Error(`${name}: ${response.status}`);
    return response.json();
  };
  const [catalogue, teams, vectors] = await Promise.all(["catalogue.json", "teams.json", "skill_vectors.json"].map(load));
  matcher = makeMatcher(decodeVectors(vectors), catalogue.skills);
  data = prepare(catalogue, teams, matcher);

  $("legend").append(
    ...Object.values(ROUTES).map((r) => el("span", {}, el("i", { style: `background:${r.color}` }), r.name)),
    el("span", {}, el("i.open-fill"), "Still open"));
  readAddress();
  connectScenario();
  connectDescribe();
  document.addEventListener("click", (e) => {
    const link = e.target.closest("a[data-view]");
    if (!link || e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    go(link.dataset.view);
  });
  document.querySelector(".skip").addEventListener("click", (e) => {
    e.preventDefault();
    $(`view-${view}`).querySelector("h1").focus();
  });
  // Back, forward and hand-typed addresses
  addEventListener("popstate", () => { readAddress(); drawCountries(); update(); });
  connectShare();
  connectAsk();
  addEventListener("beforeprint", report);
  let width = innerWidth;
  addEventListener("resize", () => { if (innerWidth !== width) { width = innerWidth; render(); } });
  update();
}

start().catch((error) => {
  console.error(error);
  $("load-error").hidden = false;
  $("load-error").textContent = "The data could not be loaded. Open the app through a web server, not by double-clicking the file. The README shows how.";
});
