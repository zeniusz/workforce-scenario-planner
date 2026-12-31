// Planning engine. Pure functions, no page access, so tests can run it in Node.
//
//   findGaps    how many people are missing, by role and country
//   buildRoutes every allowed way to fill those roles, with cost and time
//   solve       the lowest-cost way to fill 1, 2, 3 ... roles (minimum-cost flow)
//   makePlan    all of the above for one scenario

export const ASSUMPTIONS = {
  hireFee: 0.2, // recruiting cost, share of yearly pay
  onboarding: 4000, // euros per new hire
  rampMonths: 3, // months until a new hire is fully productive, at half output
  coursePerMonth: 900, // euros of training per person and month
  studyShare: 0.2, // share of working time spent learning
  monthsPerLevel: 1, // months to learn one skill level
  moveInCountry: 6000, // euros to change site within a country
  moveInRegion: 18000, // euros to change country within a region
  moveWorld: 35000, // euros to change region
  takeUp: 0.6, // share of people whose work is ending who accept a new role
  releaseCap: 0.1, // largest share of any other team that may leave it
  leavers: 1, // multiplier on the yearly leaver and retirement rates
};

// Yearly rates by time in the company, and for people close to retirement
export const LEAVER_RATES = { under2: 0.13, from2To5: 0.08, over5: 0.035, retirement: 0.22 };

const MIN_FIT = 0.5; // below this, retraining is not offered
const MOVE_FIT = 0.8; // from here on it counts as a move, not a retraining
const MIN_PAY = 0.9; // nobody is offered a job paying over 10% less
const MAX_PAY = 1.5; // or a jump of more than half their pay

export const STRATEGIES = {
  hire: { name: "Hiring only", routes: ["hire"] },
  retrain: { name: "Retraining only", routes: ["retrain"] },
  mix: { name: "Combined", routes: ["hire", "retrain", "move"] },
};

const left = (rate, months) => 1 - (1 - Math.min(0.95, rate)) ** (months / 12);

// Round a list so the parts are whole numbers that add up to the rounded total
export function roundTogether(values) {
  const parts = values.map(Math.floor);
  const missing = Math.round(values.reduce((a, b) => a + b, 0)) - parts.reduce((a, b) => a + b, 0);
  values
    .map((v, i) => [v - Math.floor(v), i])
    .sort((a, b) => b[0] - a[0] || a[1] - b[1])
    .slice(0, missing)
    .forEach(([, i]) => parts[i]++);
  return parts;
}

export function prepare(catalogue, teamFile, matcher) {
  const roles = new Map(catalogue.roles.map((r) => [r.id, r]));
  const countries = new Map(catalogue.countries.map((c) => [c.id, c]));
  const teams = teamFile.teams.map(([site, role, people, under2, from2To5, over5, nearRetirement, endingPerYear], id) => ({
    id, site, role, people, under2, from2To5, over5, nearRetirement, endingPerYear,
    siteName: teamFile.sites[site].name,
    country: teamFile.sites[site].country,
  }));
  const fits = new Map();
  const fit = (from, to) => {
    const key = `${from.id}>${to.id}`;
    if (!fits.has(key)) fits.set(key, matcher.fit(from.skills, to.skills));
    return fits.get(key);
  };
  return { roles, countries, teams, fit, areas: catalogue.areas, skills: new Map(catalogue.skills.map((s) => [s.id, s])) };
}

export function findGaps(data, scenario, assumptions) {
  const rows = new Map();
  for (const team of data.teams) {
    const role = data.roles.get(team.role);
    if (role.area !== scenario.area || !scenario.countries.includes(team.country)) continue;
    const key = `${team.role}|${team.country}`;
    if (!rows.has(key)) rows.set(key, { role, country: team.country, today: 0, growth: 0, leavers: 0, retirements: 0, sites: new Set() });
    const row = rows.get(key);
    const m = assumptions.leavers;
    row.today += team.people;
    row.growth += team.people * scenario.growth;
    row.leavers +=
      team.under2 * left(LEAVER_RATES.under2 * m, scenario.months) +
      team.from2To5 * left(LEAVER_RATES.from2To5 * m, scenario.months) +
      (team.over5 - team.nearRetirement) * left(LEAVER_RATES.over5 * m, scenario.months);
    row.retirements += team.nearRetirement * left(LEAVER_RATES.retirement * m, scenario.months);
    row.sites.add(team.site);
  }
  const list = [...rows.values()];
  const whole = roundTogether(list.map((r) => r.growth + r.leavers + r.retirements));
  list.forEach((r, i) => (r.gap = whole[i]));
  for (const extra of scenario.extra ?? []) {
    list.push({ role: extra.role, country: extra.country, today: 0, growth: extra.count, leavers: 0, retirements: 0, gap: extra.count, sites: new Set(), extra: true });
  }
  const sum = (key) => list.reduce((a, r) => a + r[key], 0);
  const [growth, leavers, retirements] = roundTogether([sum("growth"), sum("leavers"), sum("retirements")]);
  return { rows: list, today: sum("today"), gap: sum("gap"), growth, leavers, retirements };
}

