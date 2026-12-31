import { ASSUMPTIONS, STRATEGIES, makePlan, prepare, testAssumptions } from "./engine.js";
import { ROUTES, count, drawCurve, drawFlow, drawTests, el, euros } from "./charts.js";
import { decodeVectors, embed, makeMatcher, phrases } from "./skills.js";

const $ = (id) => document.getElementById(id);
const FIRST_STEPS = 10;
const VIEWS = ["overview", "compare", "plan", "role", "scenario"];
const WAYS = ["mix", "hire", "retrain"];

const EXAMPLES = {
  "Smart valve specialist": "Fits sensors to compressor valves, reads the vibration data and warns customers before a part wears out",
  "Robot trainer": "Teaches robot arms new tasks on the assembly line and shows operators how to work safely next to them",
  "Hydrogen approvals lead": "Gets hydrogen compressors approved for explosive areas and writes the safety file for the certification body",
};

// name, unit, shown value = stored value x scale, smallest, largest, step
const ASSUMPTION_FIELDS = {
  hireFee: ["Recruiting cost", "% of yearly pay", 100, 0, 60, 1],
  onboarding: ["Onboarding a new hire", "€", 1, 0, 30000, 500],
  rampMonths: ["Getting a new hire up to speed", "months", 1, 0, 12, 1],
  coursePerMonth: ["Courses for one person", "€ a month", 1, 0, 6000, 100],
  studyShare: ["Working time spent learning", "%", 100, 0, 100, 5],
  monthsPerLevel: ["Learning one skill level", "months", 1, 0.25, 4, 0.25],
  moveInCountry: ["Moving within a country", "€", 1, 0, 40000, 500],
  moveInRegion: ["Moving within a region", "€", 1, 0, 80000, 1000],
  moveWorld: ["Moving to another region", "€", 1, 0, 120000, 1000],
  takeUp: ["Accept a new role if theirs ends", "% of people", 100, 0, 100, 5],
  releaseCap: ["Most that can leave any other team", "% of team", 100, 0, 30, 1],
  leavers: ["Leavers and retirements", "% of usual", 100, 0, 300, 10],
};

let data, matcher, plan;
let view = "overview";
let assumptions = { ...ASSUMPTIONS };
let chosen = "mix";
let showAll = false;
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
  view = VIEWS.includes(q.get("view")) ? q.get("view") : "overview";
  if (data.areas.some((a) => a.id === q.get("area"))) state.area = q.get("area");
  state.growth = number("growth", 0, 50, state.growth * 100) / 100;
  state.months = number("months", 3, 36, state.months);
  state.budget = number("budget", 0, 20000000, state.budget);
  const available = countriesOf(state.area).map(([code]) => code);
  const wanted = (q.get("in") ?? state.countries.join("-")).split("-").filter((c) => available.includes(c));
  state.countries = wanted.length ? wanted : available.slice(0, 3);
  if (q.has("first")) state.first = q.get("first").split("-").filter((id) => data.roles.has(id));
}

function address() {
  const q = new URLSearchParams({ view, area: state.area, growth: Math.round(state.growth * 100), in: state.countries.join("-"), months: state.months, budget: state.budget });
  const first = state.first.filter((id) => data.roles.has(id));
  if (first.length) q.set("first", first.join("-"));
  return `#${q}`;
}

// Country names as they read inside a sentence
const inText = (code) => (["US", "GB", "NL", "AE"].includes(code) ? "the " : "") + data.countries.get(code).name;

