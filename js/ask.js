// Questions about the plan. The language model only finds out which kind of
// question it is. Every answer is calculated from the plan.
import { count, euros } from "./charts.js";
import { makePlan } from "./engine.js";
import { readScenario } from "./scenario.js";
import { similarity, words } from "./skills.js";

// Kinds of question, each with a few ways to ask it
export const KINDS = {
  open: ["Which roles are still open?", "What jobs could not be filled?", "Which positions remain vacant?", "Where do we still have gaps after the plan?", "What is still missing at the end?", "Who are we still looking for?", "List the unfilled jobs"],
  why: ["Why are these roles not filled?", "Why can't we fill all the roles?", "What stops us from filling the rest?", "Why does this job stay empty?", "What is holding us back?", "What is stopping us?", "What is the obstacle?", "Why did this role get nobody?"],
  who: ["Who fills this role?", "Where do the new people come from?", "Which employees move or retrain into this job?", "How do we fill this position?", "How many people do we hire?", "Who is being retrained?", "Which teams do the people for this role come from?", "Where do these roles come from?", "Who gets this job?"],
  cost: ["How much does the plan cost?", "What do we spend on this role?", "What is the total price?", "How expensive is it?", "What is the bill?", "How much money goes into this role?", "What does one person cost?", "How much of the budget is used?"],
  all: ["How much money do we need to fill every role?", "What budget would fill all the positions?", "What would it cost to close the whole gap?", "How much more money do we need?", "What would we have to pay to fill all of them?", "How big must the budget be?"],
  dearest: ["Which role is the most expensive?", "Where does most of the money go?", "What costs the most?", "What is the priciest job?", "Where is most of the budget spent?", "What is the biggest expense?"],
  ready: ["When will everyone be ready?", "How long does the plan take?", "When can the new people start working fully?", "How soon is this role filled?", "How many months until we are done?", "When is the plan finished?"],
  compare: ["What happens if we only hire?", "Is it better to hire or to retrain?", "What if we only retrain our own people?", "Why is the combined option better?", "Compare the options", "Is hiring alone enough?", "Is retraining cheaper than hiring?", "Which option is best?"],
  saved: ["How many jobs are saved?", "How many people whose work is ending get a new role?", "Can we avoid layoffs?", "Who loses their job?", "Can redundancies be avoided?", "How many employees can stay?", "Do we have to let people go?"],
  short: ["Why are people missing?", "How many people are we short?", "How many of this role are missing?", "How many people will leave or retire?", "What causes the shortage?", "Which job has the biggest shortage?", "How many people do we need?", "How many resign?"],
};
const LEAST = 0.45;
const LEAST_NAMED = 0.35; // a job or country in the question already ties it to the plan
const CHANGE = /\b(if|with|without|suppose|instead|what about|how about|only had|had|more|less|another|extra|except|by 20\d\d|can we|could we|would)\b/i;

// "Robotics technician" inside a sentence, but "CNC machinist" stays as it is
const small = (name) => (/^[A-Z][a-z]/.test(name) ? name[0].toLowerCase() + name.slice(1) : name);
const plural = (n, role) => count(n, small(role.name));

// Names distract the model from the kind of question, so a job becomes "role" and a country is left out
function plain(text, job, countries, data) {
  const name = job ? words(job.name) : new Set();
  let out = text;
  for (const id of countries ?? []) out = out.replace(new RegExp(`\\b(in|for|from) (the )?${data.countries.get(id).name}\\b`, "i"), "");
  let said = false;
  return out.split(/\s+/).flatMap((w) => {
    const [stem] = words(w);
    if (!stem || !(name.has(stem) || (job && /^(devs?|techs?)\W*$/i.test(w)))) return [w];
    if (said) return [];
    said = true;
    return [/s\W*$/.test(text.match(new RegExp(`${[...name].at(-1)}\\w*`, "i"))?.[0] ?? "") ? "roles" : "role"];
  }).join(" ");
}

