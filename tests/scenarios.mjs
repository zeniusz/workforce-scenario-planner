// Random but repeatable scenarios for the tests.
// Run directly, it prints solved problems as JSON for tests/test_solver.py.
import { fileURLToPath } from "node:url";
import { ASSUMPTIONS, STRATEGIES, buildRoutes, findGaps, solve } from "../js/engine.js";
import { data } from "./load.mjs";

export function randomScenarios(count, seed = 7) {
  let state = seed;
  const random = () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const between = (a, b) => a + (b - a) * random();
  const codes = [...data.countries.keys()];
  return Array.from({ length: count }, () => {
    const assumptions = Object.fromEntries(Object.entries(ASSUMPTIONS).map(([k, v]) => [k, v * between(0.5, 1.6)]));
    assumptions.takeUp = Math.min(1, assumptions.takeUp);
    const many = random() < 0.3;
    return {
      assumptions,
      scenario: {
        area: data.areas[Math.floor(random() * data.areas.length)].id,
        growth: Math.round(between(0, 50)) / 100,
        months: Math.round(between(3, 36)),
        budget: Math.round(between(0, 2500)) * 1000,
        first: [...data.roles.values()].filter(() => random() < 0.12).map((r) => r.id),
        countries: codes.filter((c, i) => random() < (many ? 0.8 : i < 6 ? 0.5 : 0.1)),
      },
    };
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const kinds = Object.keys(STRATEGIES);
  const problems = randomScenarios(Number(process.argv[2] ?? 300)).map(({ scenario, assumptions }, i) => {
    const gaps = findGaps(data, scenario, assumptions);
    const strategy = i % 2 ? "mix" : kinds[(i / 2) % kinds.length];
    const arcs = buildRoutes(data, scenario, assumptions, gaps.rows, STRATEGIES[strategy].routes);
    const { filled, cost, curve, flow } = solve(arcs, scenario.budget);
    const early = arcs.reduce((sum, a, j) => sum + (a.to === "E" && !a.later ? flow[j] : 0), 0);
    return {
      strategy, budget: scenario.budget, filled, cost, early, most: curve.at(-1),
      arcs: arcs.map((a) => [a.from, a.to, a.cap, a.cost, Boolean(a.later)]),
    };
  });
  process.stdout.write(JSON.stringify(problems));
}
