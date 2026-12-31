"""Create the fictional workforce: python pipeline/generate.py

Writes data/catalogue.json (skills, roles, countries) and data/teams.json.
The seed is fixed, so the same files come out every time. Teams never have
fewer than five people, and no individual exists anywhere in the data.
"""
import json
from pathlib import Path

import numpy as np

from catalogue import AREA_PEOPLE, AREAS, COUNTRIES, ROLES, SKILLS, TERMS, WINDING_DOWN

SEED = 2030
MIN_TEAM = 5
TYPICAL_TEAM = 10
DATA = Path(__file__).resolve().parent.parent / "data"


def share_out(total, weights, minimum=0):
    """Split a whole number by weight so the parts are whole and add up exactly."""
    weights = np.asarray(weights, dtype=float)
    spare = total - minimum * len(weights)
    if spare < 0:
        raise ValueError(f"cannot give {len(weights)} parts at least {minimum} from {total}")
    exact = spare * weights / weights.sum()
    parts = np.floor(exact).astype(int)
    for i in np.argsort(-(exact - parts), kind="stable")[: spare - parts.sum()]:
        parts[i] += 1
    return (parts + minimum).tolist()


def split_into_teams(total, role_ids, weights, rng):
    """Pick a realistic number of roles for this many people, then share them out."""
    count = min(len(role_ids), max(1, total // TYPICAL_TEAM))
    if count < len(role_ids):
        p = np.asarray(weights, dtype=float)
        picked = sorted(rng.choice(len(role_ids), size=count, replace=False, p=p / p.sum()))
    else:
        picked = range(len(role_ids))
    sizes = share_out(total, [weights[i] for i in picked], MIN_TEAM)
    return [(role_ids[i], n) for i, n in zip(picked, sizes)]


def build_teams(rng):
    base_roles = [r for r, v in ROLES.items() if v[1] is None]
    teams, sites = [], []
    for code, (_, _, _, people, cities) in COUNTRIES.items():
        cities = [c.replace("_", " ") for c in cities.split()]
        first = len(sites)
        sites += [{"name": c, "country": code} for c in cities]
        by_site = [{} for _ in cities]

        # Growth areas sit at the country's largest sites, two sites per area at most
        for a, (area, spread) in enumerate(AREA_PEOPLE.items()):
            total = spread.get(code, 0)
            if not total:
                continue
            ids = [r for r, v in ROLES.items() if v[1] == area]
            for k, (role, n) in enumerate(split_into_teams(total, ids, [ROLES[r][4] for r in ids], rng)):
                hosts = [(a + k) % min(len(cities), 4), (a + k + 1) % min(len(cities), 4)]
                split = [n] if n < 2 * MIN_TEAM + 4 or hosts[0] == hosts[1] else share_out(n, [3, 2], MIN_TEAM)
                for host, part in zip(hosts, split):
                    by_site[host][role] = by_site[host].get(role, 0) + part

        # The established business fills every site
        rest = people - sum(sum(s.values()) for s in by_site)
        size_weights = 1 / np.arange(1, len(cities) + 1) ** 0.7
        for s, total in enumerate(share_out(rest, size_weights, MIN_TEAM)):
            for role, n in split_into_teams(total, base_roles, [ROLES[r][4] for r in base_roles], rng):
                by_site[s][role] = by_site[s].get(role, 0) + n

        for s, roles in enumerate(by_site):
            for role, n in roles.items():
                growing = ROLES[role][1] is not None
                bands = [0.34, 0.33, 0.33] if growing else [0.17, 0.23, 0.60]
                new, mid, long = rng.multinomial(n, bands)
                near_retirement = int(rng.binomial(long, 0.10 if growing else 0.17))
                ending = 0
                if role in WINDING_DOWN and rng.random() < 0.4:
                    ending = int(round(n * rng.uniform(0.06, 0.16)))
                teams.append([first + s, role, int(n), int(new), int(mid), int(long), near_retirement, ending])
    return sites, teams


def main():
    rng = np.random.default_rng(SEED)
    sites, teams = build_teams(rng)
    people = sum(t[2] for t in teams)
    assert people == 7500, f"expected 7,500 people, got {people:,}"
    assert len(sites) == 150 and len(COUNTRIES) == 40
    assert min(t[2] for t in teams) >= MIN_TEAM
    assert all(t[2] == t[3] + t[4] + t[5] and t[6] <= t[5] for t in teams)
    unknown = {s for v in ROLES.values() for s in v[5]} - set(SKILLS)
    assert not unknown, f"roles use unknown skills: {unknown}"

    headcount = {c: 0 for c in COUNTRIES}
    for t in teams:
        headcount[sites[t[0]]["country"]] += t[2]

    catalogue = {
        "company": "Norrvane Group",
        "areas": [{"id": k, "name": v} for k, v in AREAS.items()],
        "skills": [{"id": k, "name": n, "about": d, "terms": TERMS[k]} for k, (n, d) in SKILLS.items()],
        "roles": [
            {"id": k, "name": n, "area": a, "pay": p, "hireMonths": h, "skills": s}
            for k, (n, a, p, h, _, s) in ROLES.items()
        ],
        "countries": [
            {"id": k, "name": n, "region": r, "payIndex": i, "people": headcount[k],
             "hiresPerMonth": max(0.2, round(headcount[k] * 0.0011, 1))}
            for k, (n, r, i, _, _) in COUNTRIES.items()
        ],
    }
    DATA.mkdir(exist_ok=True)
    (DATA / "catalogue.json").write_text(json.dumps(catalogue, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    columns = ["site", "role", "people", "under2Years", "from2To5Years", "over5Years", "nearRetirement", "endingPerYear"]
    rows = ",\n".join("  " + json.dumps(t) for t in teams)
    site_rows = ",\n".join("  " + json.dumps(s, ensure_ascii=False) for s in sites)
    (DATA / "teams.json").write_text(
        f'{{\n"columns": {json.dumps(columns)},\n"sites": [\n{site_rows}\n],\n"teams": [\n{rows}\n]\n}}\n', encoding="utf-8")
    print(f"{people:,} people, {len(COUNTRIES)} countries, {len(sites)} sites, {len(teams)} teams, "
          f"{sum(t[7] for t in teams)} jobs ending per year")


if __name__ == "__main__":
    main()
