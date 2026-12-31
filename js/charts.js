// Drawing helpers and the three charts. Text always goes in as text, never as HTML.

export const ROUTES = {
  move: { name: "Move", label: "move internally", color: "var(--move)" },
  retrain: { name: "Retrain", label: "retrain", color: "var(--retrain)" },
  hire: { name: "Hire", label: "hire from outside", color: "var(--hire)" },
};

const euro = new Intl.NumberFormat("en-GB", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
export const euros = (n) => euro.format(n);
export const count = (n, one, many = `${one}s`) => `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`;
const short = (n) => (n >= 1e6 ? `€${+(n / 1e6).toFixed(2)}M` : n ? `€${Math.round(n / 1000)}K` : "€0");

// el("div.name", { title: "x" }, child, "text")
export function el(spec, attrs = {}, ...children) {
  const [tag, ...classes] = spec.split(".");
  return fill(document.createElement(tag), classes, attrs, children);
}
function svg(spec, attrs = {}, ...children) {
  const [tag, ...classes] = spec.split(".");
  return fill(document.createElementNS("http://www.w3.org/2000/svg", tag), classes, attrs, children);
}
function fill(node, classes, attrs, children) {
  if (classes.length) node.setAttribute("class", classes.join(" "));
  for (const [key, value] of Object.entries(attrs)) {
    if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
    else if (value !== false && value != null) node.setAttribute(key, value === true ? "" : value);
  }
  node.append(...children.flat(Infinity).filter((c) => c != null));
  return node;
}

const tip = () => document.getElementById("tip");
function showTip(event, ...content) {
  const box = tip();
  box.replaceChildren(...content);
  box.hidden = false;
  const { width, height } = box.getBoundingClientRect();
  const x = Math.min(event.clientX + 16, innerWidth - width - 8);
  const y = event.clientY + 20 + height > innerHeight ? event.clientY - height - 12 : event.clientY + 20;
  box.style.left = `${Math.max(8, x)}px`;
  box.style.top = `${Math.max(8, y)}px`;
}
const hideTip = () => (tip().hidden = true);

// ---- Where the people come from ----

const MOST_SOURCES = 11;

function flows(plan, strategy, data) {
  const targets = new Map();
  for (const row of plan.gaps.rows) {
    if (!row.gap) continue;
    const t = targets.get(row.role.id) ?? { name: row.role.name, gap: 0, filled: 0, parts: { move: 0, retrain: 0, hire: 0 } };
    t.gap += row.gap;
    targets.set(row.role.id, t);
  }
  const sources = new Map();
  for (const step of strategy.steps) {
    const hire = step.kind === "hire";
    const name = hire ? `New hires, ${data.countries.get(step.demand.country).name}` : data.roles.get(step.team.role).name;
    const s = sources.get(name) ?? { name, hire, people: 0, to: new Map() };
    const target = step.demand.role.id;
    const key = `${target}|${step.kind}`;
    s.people += step.people;
    s.to.set(key, (s.to.get(key) ?? 0) + step.people);
    sources.set(name, s);
    const t = targets.get(target);
    t.filled += step.people;
    t.parts[step.kind] += step.people;
  }
  // Internal teams first, largest on top; small sources are folded together
  const list = [...sources.values()].sort((a, b) => a.hire - b.hire || b.people - a.people);
  const folded = [];
  for (const hire of [false, true]) {
    const group = list.filter((s) => s.hire === hire);
    const room = hire ? 4 : MOST_SOURCES - 4;
    folded.push(...group.slice(0, group.length > room ? room - 1 : room));
    if (group.length > room) {
      const rest = { name: hire ? "New hires, other countries" : "Other jobs", hire, people: 0, to: new Map() };
      for (const s of group.slice(room - 1)) {
        rest.people += s.people;
        for (const [key, n] of s.to) rest.to.set(key, (rest.to.get(key) ?? 0) + n);
      }
      folded.push(rest);
    }
  }
  // Put each role level with the people who fill it, and roles nobody fills last
  const middle = (id) => {
    let sum = 0, n = 0;
    folded.forEach((s, i) => { for (const [key, k] of s.to) if (key.startsWith(`${id}|`)) { sum += i * k; n += k; } });
    return n ? sum / n : Infinity;
  };
  const ordered = [...targets.entries()].map(([id, t]) => ({ id, ...t, middle: middle(id) }));
  ordered.sort((a, b) => (a.middle === b.middle ? b.gap - a.gap : a.middle - b.middle));
  return { sources: folded, targets: ordered };
}

export function drawFlow(box, plan, strategy, data) {
  const { sources, targets } = flows(plan, strategy, data);
  if (!targets.length) return box.replaceChildren();
  if (box.clientWidth < 640) return drawRoleBars(box, targets);

  const width = box.clientWidth, side = Math.min(250, width * 0.24), bar = 12, gap = 12, least = 22;
  const total = targets.reduce((sum, t) => sum + t.gap, 0);
  const unit = Math.min(9, Math.max(0.6, 430 / total));
  const place = (items, size) => {
    let y = 0;
    for (const item of items) {
      item.h = size(item) * unit;
      item.y = y + Math.max(0, (least - item.h) / 2);
      item.used = 0;
      y += Math.max(least, item.h) + gap;
    }
    return y - gap;
  };
  const height = Math.max(place(sources, (s) => s.people), place(targets, (t) => t.gap));
  // Centre the shorter column
  for (const [items, size] of [[sources, (s) => s.people], [targets, (t) => t.gap]]) {
    const own = place(items, size);
    for (const item of items) item.y += (height - own) / 2;
  }

  const left = side, right = width - side;
  const ribbons = [], nodes = [];
  const order = Object.keys(ROUTES);
  // Ribbons arrive at each role in the order of their sources
  for (const t of targets) t.next = t.y;
  for (const s of sources) {
    let y = s.y;
    const outgoing = [...s.to].sort((a, b) => {
      const [ra, ka] = a[0].split("|"), [rb, kb] = b[0].split("|");
      return targets.findIndex((t) => t.id === ra) - targets.findIndex((t) => t.id === rb) || order.indexOf(ka) - order.indexOf(kb);
    });
    for (const [key, n] of outgoing) {
      const [id, kind] = key.split("|");
      const t = targets.find((x) => x.id === id);
      const h = n * unit, x1 = left + bar, x2 = right - bar, mid = (x1 + x2) / 2;
      ribbons.push(svg("path.ribbon", {
        d: `M${x1},${y}C${mid},${y} ${mid},${t.next} ${x2},${t.next}V${t.next + h}C${mid},${t.next + h} ${mid},${y + h} ${x1},${y + h}Z`,
        fill: ROUTES[kind].color,
        onpointermove: (e) => showTip(e, el("b", {}, count(n, "person", "people")), `${s.name} to ${t.name}`),
        onpointerleave: hideTip,
      }));
      y += h;
      t.next += h;
    }
    nodes.push(
      svg("rect", { x: left, y: s.y, width: bar, height: Math.max(2, s.h), rx: 2, fill: "var(--ink)" }),
      svg("text", { x: left - 12, y: s.y + s.h / 2, "text-anchor": "end", "dominant-baseline": "central" }, `${s.name} `, svg("tspan.soft", {}, s.people)),
    );
  }
  for (const t of targets) {
    const filled = t.filled * unit;
    if (filled) nodes.push(svg("rect", { x: right - bar, y: t.y, width: bar, height: filled, rx: 2, fill: "var(--ink)" }));
    if (t.gap > t.filled) nodes.push(svg("rect", { x: right - bar, y: t.y + filled + (filled ? 1 : 0), width: bar, height: Math.max(2, t.h - filled - 1), rx: 2, fill: "url(#open)" }));
    nodes.push(
      svg("text", { x: right + 12, y: t.y + t.h / 2, "dominant-baseline": "central" }, `${t.name} `, svg("tspan.soft", {}, `${t.filled} of ${t.gap}`)),
    );
  }
  const hatch = svg("pattern", { id: "open", width: 6, height: 6, patternUnits: "userSpaceOnUse", patternTransform: "rotate(45)" },
    svg("rect", { width: 6, height: 6, fill: "#d5ded8" }), svg("rect", { width: 2, height: 6, fill: "#93a59a" }));
  box.replaceChildren(svg("svg", {
    viewBox: `0 0 ${width} ${height}`, height, role: "img",
    "aria-label": `Flow from ${sources.map((s) => `${s.name}, ${s.people}`).join("; ") || "no sources"}. Roles filled: ${targets.map((t) => `${t.name}, ${t.filled} of ${t.gap}`).join("; ")}.`,
  }, svg("defs", {}, hatch), ribbons, nodes));
}

// On a phone the ribbons have no room, so each role gets a bar instead
function drawRoleBars(box, targets) {
  const most = Math.max(...targets.map((t) => t.gap));
  box.replaceChildren(...targets.map((t) => el("div.role-bar", {},
    el("div", {}, el("span", {}, t.name), el("span", {}, `${t.filled} of ${t.gap}`)),
    el("p", { "aria-hidden": "true" },
      Object.entries(t.parts).filter(([, n]) => n).map(([kind, n]) => el("i", { style: `width:${(100 * n) / most}%;background:${ROUTES[kind].color}` })),
      t.gap > t.filled ? el("i.open-fill", { style: `width:${(100 * (t.gap - t.filled)) / most}%` }) : null),
  )));
}

// ---- What more budget would buy ----

function filledAt(curve, budget) {
  let i = 0;
  while (i + 1 < curve.length && curve[i + 1].cost <= budget) i++;
  const a = curve[i], b = curve[i + 1];
  if (!b) return a.filled;
  return a.filled + Math.floor((budget - a.cost) / ((b.cost - a.cost) / (b.filled - a.filled)));
}

export function drawCurve(box, plan, onPick) {
  const { strategies, scenario, gaps } = plan;
  const width = box.clientWidth, height = 300, m = { top: 34, right: 92, bottom: 34, left: 34 };
  const all = Object.values(strategies);
  const furthest = Math.max(...all.map((s) => s.curve.at(-1).cost), 100000);
  const xMax = Math.max(Math.min(furthest, 3000000), scenario.budget) * 1.04;
  const yMax = Math.max(gaps.gap, 1);
  const x = (v) => m.left + (v / xMax) * (width - m.left - m.right);
  const y = (v) => height - m.bottom - (v / yMax) * (height - m.top - m.bottom);
  const tick = (max, parts) => {
    const raw = max / parts, power = 10 ** Math.floor(Math.log10(raw));
    return [1, 2, 2.5, 5, 10].map((k) => k * power).find((step) => step >= raw && (max > 100 || Number.isInteger(step))) ?? 1;
  };
  const colors = { hire: "var(--hire)", retrain: "var(--retrain)", mix: "var(--ink)" };
  const parts = [];

  const yStep = tick(yMax, 4);
  for (let v = 0; v <= yMax; v += yStep) {
    parts.push(svg("line", { x1: m.left, x2: width - m.right, y1: y(v), y2: y(v), stroke: v ? "#d3ddd6" : "#93a59a" }),
      svg("text.soft", { x: m.left - 8, y: y(v), "text-anchor": "end", "dominant-baseline": "central" }, v));
  }
  const xStep = tick(xMax, width < 460 ? 3 : 4);
  for (let v = 0; v <= xMax; v += xStep) {
    parts.push(svg("text.soft", { x: x(v), y: height - 10, "text-anchor": v ? "middle" : "start" }, short(v)));
  }

  const ends = [];
  for (const s of all) {
    const points = s.curve.filter((p) => p.cost <= xMax);
    const next = s.curve[points.length];
    if (next) {
      const last = points.at(-1), share = (xMax - last.cost) / (next.cost - last.cost);
      points.push({ cost: xMax, filled: last.filled + share * (next.filled - last.filled) });
    }
    const end = points.at(-1);
    parts.push(svg("polyline", { points: points.map((p) => `${x(p.cost)},${y(p.filled)}`).join(" "), fill: "none", stroke: colors[s.key], "stroke-width": s.key === "mix" ? 3 : 2, "stroke-linejoin": "round", "stroke-linecap": "round" }));
    ends.push({ s, cx: x(end.cost), cy: y(end.filled), ly: y(end.filled) });
  }
  // Keep the end labels apart
  ends.sort((a, b) => b.cx - a.cx);
  for (const [i, e] of ends.entries()) e.left = ends.slice(0, i).some((o) => Math.abs(o.cy - e.cy) < 18 && o.cx - e.cx < 90 && o.cx - e.cx > 12);
  ends.sort((a, b) => a.cy - b.cy).forEach((e, i) => { if (i && !e.left && !ends[i - 1].left) e.ly = Math.max(e.ly, ends[i - 1].ly + 18); });
  for (const e of ends) {
    parts.push(svg("circle", { cx: e.cx, cy: e.cy, r: 4.5, fill: colors[e.s.key], stroke: "var(--page)", "stroke-width": 2 }),
      svg("text.halo", { x: e.cx + (e.left ? -12 : 10), y: e.ly - (e.left ? 6 : 0), "text-anchor": e.left ? "end" : "start", "dominant-baseline": "central" }, e.s.name));
  }
  const bx = x(scenario.budget);
  parts.push(svg("line", { x1: bx, x2: bx, y1: m.top - 16, y2: height - m.bottom, stroke: "var(--ink-2)", "stroke-width": 1.5, "stroke-dasharray": "6 4" }),
    svg("text.halo", { x: bx, y: 8, "text-anchor": bx < 80 ? "start" : bx > width - 120 ? "end" : "middle" }, `Budget ${short(scenario.budget)}`));

  const cross = svg("line", { y1: m.top, y2: height - m.bottom, stroke: "var(--ink)", visibility: "hidden" });
  const at = (event) => {
    const rect = chart.getBoundingClientRect();
    const v = ((event.clientX - rect.left - m.left) / (rect.width - m.left - m.right)) * xMax;
    return Math.round(Math.min(xMax, Math.max(0, v)) / 25000) * 25000;
  };
  const chart = svg("svg", {
    viewBox: `0 0 ${width} ${height}`, height, role: "img",
    "aria-label": `Roles filled by budget. ${all.map((s) => `${s.name}: ${s.filled} of ${gaps.gap} at ${euros(scenario.budget)}, at most ${s.curve.at(-1).filled} for ${euros(s.curve.at(-1).cost)}`).join(". ")}.`,
    onpointermove: (e) => {
      const budget = at(e);
      cross.setAttribute("x1", x(budget));
      cross.setAttribute("x2", x(budget));
      cross.setAttribute("visibility", "visible");
      showTip(e, el("b", {}, euros(budget)), ...["mix", "hire", "retrain"].map((key) =>
        el("span", {}, el("i", { style: `background:${key === "mix" ? "#fff" : colors[key]}` }), `${filledAt(strategies[key].curve, budget)} filled, ${strategies[key].name.toLowerCase()}`)));
    },
    onpointerleave: () => { cross.setAttribute("visibility", "hidden"); hideTip(); },
    onclick: (e) => onPick(at(e)),
  }, parts, cross);
  box.replaceChildren(chart);
}

// ---- What this plan depends on ----

const TEST_NAMES = {
  leavers: "How many people leave",
  takeUp: "Accepting a new role",
  releaseCap: "People teams can spare",
  monthsPerLevel: "Time to learn a skill",
  hiring: "Cost of hiring",
  coursePerMonth: "Price of courses",
  moving: "Cost of moving site",
};

export function drawTests(box, tests, useCost) {
  const value = (r) => (useCost ? r.cost : r.open);
  const rows = tests
    .map((t) => ({ ...t, size: Math.max(Math.abs(value(t.less)), Math.abs(value(t.more))) }))
    .sort((a, b) => b.size - a.size);
  const most = Math.max(...rows.map((r) => r.size), 1);
  const label = (n) => (n === 0 ? "no change" : `${n > 0 ? "+" : "−"}${useCost ? short(Math.abs(n)) : Math.abs(n)}`);
  const bar = (r, name, top) => {
    const n = value(r), size = (Math.abs(n) / most) * 32;
    const start = n < 0 ? 50 - size : 50;
    return [
      n ? el(`i.${name}`, { style: `left:${start}%;width:${size}%;top:${top}px` }) : null,
      el("em", { style: `top:${top}px;${n < 0 ? `right:calc(${50 + size}% + 6px)` : `left:calc(${50 + size}% + 6px)`}` }, label(n)),
    ];
  };
  box.replaceChildren(
    el("div.legend", {}, el("span", {}, el("i.less"), "25% lower"), el("span", {}, el("i.moreb"), "25% higher")),
    ...rows.map((r) => el("div.test", {}, el("span", {}, TEST_NAMES[r.key]), el("div.axis", {}, r.size ? [bar(r.less, "less", 3), bar(r.more, "moreb", 18)] : bar(r.less, "less", 10)))),
  );
}
