// node --test tests/engine.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { ASSUMPTIONS, hireRoute, internalRoute, makePlan, roundTogether, solve } from "../js/engine.js";
import { data, example, matcher } from "./load.mjs";
import { randomScenarios } from "./scenarios.mjs";

const plans = randomScenarios(250, 11).map((s) => ({ ...s, plan: makePlan(data, s.scenario, s.assumptions) }));

test("rounded parts add up to the rounded total", () => {
  assert.deepEqual(roundTogether([1.4, 1.4, 1.4]), [2, 1, 1]);
  assert.deepEqual(roundTogether([0.5, 0.5]), [1, 0]);
  assert.deepEqual(roundTogether([]), []);
});

test("the gap equals growth plus leavers plus retirements", () => {
  for (const { plan: { gaps } } of plans) {
    assert.equal(gaps.gap, gaps.growth + gaps.leavers + gaps.retirements);
    assert.equal(gaps.gap, gaps.rows.reduce((sum, r) => sum + r.gap, 0));
  }
});

test("hiring cost matches a calculation by hand", () => {
  // Robotics technician in Austria, 54,000 a year:
  // 20% recruiting 10,800 + onboarding 4,000 + three months at half output 6,750
  const route = hireRoute(data.roles.get("robotics_tech"), data.countries.get("AT"), ASSUMPTIONS);
  assert.equal(route.cost, 21550);
  assert.equal(route.months, 8);
});

test("retraining cost matches a calculation by hand", () => {
  const tiny = {
    roles: new Map([["a", { id: "a", pay: 48000, skills: { machining: 4 } }]]),
    countries: new Map([["AT", { payIndex: 1, region: "Europe" }]]),
    fit: () => ({ share: 0.6, levels: 5, skills: [] }),
  };
  const row = { role: { id: "b", pay: 48000 }, country: "AT", sites: new Set([9]) };
  const route = internalRoute(tiny, { role: "a", country: "AT", site: 1 }, row, ASSUMPTIONS);
  // Five months of courses at 900, a fifth of 4,000 monthly pay for five months, one site change
  assert.deepEqual(route.parts, { course: 4500, timeToLearn: 4000, relocation: 6000 });
  assert.equal(route.kind, "retrain");
  assert.equal(route.months, 7);
});

test("every plan respects budget, time, hiring capacity and team limits", () => {
  for (const { scenario, assumptions: a, plan } of plans) {
    for (const s of Object.values(plan.strategies)) {
      assert.ok(s.cost <= scenario.budget, "over budget");
      assert.equal(s.filled + s.open, plan.gaps.gap);
      assert.equal(s.steps.reduce((sum, x) => sum + x.people, 0), s.filled);
      assert.equal(s.steps.reduce((sum, x) => sum + x.total, 0), s.cost);

      const perRole = new Map(), perTeam = new Map(), hires = new Map();
      const add = (map, key, n) => map.set(key, (map.get(key) ?? 0) + n);
      for (const x of s.steps) {
        assert.ok(x.months <= scenario.months, "too slow");
        add(perRole, x.demand, x.people);
        if (x.kind === "hire") add(hires, x.demand.country, x.people);
        else {
          add(perTeam, x.team, x.people);
          assert.ok(x.fit.share >= 0.5);
          assert.ok(x.demand.role.pay >= 0.9 * data.roles.get(x.team.role).pay, "pay cut");
          if (x.kind === "retrain") assert.equal(x.team.country, x.demand.country);
        }
      }
      for (const [row, n] of perRole) assert.ok(n <= row.gap, "role overfilled");
      for (const [code, n] of hires) assert.ok(n <= data.countries.get(code).hiresPerMonth * scenario.months, "hiring capacity");
      for (const [team, n] of perTeam) {
        const ending = Math.min(team.people, (team.endingPerYear * scenario.months) / 12) * a.takeUp;
        assert.ok(n <= ending + team.people * a.releaseCap + 1e-6, "team drained");
      }
    }
  }
});

test("the mix never fills fewer roles than a single route", () => {
  for (const { scenario, plan: { strategies: s } } of plans) {
    if (scenario.first.length) continue; // then the order matters more than the number
    assert.ok(s.mix.filled >= Math.max(s.hire.filled, s.retrain.filled));
  }
});

test("each extra role costs at least as much as the one before", () => {
  for (const { scenario, plan } of plans) {
    if (scenario.first.length) continue;
    let last = 0;
    const { curve } = plan.strategies.mix;
    for (let i = 1; i < curve.length; i++) {
      const each = (curve[i].cost - curve[i - 1].cost) / (curve[i].filled - curve[i - 1].filled);
      assert.ok(each >= last - 1e-9);
      last = each;
    }
  }
});

test("a bigger budget never fills fewer roles", () => {
  let last = -1;
  for (let budget = 0; budget <= 2_000_000; budget += 50_000) {
    const { filled } = makePlan(data, { ...example, budget }).strategies.mix;
    assert.ok(filled >= last);
    last = filled;
  }
});

test("roles that can't wait are filled first", () => {
  const filled = (plan, id) => plan.strategies.mix.steps.filter((s) => s.demand.role.id === id).reduce((sum, s) => sum + s.people, 0);
  const without = makePlan(data, example);
  const withFirst = makePlan(data, { ...example, first: ["controls_dev"] });
  const needed = withFirst.gaps.rows.filter((r) => r.role.id === "controls_dev").reduce((sum, r) => sum + r.gap, 0);
  assert.equal(filled(without, "controls_dev"), 0);
  assert.equal(filled(withFirst, "controls_dev"), needed);
  assert.ok(withFirst.strategies.mix.filled < without.strategies.mix.filled);
  assert.ok(withFirst.strategies.mix.filled > needed); // the rest of the budget is still used
});

test("empty and extreme inputs give an empty plan, not an error", () => {
  for (const change of [{ countries: [] }, { budget: 0 }, { months: 1 }, { countries: ["NG"] }]) {
    assert.equal(makePlan(data, { ...example, ...change }).strategies.mix.filled, 0);
  }
  assert.equal(solve([], 1000).filled, 0);
});

test("a described role is planned like any other", () => {
  const role = { id: "custom", name: "New role", area: null, pay: 52000, hireMonths: 5, skills: { maintenance: 3, sensors: 3, condition: 3 } };
  const base = makePlan(data, example).gaps.gap;
  const plan = makePlan(data, { ...example, budget: 5e6, extra: [{ role, country: "AT", count: 4 }] });
  assert.equal(plan.gaps.gap, base + 4);
  const people = plan.strategies.mix.steps.filter((s) => s.demand.role === role).reduce((sum, s) => sum + s.people, 0);
  assert.equal(people, 4);
});

test("fit is full for the same skills and lower when a skill is missing", () => {
  const { skills } = data.roles.get("robotics_tech");
  assert.equal(matcher.fit(skills, skills).share, 1);
  const { robotics, ...rest } = skills;
  const partial = matcher.fit(rest, skills);
  assert.ok(partial.share < 1 && partial.levels > 0);
});