// A job named in the question: the one sharing most of its name, if there is no tie
export function jobIn(text, roles) {
  const asked = words(text.replace(/\bdevs?\b/gi, "developer").replace(/\btechs?\b/gi, "technician"));
  const scored = roles.map((role) => {
    const name = [...words(role.name)];
    return { role, share: name.filter((w) => asked.has(w)).length / name.length };
  }).sort((a, b) => b.share - a.share);
  if (!scored.length || scored[0].share < 0.5 || scored[1]?.share === scored[0].share) return null;
  return scored[0].role;
}

let examples; // the ways to ask, as vectors

export async function kindOf(text, embed, onProgress, least = LEAST) {
  const list = Object.entries(KINDS).flatMap(([kind, ways]) => ways.map((way) => [kind, way]));
  examples ??= await embed(list.map(([, way]) => way), onProgress);
  const [asked] = await embed([text], onProgress);
  // The two closest examples of each kind decide, so one odd match does not
  const scores = Object.keys(KINDS).map((kind) => {
    const [first, second] = list.map(([k], i) => (k === kind ? similarity(asked, examples[i]) : -1)).sort((a, b) => b - a);
    return { kind, first, score: (2 * first + second) / 3 };
  }).sort((a, b) => b.score - a.score);
  return scores[0].first >= least ? scores[0].kind : null;
}

// What a question asks for: a change to the scenario, or a kind of question with the job and countries it names
export async function understand(text, { data, state, plan, embed, onProgress, now }) {
  const read = readScenario(text, { countries: [...data.countries.values()], state, now }).found;
  const jobs = [...new Map(plan.gaps.rows.map((r) => [r.role.id, r.role])).values()];
  const job = jobIn(text, jobs);
  const from = job ? null : jobIn(text, [...data.roles.values()].filter((r) => !jobs.includes(r)));
  const changes = (key) => read[key] !== undefined && read[key] !== state[key];
  const numbers = ["growth", "months", "budget"].some(changes);
  const place = changes("countries") && [...read.countries].sort().join() !== [...state.countries].sort().join();
  if (numbers || (!job && !from && CHANGE.test(text) && (place || changes("area")))) return { kind: "change", read };
  const countries = read.named?.length ? read.named : null;
  const named = job || from || countries;
  return { kind: await kindOf(plain(text, job ?? from, countries, data), embed, onProgress, named ? LEAST_NAMED : LEAST), job, from, countries };
}

// ---- Answers ----

const LIMIT = 20000000;