function listNames(names) {
  return names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

const where = () => (state.countries.length > 3 ? count(state.countries.length, "country", "countries") : listNames(state.countries.map(inText)));

// ---- Screens ----

function go(next) {
  view = next;
  history.pushState(null, "", address());
  render();
  scrollTo(0, 0);
  $(`view-${view}`).querySelector("h1").focus({ preventScroll: true });
}

// Charts measure their width, so only the screen in view is drawn
function render() {
  for (const name of VIEWS) $(`view-${name}`).hidden = name !== view;
  for (const link of document.querySelectorAll(".rail a")) {
    if (link.dataset.view === view) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  $("change").hidden = view === "scenario";
  $("tip").hidden = true;
  $("summary").replaceChildren(
    el("b", {}, `${areaName()} +${Math.round(state.growth * 100)}%`),
    ` in ${where()} within ${count(state.months, "month")}, budget ${euros(state.budget)}`);
  if (view === "overview") drawOverview();
  if (view === "compare") drawCompare();
  if (view === "plan") drawPlan();
  if (view === "role" && found) drawMatch();
  if (view === "scenario") drawPreview();
}

function update(typingIn) {
  plan = makePlan(data, state, assumptions);
  showAll = false;
  showScenario(typingIn);
  history.replaceState(null, "", address());
  render();
}

// ---- Overview ----

function drawOverview() {
  const { gaps, strategies: { mix, hire } } = plan;
  const none = !gaps.gap;
  for (const id of ["coverage", "recommend", "why-box"]) $(id).hidden = none;
  if (none) {
    $("headline").textContent = "You already have the people you need.";
    $("reason").textContent = "Raise the growth, choose more countries or allow more time to see a shortfall.";
    return;
  }
  $("headline").textContent = `${areaName()} needs ${count(gaps.gap, "more person", "more people")}. Your budget covers ${mix.open ? mix.filled : "all of them"}.`;

  const most = mix.curve.at(-1);
  $("reason").textContent = !mix.open
    ? `It would cost ${euros(mix.cost)} of your ${euros(state.budget)}.`
    : most.filled >= gaps.gap
      ? `Covering all ${gaps.gap} would take about ${euros(Math.round(most.cost / 10000) * 10000)}.`
      : `Even with more money, only ${most.filled} can be ready within ${count(state.months, "month")}.`;

  // One square for every person needed
  const units = $("units");
  units.classList.toggle("many", gaps.gap > 150);
  const kinds = Object.keys(ROUTES);
  units.replaceChildren(
    ...kinds.flatMap((kind) => Array.from({ length: mix[kind] }, () => el("i", { style: `background:${ROUTES[kind].color}` }))),
    ...Array.from({ length: mix.open }, () => el("i.open-fill")));
  const key = [...kinds.map((kind) => [mix[kind], ROUTES[kind].label, el("i", { style: `background:${ROUTES[kind].color}` })]),
    [mix.open, "still open", el("i.open-fill")]].filter(([n]) => n);
  units.setAttribute("aria-label", `${gaps.gap} people needed: ${key.map(([n, label]) => `${n} ${label}`).join(", ")}.`);
  $("legend").replaceChildren(...key.map(([n, label, swatch]) => el("span", {}, swatch, el("b", {}, n), label)));

  $("recommend").hidden = !mix.filled;
  $("recommend-title").textContent = `Recommended: ${listNames([mix.move && "internal moves", mix.retrain && "retraining", mix.hire && "hiring"].filter(Boolean))}`;
  const more = mix.filled - hire.filled;
  const versus = more > 0 ? [count(more, "more role"), "compared with hiring alone"]
    : hire.cost > mix.cost ? [`${euros(hire.cost - mix.cost)} less`, "compared with hiring alone"]
    : null;
  const facts = [
    ["Cost", euros(mix.cost)],
    [`All ${mix.filled} ready within`, count(mix.readyIn, "month")],
    mix.kept && ["At-risk people redeployed", count(mix.kept, "person", "people")],
    versus && [versus[1], versus[0]],
  ].filter(Boolean);
  $("facts").replaceChildren(...facts.map(([name, value]) => el("div", {}, el("dt", {}, name[0].toUpperCase() + name.slice(1)), el("dd", {}, value))));

  const parts = [["Growth", gaps.growth], ["Replacing people who leave", gaps.leavers], ["Replacing retirements", gaps.retirements]];
  const largest = Math.max(...parts.map(([, n]) => n), 1);
  $("why").replaceChildren(...parts.map(([name, n]) => el("div.why-row", {},
    el("span", {}, name), el("i", { style: `width:${(100 * n) / largest}%` }), el("span", {}, n))));
}

// ---- Compare ----

// How many of the roles that can't wait are needed, and filled by a strategy
function urgent(strategy) {
  const isFirst = (row) => state.first.includes(row.role.id);
  return {
    needed: plan.gaps.rows.filter(isFirst).reduce((sum, r) => sum + r.gap, 0),
    filled: strategy.steps.filter((s) => isFirst(s.demand)).reduce((sum, s) => sum + s.people, 0),
  };
}

function choose(key) {
  chosen = key;
  showAll = false;
}

function drawCompare() {
  const { gaps, strategies: { mix, hire, retrain } } = plan;
  const gap = gaps.gap || 1;
  $("verdict").textContent = !gaps.gap ? "There is nothing to fill in this scenario."
    : !mix.filled ? "No approach can fill a role with this time and budget."
    : mix.filled > Math.max(hire.filled, retrain.filled) ? `Combining them covers the most: ${mix.filled} of ${gaps.gap} roles.`
    : urgent(mix).needed ? "The combined plan puts your urgent roles first, even if another approach covers more people."
    : mix.filled === hire.filled ? "Combining them adds nothing here: hiring alone does as well."
    : "Combining them adds nothing here: retraining alone does as well.";

  const focused = document.activeElement?.name === "way";
  $("ways").replaceChildren(...WAYS.map((key) => {
    const s = plan.strategies[key];
    const radio = el("input", { type: "radio", name: "way", value: key, onchange: () => choose(key) });
    radio.checked = key === chosen;
    const { needed, filled } = urgent(s);
    const rows = [
      ["Cost", euros(s.cost)],
      ["All ready within", s.filled ? count(s.readyIn, "month") : "No one"],
      ["At-risk people redeployed", count(s.kept, "person", "people")],
      needed && ["Urgent roles covered", `${filled} of ${needed}`],
    ].filter(Boolean);
    return el("label.way", {},
      el("span.name", {}, radio, s.name),
      el("span.big", {}, s.filled, el("small", {}, ` of ${gaps.gap} covered`)),
      el("span.stack", { "aria-hidden": "true" },
        Object.keys(ROUTES).filter((kind) => s[kind]).map((kind) => el("i", { style: `width:${(100 * s[kind]) / gap}%;background:${ROUTES[kind].color}` })),
        s.open ? el("i.open-fill", { style: `width:${(100 * s.open) / gap}%` }) : null),
      el("dl", {}, rows.map(([name, value]) => el("div", {}, el("dt", {}, name), el("dd", {}, value)))));
  }));
  if (focused) $("ways").querySelector("input:checked").focus();

  drawCurve($("curve"), plan, (budget) => { state.budget = budget; update(); });
  if ($("drivers").open) drawDrivers();
}

function drawDrivers() {
  const useCost = plan.strategies.mix.open === 0;
  $("tests-note").textContent = `How ${useCost ? "the cost" : "the number of open roles"} changes in the combined plan if one assumption is off by 25%.`;
  drawTests($("tests"), testAssumptions(data, state, assumptions), useCost);
}

// ---- Plan ----

function drawPlan() {
  const focused = document.activeElement?.name === "way-plan";
  $("switch").replaceChildren(...WAYS.map((key) => {
    const radio = el("input", { type: "radio", name: "way-plan", value: key, onchange: () => { choose(key); drawPlan(); } });
    radio.checked = key === chosen;
    return el("label", {}, radio, STRATEGIES[key].name);
  }));
  if (focused) $("switch").querySelector("input:checked").focus();

  drawFirst();
  const strategy = plan.strategies[chosen];
  $("flow-note").textContent = !plan.gaps.gap ? "There is nothing to fill."
    : strategy.open ? `${strategy.filled} covered, ${strategy.open} still open. Hatched parts are open roles.`
    : "Every role is covered.";
  drawFlow($("flow"), plan, strategy, data);
  drawSteps(strategy);
  drawGaps();
}

// Roles that can't wait. Without a choice, the plan starts with the cheapest roles.
function drawFirst() {
  const roles = new Map();
  for (const r of plan.gaps.rows) if (r.gap) roles.set(r.role.id, r.role.name);
  const focused = document.activeElement?.dataset?.first;
  $("first").hidden = roles.size < 2;
  $("first-roles").replaceChildren(...[...roles].map(([id, name]) => {
    const on = state.first.includes(id);
    return el("button", { type: "button", "aria-pressed": String(on), "data-first": id, onclick: () => {
      state.first = on ? state.first.filter((x) => x !== id) : [...state.first, id];
      update();
    } }, name);
  }));
  if (focused) $("first-roles").querySelector(`[data-first="${focused}"]`)?.focus();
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
        el("li", {}, el("span", {}, "Until fully productive"), el("span", {}, months(step.months))))),
      el("p.why-note", {}, `Recruiters in ${inText(country.id)} can bring in about ${count(country.hiresPerMonth, "person", "people")} a month for this plan.`));
  }
  const skills = [...step.fit.skills].sort((a, b) => b.share - a.share).map((s) => {
    const note = s.share >= 0.99 ? "has it" : s.via === s.skill ? "needs a higher level" : s.share > 0 ? `related: ${skillName(s.via)}` : "new";
    return el("li", {}, el("span", {}, skillName(s.skill)), el("span", {}, note));
  });
  const replacement = step.replaced
    ? `${step.replaced === step.people ? "Their" : `For ${step.replaced} of them, the`} current team still needs the role, so hiring a replacement is included.`
    : "Their current work is ending, so nobody has to be replaced.";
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
    el("p.why-note", {}, `${replacement} Ready after ${months(step.months)}, including two months to hand over the old job.`));
}