export function hireRoute(role, country, a) {
  const pay = role.pay * country.payIndex;
  const parts = {
    recruiting: Math.round(a.hireFee * pay),
    onboarding: Math.round(a.onboarding),
    gettingUpToSpeed: Math.round((a.rampMonths * pay) / 12 / 2),
  };
  return { kind: "hire", parts, cost: parts.recruiting + parts.onboarding + parts.gettingUpToSpeed, months: role.hireMonths + a.rampMonths };
}

export function internalRoute(data, team, row, a) {
  const from = data.roles.get(team.role);
  const to = row.role;
  if (to.pay < from.pay * MIN_PAY || to.pay > from.pay * MAX_PAY) return null;
  const fit = data.fit(from, to);
  const home = data.countries.get(team.country);
  const target = data.countries.get(row.country);
  const sameCountry = team.country === row.country;
  if (fit.share < MIN_FIT || (fit.share < MOVE_FIT && !sameCountry)) return null;
  const kind = fit.share < MOVE_FIT ? "retrain" : "move";
  const training = fit.levels * a.monthsPerLevel;
  const pay = to.pay * target.payIndex;
  const relocation = !sameCountry
    ? home.region === target.region ? a.moveInRegion : a.moveWorld
    : row.sites.size && !row.sites.has(team.site) ? a.moveInCountry : 0;
  const parts = {
    course: Math.round(training * a.coursePerMonth),
    timeToLearn: Math.round((training * a.studyShare * pay) / 12),
    relocation: Math.round(relocation),
  };
  return {
    kind, fit, parts, training,
    cost: parts.course + parts.timeToLearn + parts.relocation,
    // Handover in the old team, then the move and the training side by side
    months: 2 + Math.max(training, sameCountry ? (relocation ? 1 : 0) : 3),
  };
}

// The network: source -> hiring team or home team -> role to fill -> sink
export function buildRoutes(data, scenario, assumptions, rows, kinds) {
  const arcs = [];
  const arc = (from, to, cap, cost, info) => arcs.push({ from, to, cap, cost, ...info });
  const open = rows.map((row, i) => ({ row, i })).filter(({ row }) => row.gap > 0);

  if (kinds.includes("hire")) {
    for (const code of new Set(open.map(({ row }) => row.country))) {
      const country = data.countries.get(code);
      const cap = Math.floor(country.hiresPerMonth * Math.max(0, scenario.months - assumptions.rampMonths) + 1e-9);
      if (!cap) continue;
      arc("S", `H${code}`, cap, 0, { tier: "hiring" });
      for (const { row, i } of open) {
        if (row.country !== code) continue;
        const route = hireRoute(row.role, country, assumptions);
        if (route.months <= scenario.months) arc(`H${code}`, `D${i}`, row.gap, route.cost, { route, demand: i });
      }
    }
  }

  if (kinds.includes("retrain") || kinds.includes("move")) {
    for (const team of data.teams) {
      const role = data.roles.get(team.role);
      // People already in the growth area and the chosen countries count as in place
      if (role.area === scenario.area && scenario.countries.includes(team.country)) continue;
      const ending = Math.floor(Math.min(team.people, (team.endingPerYear * scenario.months) / 12) * assumptions.takeUp + 1e-9);
      const others = Math.floor((team.people - ending) * assumptions.releaseCap + 1e-9);
      if (!ending && !others) continue;
      const found = [];
      for (const { row, i } of open) {
        const route = internalRoute(data, team, row, assumptions);
        if (route && kinds.includes(route.kind) && route.months <= scenario.months) found.push([row, i, route]);
      }
      if (!found.length) continue;
      const node = `T${team.id}`;
      if (ending) arc("S", node, ending, 0, { tier: "ending", team });
      if (others) arc("S", node, others, hireRoute(role, data.countries.get(team.country), assumptions).cost, { tier: "replace", team });
      for (const [row, i, route] of found) arc(node, `D${i}`, row.gap, route.cost, { route, demand: i, team });
    }
  }

  // Roles that can't wait are filled before any other money is spent
  const first = open.some(({ row }) => scenario.first?.includes(row.role.id));
  for (const { row, i } of open) arc(`D${i}`, "E", row.gap, 0, { later: first && !scenario.first.includes(row.role.id) });
  return arcs;
}