export function answer(asked, ctx) {
  const { data, state, plan, chosen, assumptions, settle, limit, inText, listNames, areaName } = ctx;
  const s = plan.strategies[chosen], { gaps } = plan;
  const { job, from, countries } = asked;
  // About a job that is not being filled, the plan only knows where its people go
  const kind = asked.kind && from && !["cost", "ready"].includes(asked.kind) ? "who" : asked.kind;
  if (kind === "change") return change(asked.read, ctx);

  const inside = (country) => !countries || countries.includes(country);
  const steps = s.steps.filter((x) => (!job || x.demand.role.id === job.id) && (!from || x.team?.role === from.id) && inside(x.demand.country));
  const rows = gaps.rows.filter((r) => r.gap && (!job || r.role.id === job.id) && inside(r.country));
  const sum = (list, key) => list.reduce((total, x) => total + x[key], 0);
  const gap = sum(rows, "gap"), filled = sum(steps, "people"), cost = sum(steps, "total");
  const there = countries ? ` in ${listNames(countries.map(inText))}` : "";
  const what = job ? `${small(job.name)} ` : "";
  const roles = (n) => (job ? plural(n, job) : count(n, "role"));

  if (!kind) return null;
  if (!gaps.gap) return "Nobody is missing in this scenario, so there is nothing to fill.";
  if (countries && !gaps.rows.some((r) => inside(r.country))) return `This plan does not cover ${listNames(countries.map(inText))}. Add ${countries.length === 1 ? "it" : "them"} to the scenario first.`;

  if (kind === "open") {
    if (gap === filled) return `None. All ${roles(gap)}${there} are filled.`;
    if (job) return `${gap - filled} of ${roles(gap)}${there} stay open.`;
    const open = new Map();
    for (const r of rows) open.set(r.role.id, { role: r.role, n: (open.get(r.role.id)?.n ?? 0) + r.gap });
    for (const x of steps) open.get(x.demand.role.id).n -= x.people;
    return `${count(gap - filled, "role")}${there}: ${listNames([...open.values()].filter((o) => o.n).sort((a, b) => b.n - a.n).map((o) => plural(o.n, o.role)))}.`;
  }

  if (kind === "why") {
    if (gap === filled) return `All ${roles(gap)}${there} are filled.`;
    if (!job && !countries) return `${count(s.open, "role")} ${s.open === 1 ? "stays" : "stay"} open. ${limit(s)}`;
    // Would more money fill them?
    const rich = makePlan(data, { ...state, budget: LIMIT }, assumptions).strategies[chosen].steps
      .filter((x) => (!job || x.demand.role.id === job.id) && inside(x.demand.country));
    const most = sum(rich, "people");
    const start = `${filled ? `${gap - filled} of` : "All"} ${roles(gap)}${there} stay open.`;
    if (most <= filled) return `${start} More money would not help: there is not enough time, hiring capacity or people with close skills.`;
    const cheapest = Math.min(...rich.filter((x) => x.people).map((x) => x.total / x.people));
    return `${start} The budget went to roles that cost less to fill. ${job ? `A ${small(job.name)} costs at least ${euros(Math.round(cheapest))}.` : ""}${job && !state.first.includes(job.id) ? " Mark the role as urgent to fill it first." : ""}`;
  }

  if (kind === "who") {
    if (!steps.length) return from ? `Nobody from ${small(from.name)} teams moves in this plan.` : `Nobody yet. ${roles(gap)}${there} ${gap === 1 ? "stays" : "stay"} open.`;
    const groups = new Map();
    for (const x of steps) {
      const key = `${x.kind}|${x.team?.role ?? ""}|${from ? x.demand.role.id : ""}`;
      groups.set(key, { ...x, n: (groups.get(key)?.n ?? 0) + x.people });
    }
    const list = [...groups.values()].sort((a, b) => b.n - a.n).map((x) =>
      from ? `${x.n} become ${x.n === 1 ? small(x.demand.role.name) : `${small(x.demand.role.name)}s`}`
      : x.kind === "hire" ? count(x.n, "new hire")
      : `${plural(x.n, data.roles.get(x.team.role))} ${x.kind === "move" ? "moving" : "retraining"}`);
    if (from) return `${plural(filled, from)} change role: ${listNames(list)}.`;
    return `${filled} of ${roles(gap)}${there}: ${listNames(list.length > 6 ? [...list.slice(0, 5), `${count(list.length - 5, "smaller group")}`] : list)}.`;
  }

  if (kind === "cost") {
    if (!steps.length) return `Nothing, because no ${what}role${there} is filled in this plan.`;
    return `${euros(cost)} for ${count(filled, `${what}role`)}${there}, about ${euros(Math.round(cost / filled))} each.${job || from || countries ? ` The whole plan costs ${euros(s.cost)}.` : ` The budget is ${euros(state.budget)}.`}`;
  }

  if (kind === "all") {
    const top = s.curve.at(-1);
    if (top.filled <= s.filled) return `More money would not help. ${top.filled} of ${count(gaps.gap, "role")} is the most this option can fill, because time and people run out.`;
    const about = euros(Math.ceil(top.cost / 10000) * 10000);
    return top.filled === gaps.gap ? `About ${about} would fill all ${count(gaps.gap, "role")}. Now the budget is ${euros(state.budget)}.`
      : `Not all can be filled. ${top.filled} of ${count(gaps.gap, "role")} is the most, for about ${about}. After that, time and people run out.`;
  }

  if (kind === "dearest") {
    const by = new Map();
    for (const x of steps) {
      const g = by.get(x.demand.role.id) ?? { role: x.demand.role, people: 0, cost: 0 };
      g.people += x.people;
      g.cost += x.total;
      by.set(x.demand.role.id, g);
    }
    const [first] = [...by.values()].sort((a, b) => b.cost - a.cost);
    if (!first) return "Nothing is spent, because no role is filled.";
    return `Most of the money goes to ${small(first.role.name)}s: ${euros(first.cost)} for ${count(first.people, "person", "people")}, ${Math.round((100 * first.cost) / cost)}% of the total.`;
  }

  if (kind === "ready") {
    if (!steps.length) return `No ${what}role${there} is filled in this plan.`;
    const last = Math.ceil(Math.max(...steps.map((x) => x.months)) - 1e-9), first = Math.ceil(Math.min(...steps.map((x) => x.months)) - 1e-9);
    return `The first are ready after ${count(first, "month")}, the last after ${count(last, "month")}.${filled < gap ? ` ${count(gap - filled, `${what}role`)}${there} ${gap - filled === 1 ? "stays" : "stay"} open.` : ""}`;
  }

  if (kind === "compare") {
    const { mix, hire, retrain } = plan.strategies;
    const line = (x) => `${x.name} fills ${x.filled} for ${euros(x.cost)}`;
    return `${line(mix)}. ${line(hire)}. ${line(retrain)}. The combined plan gives ${count(mix.kept, "person", "people")} whose work is ending a new role.`;
  }

  if (kind === "saved") return `${count(s.kept, "person", "people")} whose work is ending ${s.kept === 1 ? "gets" : "get"} a new role in this plan.${chosen !== "mix" && plan.strategies.mix.kept > s.kept ? ` The combined option would save ${plan.strategies.mix.kept}.` : ""}`;

  if (kind === "short") {
    if (job || countries) return `${roles(gap)}${there} ${gap === 1 ? "is" : "are"} missing.`;
    const by = new Map();
    for (const r of rows) by.set(r.role, (by.get(r.role) ?? 0) + r.gap);
    const [top, n] = [...by].sort((a, b) => b[1] - a[1])[0];
    return `${areaName()} is ${count(gaps.gap, "person", "people")} short: ${gaps.growth} from growth, ${gaps.leavers} from people leaving and ${gaps.retirements} from retirement. The biggest gap is ${plural(n, top)}.`;
  }
  return null;
}