function drawSteps(strategy) {
  const box = $("steps");
  if (!strategy.steps.length) {
    box.replaceChildren(el("p.empty", {}, plan.gaps.gap ? "No role can be filled this way. Try more time, more budget or another approach." : "There is nothing to fill."));
    return;
  }
  const steps = showAll ? strategy.steps : strategy.steps.slice(0, FIRST_STEPS);
  const rows = steps.map((s) => {
    const to = data.countries.get(s.demand.country).name;
    const from = s.kind === "hire"
      ? [`New ${s.people === 1 ? "hire" : "hires"}`, el("small", {}, "from outside")]
      : [data.roles.get(s.team.role).name, el("small", {}, `${s.team.siteName}, ${data.countries.get(s.team.country).name}`)];
    const details = el("details.step", {}, el("summary", {},
      el("span.n", {}, el("i", { style: `background:${ROUTES[s.kind].color}` }), s.people),
      el("span", {}, from),
      el("span.to", {}, s.demand.role.name, el("small", {}, `${ROUTES[s.kind].name}, ${to}`)),
      el("span.num-col", {}, euros(s.total)),
      el("span.num-col.ready", {}, `${Math.ceil(s.months - 1e-9)} months`)));
    details.addEventListener("toggle", () => { if (details.open && details.children.length === 1) details.append(explain(s)); });
    return details;
  });
  const rest = strategy.steps.length - steps.length;
  box.replaceChildren(
    el("div.steps-head", { "aria-hidden": "true" }, el("span", {}, "People"), el("span", {}, "From"), el("span", {}, "To"), el("span.num-col", {}, "Cost"), el("span.num-col", {}, "Ready in")),
    ...rows,
    ...(rest ? [el("button.quiet", { type: "button", onclick: () => { showAll = true; drawSteps(strategy); box.querySelectorAll("summary")[FIRST_STEPS].focus(); } }, `Show ${count(rest, "more step")}`)] : []));
}

