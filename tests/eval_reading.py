"""How well are job ads, typed scenarios and questions read? Needs the internet for the AI model.

    python tests/eval_reading.py [-v]
"""
import json
import sys

from browser import ROOT, browser, serve

SCRIPT = """
async ([ads, scenarios, questions]) => {
  const at = (f) => new URL(f, document.baseURI);
  const S = await import(at("js/skills.js"));
  const R = await import(at("js/scenario.js"));
  const get = (f) => fetch(at("data/" + f)).then((r) => r.json());
  const [catalogue, file] = await Promise.all([get("catalogue.json"), get("skill_vectors.json")]);
  const matcher = S.makeMatcher(S.decodeVectors(file), catalogue.skills);
  const readAds = [];
  for (const ad of ads) {
    const lines = S.adLines(ad.text), vectors = [];
    for (const line of lines) vectors.push(await S.embed(S.adPhrases(line)));
    readAds.push(matcher.skillsInAd(lines, vectors).map((s) => ({ skill: s.skill, line: s.line })));
  }
  const names = Object.keys(R.AREA_ABOUT);
  const areaVectors = await S.embed(Object.values(R.AREA_ABOUT));
  const areas = Object.fromEntries(names.map((id, i) => [id, areaVectors[i]]));
  const readScenarios = [];
  for (const s of scenarios) {
    const state = { area: "automation", growth: 0.15, countries: ["AT", "DE", "US"], months: 24, budget: 500000 };
    const { found, left } = R.readScenario(s.text, { countries: catalogue.countries, state, now: new Date(2026, 11, 31) });
    if (left) {
      const area = R.closestArea((await S.embed([left]))[0], areas, S.similarity);
      if (area) found.area = area;
    }
    delete found.named;
    readScenarios.push(found);
  }
  const E = await import(at("js/engine.js"));
  const A = await import(at("js/ask.js"));
  const data = E.prepare(catalogue, await get("teams.json"), matcher);
  const state = { area: "automation", growth: 0.15, countries: ["AT", "DE", "US"], months: 24, budget: 500000, first: [], extra: [] };
  const plan = E.makePlan(data, state);
  const asked = [];
  for (const q of questions) {
    const a = await A.understand(q.text, { data, state, plan, embed: S.embed, now: new Date(2026, 11, 31) });
    asked.push({ kind: a.kind, job: a.job?.id ?? null });
  }
  return [readAds, readScenarios, catalogue.countries, asked];
}
"""


def same(key, want, got):
    if want is None or got is None:
        return want is got
    if key == "countries":
        return sorted(want) == sorted(got)
    return want == got if key == "area" else abs(want - got) <= 0.01 * want


def main():
    load = lambda name: json.loads((ROOT / "tests" / name).read_text(encoding="utf-8"))
    ads, scenarios = load("ad_cases.json"), load("scenario_cases.json")["cases"]
    questions = load("question_cases.json")
    both = ads["tuning"] + ads["final"]
    with serve() as url, browser() as b:
        page = b.new_page()
        page.goto(url)
        read_ads, read_scenarios, countries, asked = page.evaluate(SCRIPT, [both, scenarios, questions["tuning"] + questions["final"]])

    start = 0
    for group in ("tuning", "final"):
        found = wanted = listed = sensible = 0
        for ad, got in zip(ads[group], read_ads[start:]):
            skills = {s["skill"] for s in got}
            found += len(skills & set(ad["skills"]))
            wanted += len(ad["skills"])
            listed += len(skills)
            sensible += len(skills & set(ad["skills"] + ad["also"]))
            if "-v" in sys.argv:
                print(f"  {ad['text'].splitlines()[0]}: missed {set(ad['skills']) - skills}, wrong {skills - set(ad['skills'] + ad['also'])}")
        start += len(ads[group])
        print(f"job ads, {group}: found {found}/{wanted} expected skills; {sensible}/{listed} of the skills listed make sense")

    right = settings = settings_right = 0
    for case, got in zip(scenarios, read_scenarios):
        want = {k: v for k, v in case.items() if k != "text"}
        if isinstance(want.get("countries"), str):
            want["countries"] = [c["id"] for c in countries if c["region"] == want["countries"]]
        keys = set(want) | set(got)
        wrong = [k for k in keys if not same(k, want.get(k), got.get(k))]
        right += not wrong
        settings += len(keys)
        settings_right += len(keys) - len(wrong)
        if wrong and "-v" in sys.argv:
            print(f"  {case['text']}: " + ", ".join(f"{k} {got.get(k)} instead of {want.get(k)}" for k in wrong))
    print(f"scenarios: {right}/{len(scenarios)} read fully right; {settings_right}/{settings} settings right")

    start = 0
    for group in ("tuning", "final"):
        hits = 0
        for case, got in zip(questions[group], asked[start:]):
            hit = got["kind"] == case["kind"] and got["job"] == case.get("job")
            hits += hit
            if not hit and "-v" in sys.argv:
                print(f"  {case['text']}: {got}")
        start += len(questions[group])
        print(f"questions, {group}: {hits}/{len(questions[group])} understood")


if __name__ == "__main__":
    main()
