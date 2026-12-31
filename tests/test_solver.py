"""Check the planner against SciPy's solver: python tests/test_solver.py

For each random scenario SciPy (HiGHS) independently answers three questions:
1. What is the lowest cost of filling as many roles as the planner did?
2. Could one more role be filled within the budget?
3. How many roles could be filled with unlimited money, and at what cost?
Where some roles must be filled first, it also checks that part on its own.
"""
import json
import subprocess
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
from scipy.optimize import linprog
from scipy.sparse import coo_matrix

COUNT = 300
HERE = Path(__file__).resolve().parent


def cheapest(arcs, people, full=()):
    """Lowest cost of filling exactly `people` roles, or None if impossible.
    `full` lists the arcs that must be used completely."""
    names = {n for a in arcs for n in a[:2]} - {"S", "E"}
    index = {n: i for i, n in enumerate(sorted(names))}
    sink = len(index)
    rows, cols, vals = [], [], []
    for j, (a, b, *_) in enumerate(arcs):
        if a in index:
            rows.append(index[a]); cols.append(j); vals.append(-1)
        if b in index:
            rows.append(index[b]); cols.append(j); vals.append(1)
        if b == "E":
            rows.append(sink); cols.append(j); vals.append(1)
    balance = np.zeros(sink + 1)
    balance[sink] = people
    result = linprog([a[3] for a in arcs], A_eq=coo_matrix((vals, (rows, cols)), shape=(sink + 1, len(arcs))),
                     b_eq=balance, bounds=[(a[2] if j in full else 0, a[2]) for j, a in enumerate(arcs)], method="highs")
    return round(result.fun) if result.status == 0 else None


def check(problem):
    arcs, filled, cost, budget, most = (problem[k] for k in ("arcs", "filled", "cost", "budget", "most"))
    if not arcs:
        return [] if filled == 0 and cost == 0 else ["filled roles without any route"]
    errors = []
    full = ()
    if any(a[4] for a in arcs):
        # Roles to fill first: SciPy plans them alone, then with all of them fixed as filled
        early = [a for a in arcs if not a[4]]
        needed = sum(a[2] for a in early if a[1] == "E")
        alone = cheapest(early, needed)
        if alone is None or alone > budget:
            best = cheapest(early, problem["early"])
            more = cheapest(early, problem["early"] + 1)
            if cost > budget or best is None or best > cost or (more is not None and more <= budget):
                errors.append(f"first roles: planner fills {problem['early']} of {needed} for {cost}")
            return errors
        if problem["early"] != needed:
            errors.append(f"first roles: planner fills {problem['early']} of {needed}, SciPy all")
        full = {j for j, a in enumerate(arcs) if a[1] == "E" and not a[4]}
    if cost > budget:
        errors.append(f"cost {cost} is over the budget {budget}")
    if filled and (best := cheapest(arcs, filled, full)) != cost:
        errors.append(f"{filled} roles: planner {cost}, SciPy {best}")
    one_more = cheapest(arcs, filled + 1, full)
    if one_more is not None and one_more <= budget:
        errors.append(f"SciPy fills {filled + 1} roles for {one_more}, within the budget {budget}")
    if most["filled"] and (best := cheapest(arcs, most["filled"], full)) != most["cost"]:
        errors.append(f"most roles: planner {most['cost']}, SciPy {best}")
    if cheapest(arcs, most["filled"] + 1, full) is not None:
        errors.append(f"SciPy can fill more than {most['filled']} roles")
    return errors


def main():
    out = subprocess.run(["node", str(HERE / "scenarios.mjs"), str(COUNT)], capture_output=True, check=True, text=True)
    problems = json.loads(out.stdout)
    with ProcessPoolExecutor(max_workers=4) as pool:
        results = list(pool.map(check, problems, chunksize=10))
    failed = [(i, e) for i, errors in enumerate(results) for e in errors]
    for i, error in failed[:10]:
        print(f"scenario {i} ({problems[i]['strategy']}): {error}")
    limited = sum(p["filled"] < p["most"]["filled"] for p in problems)
    print(f"{len(problems)} scenarios, {sum(p['filled'] > 0 for p in problems)} with roles filled, "
          f"{limited} limited by budget, {sum(any(a[4] for a in p['arcs']) for p in problems)} with roles to fill first, "
          f"{len(failed)} differences")
    sys.exit(bool(failed))


if __name__ == "__main__":
    main()