function drawGaps() {
  const { gaps } = plan;
  const one = (n) => (Math.round(n * 10) / 10).toLocaleString("en-GB");
  $("gaps").replaceChildren(el("table", {},
    el("thead", {}, el("tr", {}, ["Role", "Country", "Today", "Growth", "Leavers", "Retirements", "Roles needed"].map((h) => el("th", { scope: "col" }, h)))),
    el("tbody", {}, gaps.rows.map((r) => el("tr", {}, [r.role.name, data.countries.get(r.country).name, r.today, one(r.growth), one(r.leavers), one(r.retirements), r.gap].map((v) => el("td", {}, v))))),
    el("tfoot", {}, el("tr", {}, ["Total", "", gaps.today, gaps.growth, gaps.leavers, gaps.retirements, gaps.gap].map((v) => el("td", {}, v))))));
}

// ---- Scenario ----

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
  set("growth", Math.round(state.growth * 100));
  set("growth-slider", Math.round(state.growth * 100));
  set("months", state.months);
  set("months-slider", state.months);
  set("budget", state.budget.toLocaleString("en-GB"));
  set("budget-slider", state.budget);
  for (const radio of $("areas").querySelectorAll("input")) radio.checked = radio.value === state.area;
  for (const box of $("countries").querySelectorAll("input")) box.checked = state.countries.includes(box.value);
}

function connectScenario() {
  $("areas").append(...data.areas.map((a) => el("label", {}, el("input", { type: "radio", name: "area", value: a.id, onchange: () => {
    state.area = a.id;
    const available = countriesOf(state.area).map(([code]) => code);
    const kept = state.countries.filter((c) => available.includes(c));
    state.countries = kept.length ? kept : available.slice(0, 3);
    drawCountries();
    update();
  } }), a.name)));
  drawCountries();
  $("all-countries").addEventListener("click", () => {
    state.countries = countriesOf(state.area).map(([code]) => code);
    update();
  });
  $("scenario").addEventListener("submit", (e) => e.preventDefault());
  const connect = (id, low, high, apply) => {
    for (const field of [id, `${id}-slider`]) {
      $(field).addEventListener("input", (e) => {
        const typed = e.target.value.replace(/[^\d]/g, "");
        if (typed === "") return;
        apply(clamp(+typed, low, high));
        update(field);
      });
      // Leaving the field shows the value actually used
      $(field).addEventListener("change", () => showScenario());
    }
  };
  connect("growth", 0, 50, (n) => (state.growth = n / 100));
  connect("months", 3, 36, (n) => (state.months = n));
  connect("budget", 0, 20000000, (n) => (state.budget = n));
}