// Minimum-cost flow by successive shortest paths (Dijkstra with potentials).
// Each step adds people along the cheapest path still open, so after k people
// the total is the lowest possible cost of filling k roles. That gives the best
// plan for any budget, and the whole cost curve, from a single run.
//
// Arcs marked `later` stay shut until the other roles are filled as far as
// possible. Then they open, and what was filled first can no longer be undone.
export function solve(arcs, budget) {
  const ids = new Map([["S", 0]]);
  const id = (name) => ids.get(name) ?? (ids.set(name, ids.size), ids.size - 1);
  const to = [], cap = [], cost = [], next = [], head = [];
  const add = (a, b, c, w) => {
    to.push(b); cap.push(c); cost.push(w); next.push(head[a] ?? -1); head[a] = to.length - 1;
  };
  for (const a of arcs) {
    const from = id(a.from), dest = id(a.to);
    add(from, dest, a.later ? 0 : a.cap, a.cost);
    add(dest, from, 0, -a.cost);
  }
  const n = ids.size;
  const sink = ids.get("E");
  for (let i = 0; i < n; i++) head[i] ??= -1;

  const curve = [{ filled: 0, cost: 0 }];
  let filled = 0, total = 0, chosen = null;
  const potential = new Float64Array(n);
  let waiting = arcs.some((a) => a.later);
  const flows = (c) => arcs.map((a, i) => (waiting && a.later ? 0 : a.cap - c[2 * i]));

  function openLater() {
    waiting = false;
    arcs.forEach((a, i) => {
      if (a.later) cap[2 * i] = a.cap;
      else if (a.to === "E") cap[2 * i + 1] = 0;
    });
    // Distances from scratch (Bellman-Ford with a queue), since costs can now be negative
    potential.fill(Infinity);
    potential[0] = 0;
    const queue = [0], queued = new Uint8Array(n);
    for (let q = 0; q < queue.length; q++) {
      const u = queue[q];
      queued[u] = 0;
      for (let e = head[u]; e !== -1; e = next[e]) {
        if (cap[e] <= 0 || potential[u] + cost[e] >= potential[to[e]]) continue;
        potential[to[e]] = potential[u] + cost[e];
        if (!queued[to[e]]) { queued[to[e]] = 1; queue.push(to[e]); }
      }
    }
    for (let i = 0; i < n; i++) if (potential[i] === Infinity) potential[i] = 0;
  }

  while (sink !== undefined) {
    const dist = new Float64Array(n).fill(Infinity);
    const via = new Int32Array(n).fill(-1);
    const heap = [[0, 0]];
    dist[0] = 0;
    while (heap.length) {
      const [d, u] = pop(heap);
      if (d > dist[u]) continue;
      for (let e = head[u]; e !== -1; e = next[e]) {
        if (cap[e] <= 0) continue;
        const v = to[e];
        const alt = d + cost[e] + potential[u] - potential[v];
        if (alt < dist[v]) {
          dist[v] = alt;
          via[v] = e;
          push(heap, [alt, v]);
        }
      }
    }
    if (dist[sink] === Infinity) {
      if (!waiting) break;
      openLater();
      continue;
    }
    // Capping at the sink's distance keeps reduced costs valid for unreached nodes
    for (let i = 0; i < n; i++) potential[i] += Math.min(dist[i], dist[sink]);

    let amount = Infinity;
    for (let v = sink; v !== 0; v = to[via[v] ^ 1]) amount = Math.min(amount, cap[via[v]]);
    const each = potential[sink] - potential[0];
    const send = (c, units) => {
      for (let v = sink; v !== 0; v = to[via[v] ^ 1]) {
        c[via[v]] -= units;
        c[via[v] ^ 1] += units;
      }
    };
    if (!chosen && total + each * amount > budget) {
      const part = Math.floor((budget - total) / each);
      const copy = cap.slice();
      if (part) send(copy, part);
      chosen = { filled: filled + part, cost: total + each * part, flow: flows(copy) };
    }
    send(cap, amount);
    filled += amount;
    total += each * amount;
    curve.push({ filled, cost: total });
  }
  chosen ??= { filled, cost: total, flow: flows(cap) };
  return { ...chosen, curve };
}

