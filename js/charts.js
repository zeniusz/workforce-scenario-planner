// Drawing helpers and the two charts. Text always goes in as text, never as HTML.

export const ROUTES = {
  move: { name: "Move", color: "var(--move)" },
  retrain: { name: "Retrain", color: "var(--retrain)" },
  hire: { name: "Hire", color: "var(--hire)" },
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

// ---- What more budget would buy ----

export function filledAt(curve, budget) {
  let i = 0;
  while (i + 1 < curve.length && curve[i + 1].cost <= budget) i++;
  const a = curve[i], b = curve[i + 1];
  if (!b) return a.filled;
  return a.filled + Math.floor((budget - a.cost) / ((b.cost - a.cost) / (b.filled - a.filled)));
}

const STEP = 25000;
const MOST_BUDGET = 20000000;

export function drawCurve(box, plan, onPick) {
  const { strategies, scenario, gaps } = plan;
  const width = box.clientWidth, height = 270, m = { top: 34, right: 92, bottom: 34, left: 34 };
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
    parts.push(svg("circle", { cx: e.cx, cy: e.cy, r: 4.5, fill: colors[e.s.key], stroke: "var(--sheet)", "stroke-width": 2 }),
      svg("text.halo", { x: e.cx + (e.left ? -12 : 10), y: e.ly - (e.left ? 6 : 0), "text-anchor": e.left ? "end" : "start", "dominant-baseline": "central" }, e.s.name));
  }
  const bx = x(scenario.budget);
  // The budget line can be dragged, or moved with the arrow keys
  const foot = height - m.bottom;
  const label = svg("text.halo", { x: 0, y: 8 });
  const handle = svg("g.handle", {
    role: "slider", tabindex: 0, "aria-label": "Budget", "aria-valuemin": 0, "aria-valuemax": Math.max(MOST_BUDGET, scenario.budget),
    "aria-valuenow": scenario.budget, "aria-valuetext": euros(scenario.budget),
    onkeydown: (e) => {
      const by = { ArrowRight: STEP, ArrowUp: STEP, ArrowLeft: -STEP, ArrowDown: -STEP, PageUp: 4 * STEP, PageDown: -4 * STEP, Home: -Infinity }[e.key];
      if (!by) return;
      e.preventDefault();
      onPick(Math.min(MOST_BUDGET, Math.max(0, Math.round(scenario.budget / STEP) * STEP + by)));
      box.querySelector(".handle").focus();
    },
  },
    svg("line", { x1: 0, x2: 0, y1: m.top - 16, y2: foot, stroke: "var(--ink)", "stroke-width": 1.5, "stroke-dasharray": "6 4" }),
    svg("circle", { cx: 0, cy: foot, r: 11, fill: "var(--band)", stroke: "var(--sheet)", "stroke-width": 2 }),
    svg("path", { d: `M-3 ${foot - 4}l-4 4 4 4M3 ${foot - 4}l4 4-4 4`, fill: "none", stroke: "#fff", "stroke-width": 1.75, "stroke-linecap": "round", "stroke-linejoin": "round" }),
    label);
  const place = (budget) => {
    const px = x(budget);
    handle.setAttribute("transform", `translate(${px} 0)`);
    label.setAttribute("text-anchor", px < 80 ? "start" : px > width - 120 ? "end" : "middle");
    label.textContent = `Budget ${short(budget)}`;
  };
  place(scenario.budget);

  const cross = svg("line", { y1: m.top, y2: foot, stroke: "var(--ink)", visibility: "hidden" });
  let dragging = false;
  const at = (event) => {
    const rect = chart.getBoundingClientRect();
    const v = ((event.clientX - rect.left - m.left) / (rect.width - m.left - m.right)) * xMax;
    return Math.floor(Math.min(xMax, Math.max(0, v)) / STEP + 0.5) * STEP;
  };
  const chart = svg("svg", {
    viewBox: `0 0 ${width} ${height}`, height,
    onpointerdown: (e) => {
      if (e.button) return;
      dragging = true;
      chart.setPointerCapture(e.pointerId);
      place(at(e));
    },
    onpointerup: (e) => {
      if (!dragging) return;
      dragging = false;
      hideTip();
      onPick(at(e));
    },
    // Scrolling the page with a finger is not a choice of budget
    onpointercancel: () => { dragging = false; hideTip(); place(scenario.budget); },
    onpointermove: (e) => {
      const budget = at(e);
      if (dragging) place(budget);
      cross.setAttribute("x1", x(budget));
      cross.setAttribute("x2", x(budget));
      cross.setAttribute("visibility", dragging ? "hidden" : "visible");
      showTip(e, el("b", {}, euros(budget)), ...["mix", "hire", "retrain"].map((key) =>
        el("span", {}, el("i", { style: `background:${key === "mix" ? "#fff" : colors[key]}` }), `${filledAt(strategies[key].curve, budget)} filled, ${strategies[key].name.toLowerCase()}`)));
    },
    onpointerleave: () => { cross.setAttribute("visibility", "hidden"); hideTip(); },
  }, svg("g", { role: "img", "aria-label": `Roles filled by budget. ${all.map((s) => `${s.name}: ${s.filled} of ${gaps.gap} at ${euros(scenario.budget)}, at most ${s.curve.at(-1).filled} for ${euros(s.curve.at(-1).cost)}`).join(". ")}.` }, parts), cross, handle);
  box.replaceChildren(chart);
}

// ---- What this plan depends on ----
