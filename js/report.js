// The printed report: the browser's print window saves it as a PDF.
import { ROUTES, count, el, euros } from "./charts.js";

const table = (head, rows, foot) => el("table", {},
  el("thead", {}, el("tr", {}, head.map((h) => el("th", { scope: "col" }, h)))),
  el("tbody", {}, rows.map((r) => el("tr", {}, r.map((v) => el("td", {}, v))))),
  foot ? el("tfoot", {}, el("tr", {}, foot.map((v) => el("td", {}, v)))) : null);

export function drawReport(box, { data, plan, state, assumptions, chosen, area, where, verdict, limit, rows, fields, ways }) {
  const { gaps } = plan;
  const s = plan.strategies[chosen];
  const total = (key) => rows.reduce((sum, r) => sum + r[key], 0);
  const time = count(state.months, "month");

  // The same job, route and country make one line
  const lines = new Map();
  for (const step of s.steps) {
    const from = step.kind === "hire" ? "New hires" : data.roles.get(step.team.role).name;
    const key = [step.demand.role.id, step.demand.country, step.kind, from].join("|");
    const line = lines.get(key) ?? { step, from, people: 0, cost: 0, months: 0, sites: new Set() };
    line.people += step.people;
    line.cost += step.total;
    line.months = Math.max(line.months, Math.ceil(step.months - 1e-9));
    if (step.team) line.sites.add(step.team.siteName);
    lines.set(key, line);
  }
  const order = new Map(rows.map((r, i) => [r.role.id, i]));
  const steps = [...lines.values()].sort((a, b) => order.get(a.step.demand.role.id) - order.get(b.step.demand.role.id) || b.people - a.people);
  const filled = new Map();
  for (const step of s.steps) filled.set(step.demand.role.id, (filled.get(step.demand.role.id) ?? 0) + step.people);
  const open = rows.map((r) => [r.role.name, r.short - (filled.get(r.role.id) ?? 0)]).filter(([, n]) => n);

  box.replaceChildren(
    el("section", {},
      el("p.report-top", {}, el("span", {}, "Norrvane Group (fictional company)"), el("span", {}, new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }))),
      el("h1", {}, `Workforce plan: ${area} +${Math.round(state.growth * 100)}%`),
      el("p", {}, `${where[0].toUpperCase()}${where.slice(1)}, within ${time}, budget ${euros(state.budget)}`),
      el("h2", {}, "Conclusion"),
      el("p", {}, gaps.gap
        ? `${area} will be ${count(gaps.gap, "person", "people")} short. The plan "${s.name}" fills ${s.filled} of these roles for ${euros(s.cost)}${s.filled ? `, and the last person is ready after ${count(s.readyIn, "month")}` : ""}.${s.kept ? ` ${count(s.kept, "person whose current work is ending keeps", "people whose current work is ending keep")} a job.` : ""} ${limit}`
        : "Nobody is missing in this scenario."),
      el("h2", {}, "The shortfall"),
      el("p", {}, `${gaps.growth} from growth, ${gaps.leavers} from people leaving and ${gaps.retirements} from retirement.`),
      table(["Job", "Today", "Leave or retire", "Needed", "Short"],
        rows.map((r) => [r.role.name, r.today, r.leaving, r.needed, r.short]),
        ["Total", total("today"), total("leaving"), total("needed"), total("short")]),
      el("h2", {}, "Options compared"),
      el("p", {}, verdict),
      table(["Option", "Roles filled", "Cost", "Ready after", "Jobs saved"],
        ways.map((key) => plan.strategies[key]).map((o) => [o.name + (o.key === chosen ? " (chosen)" : ""), `${o.filled} of ${gaps.gap}`, euros(o.cost), o.filled ? count(o.readyIn, "month") : "No one", o.kept]))),
    el("section.report-page", {},
      el("h2", {}, "The plan"),
      steps.length ? table(["Role to fill", "Who", "How", "People", "Ready after", "Cost"],
        steps.map((l) => [
          el("span", {}, l.step.demand.role.name, el("small", {}, data.countries.get(l.step.demand.country).name)),
          el("span", {}, l.from, l.sites.size ? el("small", {}, l.sites.size > 3 ? count(l.sites.size, "site") : [...l.sites].join(", ")) : null),
          ROUTES[l.step.kind].name, l.people, count(l.months, "month"), euros(l.cost)]),
        ["Total", "", "", s.filled, "", euros(s.cost)]) : el("p", {}, "No role can be filled."),
      open.length ? [el("h2", {}, "Still open"), el("p", {}, `${open.map(([name, n]) => `${name} ${n}`).join(", ")}.`)] : null,
      el("h2", {}, "Assumptions"),
      el("dl", {}, Object.entries(fields).map(([key, [name, unit, scale]]) => {
        const value = +(assumptions[key] * scale).toFixed(2);
        return el("div", {}, el("dt", {}, name), el("dd", {}, unit.startsWith("€") ? `${euros(value)}${unit.slice(1)}` : unit.startsWith("%") ? `${value}${unit}` : `${value} ${value === 1 ? "month" : unit}`));
      })),
      el("p.report-note", {}, "All companies, people and figures are made up. Costs cover recruiting, training and moving, not salaries. The plan is for teams and scores no person. Real use needs the company's own data, a data protection review and the works council's agreement.")));
}
