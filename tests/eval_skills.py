"""Score the skills matching in a real browser: python tests/eval_skills.py

Runs the app's own code and language model on tests/skill_cases.json and
compares it with two simpler methods. Needs internet for the model.
"""
import json
import sys

from browser import ROOT, browser, serve

SCRIPT = """
async (cases) => {
  const S = await import(new URL("js/skills.js", document.baseURI));
  const get = (f) => fetch(new URL("data/" + f, document.baseURI)).then((r) => r.json());
  const [catalogue, file] = await Promise.all([get("catalogue.json"), get("skill_vectors.json")]);
  const vectors = S.decodeVectors(file);
  const matcher = S.makeMatcher(vectors, catalogue.skills);

  // The browser's model must agree with the vectors made by the Python pipeline
  const sample = catalogue.skills.filter((_, i) => i % 9 === 0);
  const fresh = await S.embed(sample.map((s) => `${s.name}. ${s.about}. ${s.terms}.`));
  const agreement = Math.min(...sample.map((s, i) => S.similarity(fresh[i], vectors.get(s.id))));

  // Two simpler methods for comparison: shared words only, and the language model only
  const wordsOnly = (text) => {
    const asked = S.words(text);
    return catalogue.skills
      .map((s) => ({ skill: s.id, level: 3, score: [...S.words(`${s.name} ${s.about} ${s.terms}`)].filter((w) => asked.has(w)).length }))
      .filter((s) => s.score).sort((a, b) => b.score - a.score).slice(0, 6);
  };
  const topRoles = (found) => {
    if (!found.length) return [];
    const need = Object.fromEntries(found.map((s) => [s.skill, s.level]));
    return catalogue.roles.map((r) => [r.id, matcher.fit(r.skills, need).share]).sort((a, b) => b[1] - a[1]).slice(0, 3).filter((r) => r[1] > 0).map((r) => r[0]);
  };
  const out = [];
  for (const c of cases) {
    const phraseVectors = await S.embed(S.phrases(c.text));
    const all = [...vectors].map(([skill, v]) => ({ skill, score: Math.max(...phraseVectors.map((p) => S.similarity(p, v))) }))
      .sort((a, b) => b.score - a.score).slice(0, 8);
    const entry = { all };
    const methods = { combined: matcher.skillsIn(c.text, phraseVectors), "model only": matcher.skillsIn("", phraseVectors), "words only": wordsOnly(c.text) };
    for (const [name, found] of Object.entries(methods)) entry[name] = { skills: found.map((s) => s.skill), roles: topRoles(found) };
    out.push(entry);
  }
  return { agreement, out };
}
"""


def score(cases, results, method):
    wanted = found = hits = first = listed = 0
    for case, result in zip(cases, results):
        got = result[method]
        wanted += len(case["skills"])
        found += len(set(case["skills"]) & set(got["skills"]))
        hits += bool(set(case["roles"]) & set(got["roles"]))
        first += bool(set(case["roles"]) & set(got["roles"][:1]))
        listed += len(got["skills"])
    return found, wanted, hits, first, listed / len(cases)


def main():
    groups = json.loads((ROOT / "tests" / "skill_cases.json").read_text(encoding="utf-8"))
    with serve() as url, browser() as b:
        page = b.new_page()
        page.goto(url)
        for name in ("tuning", "final"):
            cases = groups[name]
            answer = page.evaluate(SCRIPT, cases)
            print(f"\n{name}: {len(cases)} descriptions (browser and pipeline vectors agree to {answer['agreement']:.4f})")
            for method in ("combined", "model only", "words only"):
                found, wanted, hits, first, listed = score(cases, answer["out"], method)
                print(f"  {method:10}  right skills {found}/{wanted} (listing {listed:.1f} each)   "
                      f"right job first {first}/{len(cases)}, in top three {hits}/{len(cases)}")
            if "-v" in sys.argv:
                for case, r in zip(cases, answer["out"]):
                    if set(case["skills"]) <= set(r["combined"]["skills"]) and set(case["roles"]) & set(r["combined"]["roles"]):
                        continue
                    print(f"   - {case['text'][:70]}\n     want {case['skills']} {case['roles']}\n     got  {r['combined']}")
                    print("     ", ", ".join(f"{s['skill']} {s['score']:.2f}" for s in r["all"]))
            if answer["agreement"] < 0.98:
                sys.exit("The browser's model no longer matches data/skill_vectors.json")


if __name__ == "__main__":
    main()