function push(heap, item) {
  let i = heap.push(item) - 1;
  while (i > 0) {
    const parent = (i - 1) >> 1;
    if (heap[parent][0] <= item[0]) break;
    heap[i] = heap[parent];
    i = parent;
  }
  heap[i] = item;
}

function pop(heap) {
  const top = heap[0];
  const last = heap.pop();
  if (heap.length) {
    let i = 0;
    for (;;) {
      let child = 2 * i + 1;
      if (child >= heap.length) break;
      if (child + 1 < heap.length && heap[child + 1][0] < heap[child][0]) child++;
      if (heap[child][0] >= last[0]) break;
      heap[i] = heap[child];
      i = child;
    }
    heap[i] = last;
  }
  return top;
}

export function runStrategy(data, scenario, assumptions, gaps, key) {
  const arcs = buildRoutes(data, scenario, assumptions, gaps.rows, STRATEGIES[key].routes);
  const result = solve(arcs, scenario.budget);
  const steps = [];
  const replace = new Map(); // team id -> people who must be replaced, and the cost each
  let kept = 0;
  arcs.forEach((a, i) => {
    const n = result.flow[i];
    if (!n) return;
    if (a.route) steps.push({ ...a.route, people: n, demand: gaps.rows[a.demand], team: a.team ?? null, replaced: 0, replaceCost: 0 });
    else if (a.tier === "ending") kept += n;
    else if (a.tier === "replace") replace.set(a.team.id, { people: n, cost: a.cost });
  });
  // A team's replacements are booked on its steps, largest first
  steps.sort((a, b) => b.people - a.people || a.cost - b.cost);
  for (const step of steps) {
    const r = step.team && replace.get(step.team.id);
    if (!r?.people) continue;
    step.replaced = Math.min(step.people, r.people);
    step.replaceCost = step.replaced * r.cost;
    r.people -= step.replaced;
  }
  for (const step of steps) step.total = step.people * step.cost + step.replaceCost;
  const count = (kind) => steps.reduce((sum, s) => sum + (s.kind === kind ? s.people : 0), 0);
  return {
    key, name: STRATEGIES[key].name, arcs, steps, kept,
    filled: result.filled, cost: result.cost, curve: result.curve,
    open: gaps.gap - result.filled,
    hire: count("hire"), retrain: count("retrain"), move: count("move"),
    readyIn: Math.ceil(Math.max(0, ...steps.map((s) => s.months)) - 1e-9),
  };
}

export function makePlan(data, scenario, assumptions = ASSUMPTIONS) {
  const gaps = findGaps(data, scenario, assumptions);
  const strategies = Object.fromEntries(
    Object.keys(STRATEGIES).map((key) => [key, runStrategy(data, scenario, assumptions, gaps, key)]),
  );
  return { scenario, gaps, strategies };
}

// Which assumption matters most: change one at a time and plan again
export function testAssumptions(data, scenario, assumptions = ASSUMPTIONS, change = 0.25) {
  const base = runStrategy(data, scenario, assumptions, findGaps(data, scenario, assumptions), "mix");
  const groups = {
    leavers: ["leavers"],
    takeUp: ["takeUp"],
    releaseCap: ["releaseCap"],
    monthsPerLevel: ["monthsPerLevel"],
    hiring: ["hireFee", "onboarding"],
    coursePerMonth: ["coursePerMonth"],
    moving: ["moveInCountry", "moveInRegion", "moveWorld"],
  };
  const run = (keys, factor) => {
    const changed = { ...assumptions };
    for (const k of keys) changed[k] = assumptions[k] * factor;
    changed.takeUp = Math.min(1, changed.takeUp);
    const plan = runStrategy(data, scenario, changed, findGaps(data, scenario, changed), "mix");
    return { open: plan.open - base.open, cost: plan.cost - base.cost };
  };
  return Object.entries(groups).map(([key, keys]) => ({ key, less: run(keys, 1 - change), more: run(keys, 1 + change) }));
}
