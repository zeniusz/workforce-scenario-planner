// Shared by the Node tests: loads the same files the app loads.
import { readFileSync } from "node:fs";
import { prepare } from "../js/engine.js";
import { decodeVectors, makeMatcher } from "../js/skills.js";

const read = (name) => JSON.parse(readFileSync(new URL(`../data/${name}`, import.meta.url), "utf8"));

export const catalogue = read("catalogue.json");
export const vectors = decodeVectors(read("skill_vectors.json"));
export const matcher = makeMatcher(vectors, catalogue.skills);
export const data = prepare(catalogue, read("teams.json"), matcher);

export const example = { area: "automation", growth: 0.15, countries: ["AT", "DE", "US"], months: 24, budget: 500000 };