function drawPreview() {
  const { gaps, strategies: { mix } } = plan;
  $("preview").textContent = gaps.gap
    ? `${count(gaps.gap, "person", "people")} needed, ${mix.filled} covered for ${euros(mix.cost)}.`
    : "Nobody extra is needed.";
}

function drawAssumptions() {
  $("assumptions").replaceChildren(...Object.entries(ASSUMPTION_FIELDS).map(([key, [name, unit, scale, min, max, step]]) => {
    const input = el("input", { type: "number", min, max, step, id: `a-${key}`, value: +(assumptions[key] * scale).toFixed(2) });
    input.addEventListener("input", () => {
      if (input.value === "" || !Number.isFinite(+input.value)) return;
      assumptions[key] = clamp(+input.value, min, max) / scale;
      update();
    });
    input.addEventListener("change", () => (input.value = +(assumptions[key] * scale).toFixed(2)));
    return el("label", {}, el("span", {}, name), el("span", {}, input, el("i", {}, unit)));
  }));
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
    try {
      const vectors = await embed(phrases(text), (share) => (status.textContent = `Loading the AI model, ${Math.round(share * 100)}%`));
      const skills = matcher.skillsIn(text, vectors);
      const name = Object.keys(EXAMPLES).find((k) => EXAMPLES[k] === text) ?? "New role";
      found = { name, skills: Object.fromEntries(skills.map((s) => [s.skill, s.level])) };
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
    .slice(0, 5);
}

function drawMatch(focusOn) {
  const box = $("match");
  const ids = Object.keys(found.skills);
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
      el("ul.chips", {}, ids.map((id) => el("li", {}, skillName(id),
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
    ids.length ? el("form.add-role", { onsubmit: (e) => { e.preventDefault(); addRole(jobs, +people.value, country.value); } },
      el("label", {}, "Role name", name), el("label", {}, "People", people), el("label", {}, "Country", country),
      el("button", { type: "submit" }, "Add to the plan")) : "",
    state.extra.length ? el("div.add-role", {}, state.extra.map((x, i) => el("div.added", {},
      `${x.count} × ${x.role.name} in ${inText(x.country)} ${x.count === 1 ? "is" : "are"} in the plan.`,
      el("button.quiet", { type: "button", onclick: () => { state.extra.splice(i, 1); update(); $("add-skill").focus(); } }, "Remove")))) : "");
  if (focusOn) $(focusOn)?.focus();
}

function addRole(jobs, people, country) {
  // Pay and hiring time are taken from the closest existing jobs
  const nearest = jobs.slice(0, 3);
  const weight = nearest.reduce((sum, j) => sum + j.fit.share, 0);
  const average = (key) => nearest.reduce((sum, j) => sum + j.role[key] * j.fit.share, 0) / weight;
  const role = {
    id: `described-${Date.now()}`, name: found.name.trim() || "New role", area: null,
    pay: Math.round(average("pay") / 1000) * 1000, hireMonths: Math.round(average("hireMonths")), skills: { ...found.skills },
  };
  state.extra.push({ role, country, count: clamp(Math.round(people) || 1, 1, 50) });
  plan = makePlan(data, state, assumptions);
  go("overview");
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

  readAddress();
  connectScenario();
  connectDescribe();
  drawAssumptions();
  $("reset").addEventListener("click", () => { assumptions = { ...ASSUMPTIONS }; drawAssumptions(); update(); });
  $("drivers").addEventListener("toggle", () => { if ($("drivers").open) drawDrivers(); });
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
  let width = innerWidth;
  addEventListener("resize", () => { if (innerWidth !== width) { width = innerWidth; render(); } });
  update();
}

start().catch((error) => {
  console.error(error);
  $("headline").textContent = "The data could not be loaded.";
  $("reason").textContent = "Open the app through a web server, not by double-clicking the file. The README shows how.";
});