// "What if": the same planner with the changed scenario, next to today's result
function change(read, { data, state, plan, chosen, assumptions, settle, inText, listNames }) {
  const { next, notes } = settle(read);
  const scenario = { ...state, ...next };
  const now = plan.strategies[chosen];
  const then = makePlan(data, scenario, assumptions);
  const s = then.strategies[chosen];
  const parts = [];
  if (scenario.area !== state.area) parts.push(data.areas.find((a) => a.id === scenario.area).name);
  if (scenario.growth !== state.growth) parts.push(`${Math.round(scenario.growth * 100)}% growth`);
  if (scenario.months !== state.months) parts.push(count(scenario.months, "month"));
  if (scenario.budget !== state.budget) parts.push(euros(scenario.budget));
  const places = [...scenario.countries].sort().join() !== [...state.countries].sort().join();
  if (places) parts.push(scenario.countries.length > 3 ? count(scenario.countries.length, "country", "countries") : listNames(scenario.countries.map(inText)));
  if (!parts.length) return [...notes, "That is already the scenario."].join(" ");
  const short = then.gaps.gap === plan.gaps.gap ? `${then.gaps.gap} would still be missing` : `${then.gaps.gap} would be missing instead of ${plan.gaps.gap}`;
  const fills = s.filled === now.filled ? `the plan would still fill ${s.filled}` : `the plan would fill ${s.filled} instead of ${now.filled}`;
  return {
    text: `With ${listNames(parts)}, ${short} and ${fills}${s.filled ? `, for ${euros(s.cost)} in ${count(s.readyIn, "month")}` : ""}.${notes.length ? ` ${notes.join(" ")}` : ""}`,
    next,
  };
}
