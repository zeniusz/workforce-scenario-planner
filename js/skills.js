// Skills matching: how close two skills are, how well one job prepares someone
// for another, and what a role described in free text needs.

// Two skills count as related from a similarity of 0.40, and a related skill
// earns at most 70% of the credit of the skill itself.
const RELATED_FROM = 0.4;
const RELATED_FULL = 0.7;
const RELATED_CREDIT = 0.7;

// Reading a description: a skill's score is its similarity to the closest phrase
// plus up to 0.30 for shared words, where rare words count more. Skills scoring
// below 0.30, or below 65% of the best one, are left out.
const WORD_CREDIT = 0.2;
const WORD_LIMIT = 1.5;
const LOWEST_SCORE = 0.3;
const SHARE_OF_BEST = 0.65;
const MAX_SKILLS = 6;
const STOP_WORDS = new Set("a an and the to of for on in with our how who their them that it by at which where new when out into over from".split(" "));

export const words = (text) =>
  new Set(
    text.toLowerCase().split(/[^a-z0-9]+/)
      .filter((w) => w.length > 1 && !STOP_WORDS.has(w))
      .map((w) => w.replace(/(ing|ers|er|es|s|ed)$/, "")),
  );

const LIBRARY = "https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.4.0";

export function decodeVectors(file) {
  const bytes = Uint8Array.from(atob(file.float32), (c) => c.charCodeAt(0));
  const all = new Float32Array(bytes.buffer);
  return new Map(file.skills.map((id, i) => [id, all.subarray(i * file.size, (i + 1) * file.size)]));
}

export function similarity(a, b) {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i] * b[i];
  return sum;
}

export function makeMatcher(vectors, skills) {
  const cache = new Map();
  const skillWords = new Map(skills.map((s) => [s.id, words(`${s.name} ${s.about} ${s.terms}`)]));
  const usedBy = new Map();
  for (const set of skillWords.values()) for (const w of set) usedBy.set(w, (usedBy.get(w) ?? 0) + 1);

  // Credit from 0 to 1 that knowing `have` gives towards `need`
  function credit(have, need) {
    if (have === need) return 1;
    const key = have < need ? `${have}|${need}` : `${need}|${have}`;
    if (!cache.has(key)) {
      const s = similarity(vectors.get(have), vectors.get(need));
      cache.set(key, RELATED_CREDIT * Math.min(1, Math.max(0, (s - RELATED_FROM) / (RELATED_FULL - RELATED_FROM))));
    }
    return cache.get(key);
  }

  // How far one skill profile covers another. `share` is 0 to 1; `levels` is
  // the number of skill levels still to learn, which drives training time.
  function fit(from, to) {
    let covered = 0;
    let total = 0;
    const skills = Object.entries(to).map(([skill, level]) => {
      let best = { via: null, share: 0 };
      for (const [have, haveLevel] of Object.entries(from)) {
        const share = credit(have, skill) * Math.min(1, haveLevel / level);
        if (share > best.share) best = { via: have, share };
      }
      covered += best.share * level;
      total += level;
      return { skill, level, ...best };
    });
    return { share: total ? covered / total : 0, levels: total - covered, skills };
  }

  // Skills a description asks for, strongest first, each with a level from 1 to 4
  function skillsIn(text, phraseVectors) {
    const asked = words(text);
    const scores = [...vectors].map(([skill, v]) => {
      let shared = 0;
      for (const w of skillWords.get(skill)) if (asked.has(w)) shared += 1 / usedBy.get(w);
      const meaning = Math.max(...phraseVectors.map((p) => similarity(p, v)));
      return { skill, score: meaning + WORD_CREDIT * Math.min(WORD_LIMIT, shared) };
    }).sort((a, b) => b.score - a.score);
    const best = scores[0].score;
    return scores
      .slice(0, MAX_SKILLS)
      .filter((s) => s.score >= Math.max(LOWEST_SCORE, best * SHARE_OF_BEST))
      .map((s) => ({ ...s, level: Math.max(1, Math.round((4 * s.score) / best)) }));
  }

  return { credit, fit, skillsIn };
}

// Split a description into phrases, so one long sentence can ask for several skills
export function phrases(text) {
  const parts = text
    .split(/[.,;:\n•]|\band\b|\bwho\b|\bwith\b/i)
    .map((p) => p.trim())
    .filter((p) => p.length > 3);
  return [...new Set([text.trim(), ...parts])].filter(Boolean).slice(0, 24);
}

let embedder;

// Loads the language model on first use. Text is processed on this device only.
export async function embed(texts, onProgress = () => {}) {
  embedder ??= (async () => {
    const { pipeline, env } = await import(LIBRARY);
    env.allowLocalModels = false;
    return pipeline("feature-extraction", "Xenova/all-MiniLM-L6-v2", {
      dtype: "q8",
      progress_callback: (p) => {
        if (p.status === "progress" && p.file?.endsWith(".onnx")) onProgress(p.progress / 100);
      },
    });
  })().catch((error) => {
    embedder = undefined; // allow another try
    throw error;
  });
  const model = await embedder;
  const out = [];
  for (const text of texts) {
    const tensor = await model(text, { pooling: "mean", normalize: true });
    out.push(Float32Array.from(tensor.data));
  }
  return out;
}
