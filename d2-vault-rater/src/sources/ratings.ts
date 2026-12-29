/**
 * The weapon rating sources, and the one rating made from them. Every source is imported; settings
 * decide which ones count (`sources`: {id: false} turns one off). Everything that rates or lists
 * weapons reads the merged list from loadRatings(), never a single source.
 */
import { join } from "node:path";
import { paths, readJson, readJsonCached, readShipped, writeJson } from "../config.js";
import { normalizeName, stripReissue, weaponHashesByName, type Manifest } from "../bungie/manifest.js";
import type { Settings, Tier } from "../rating/settings.js";
import { groupBy } from "../util.js";
import { aegisSource } from "./aegis.js";
import { COLUMNS, noPicks, type ColumnKey, type RatingSource, type SourceData, type SourceWeapon } from "./ratingSource.js";
import { spaceMonkeySource } from "./spaceMonkey.js";

/** In the order the page lists them. */
export const RATING_SOURCES: RatingSource[] = [aegisSource, spaceMonkeySource];

export const TIER_POINTS: Record<Tier, number> = { S: 100, A: 85, B: 70, C: 50, D: 30 };
const GRADE_POINTS = { E: 20, F: 10 } as const;
/** Lowest points of each tier: halfway to the next one down, so a tie between two tiers goes to the higher. */
const TIER_FLOOR: [Tier, number][] = [["S", 92.5], ["A", 77.5], ["B", 60], ["C", 40]];
const tierFor = (points: number): Tier => TIER_FLOOR.find(([, floor]) => points >= floor)?.[0] ?? "D";
/** The top of a tier in a source's own ranking is worth this many points more than its bottom. */
const RANK_BONUS = 5;

/** What one source says about a weapon, kept beside the merged rating to explain it. */
export interface Opinion {
  id: string;
  label: string;
  tier: Tier;
  grade?: "E" | "F";
  rank: number | null;
  tab: string;
  season: string;
  notes: string;
  summary?: string;
  /** Every perk and masterwork this source recommends. */
  picks: string[];
}

/** A weapon as every source that counts sees it together. */
export interface RatedWeapon {
  name: string;
  hashes: number[];
  type: string;
  element: string;
  frame: string;
  source: string;
  /** Average of the sources' tiers. */
  tier: Tier;
  /** The same average in points (0-100, up to 5 more for a high rank), to order weapons inside a tier. */
  points: number;
  /** Place among all rated weapons of its type; equal points share a place. */
  rank: number;
  recommended: Record<ColumnKey, string[]>;
  tags: string[];
  by: Opinion[];
}

export interface Ratings {
  weapons: RatedWeapon[];
  /** The sources that were merged. */
  sources: { id: string; label: string }[];
}

const file = (id: string) => join(paths.sourcesDir, `${id}.json`);
interface Saved extends SourceData {
  version?: number;
}
const loadSource = (s: RatingSource): SourceData | null => {
  const d = readJsonCached<Saved | null>(file(s.id), null);
  return d?.version === s.version ? d : null;
};

/** The sources that count: all of them unless switched off. With every one off there would be no ratings, so then all count. */
export function enabledSources(settings: Pick<Settings, "sources"> | null): RatingSource[] {
  const on = RATING_SOURCES.filter((s) => settings?.sources[s.id] !== false);
  return on.length ? on : RATING_SOURCES;
}

/** Every source with its switch and what was last read, for the settings panel and status lines. */
export const sourceStatus = (settings: Settings) => {
  const on = new Set(enabledSources(settings));
  return RATING_SOURCES.map((s) => {
    const d = loadSource(s);
    return { id: s.id, label: s.label, url: s.url, on: on.has(s), weapons: d?.weapons.length ?? 0, importedAt: d?.importedAt ?? null, shipped: !!d?.shipped };
  });
};

/** Fill in each row's item hashes: by the linked item, then by name (with the player's own aliases). Returns the rows that match nothing. */
export function matchHashes(weapons: SourceWeapon[], m: Manifest): string[] {
  const byName = weaponHashesByName(m);
  const aliases = readJson<Record<string, string>>(join(paths.sourcesDir, "aliases.json"), {});
  const unmatched: string[] = [];
  for (const w of weapons) {
    const linked = w.itemHash ? m.items[w.itemHash] : undefined;
    const name = aliases[w.name] ?? (linked?.itemType === 3 ? linked.displayProperties.name : w.name);
    w.hashes = byName.get(normalizeName(stripReissue(name))) ?? [];
    if (!w.hashes.length) unmatched.push(`${w.name} (${w.tab})`);
    // The game's spelling, so sources that write a name differently still meet.
    else w.name = stripReissue(m.items[w.hashes[0]].displayProperties.name);
  }
  return unmatched;
}

/** Hours since the oldest import, or Infinity when a source has none. */
export const ratingsAgeHours = () => Math.max(...RATING_SOURCES.map((s) => (Date.now() - Date.parse(loadSource(s)?.importedAt ?? "1970-01-01")) / 3_600_000));

/**
 * Import every source. One that can't be read keeps its last import, or falls back to the copy shipped
 * with the app, so one broken document never stops the others. Throws only when no source has any data.
 */
export async function importRatings(m: Manifest, settings: Settings, log: (s: string) => void = () => {}, sources = RATING_SOURCES): Promise<{ id: string; label: string; data: SourceData }[]> {
  const out: { id: string; label: string; data: SourceData }[] = [];
  const save = (s: RatingSource, data: SourceData) => {
    data.unmatched = matchHashes(data.weapons, m);
    writeJson(file(s.id), { version: s.version, ...data } satisfies Saved);
    return data;
  };
  for (const s of sources) {
    log(`Importing ${s.label}'s weapon ratings...`);
    try {
      const got = await s.fetch({ manifest: m, settings, shipped: readShipped });
      if (!got.weapons.length) throw new Error("no weapons found in it");
      out.push({ id: s.id, label: s.label, data: save(s, { importedAt: new Date().toISOString(), unmatched: [], ...got }) });
    } catch (e) {
      const why = `${s.label}'s document couldn't be read (${(e as Error).message})`;
      const prev = loadSource(s);
      if (prev) {
        out.push({ id: s.id, label: s.label, data: { ...prev, warnings: [`${why}; kept the last import.`] } });
        continue;
      }
      const text = await readShipped(`${s.id}.json`).catch(() => null);
      if (text) out.push({ id: s.id, label: s.label, data: save(s, { ...(JSON.parse(text) as SourceData), shipped: true, warnings: [`${why}; using the copy that came with the app.`] }) });
      else log(`${why}, and there is no saved copy.`);
    }
  }
  if (!out.length && !sources.some(loadSource)) throw new Error("No weapon ratings could be loaded.");
  return out;
}

/** 0-1 place of each ranked row within its tab and tier: 0 is the top. Rows the source doesn't rank have none. */
function tierPositions(weapons: SourceWeapon[]) {
  const pos = new Map<SourceWeapon, number>();
  for (const list of groupBy(weapons.filter((w) => w.rank !== null), (w) => `${w.tab}|${w.tier}`).values())
    list.sort((a, b) => a.rank! - b.rank!).forEach((w, i) => pos.set(w, list.length > 1 ? i / (list.length - 1) : 0));
  return pos;
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((n, x) => n + x, 0) / xs.length : 0);
const basePoints = (w: SourceWeapon) => (w.grade ? GRADE_POINTS[w.grade] : TIER_POINTS[w.tier]);

/** One list from several: a weapon rated by more than one source gets the average, and keeps what each said. */
export function mergeRatings(sources: { id: string; label: string; weapons: SourceWeapon[] }[], m: Manifest | null = null): Ratings {
  interface Row { s: { id: string; label: string }; w: SourceWeapon; bonus: number | null }
  const byWeapon = new Map<string, Row[]>();
  for (const s of sources) {
    const pos = tierPositions(s.weapons);
    const best = new Map<string, SourceWeapon>();
    // Reissues share a name with the original; keep the source's better row.
    for (const w of s.weapons) {
      const k = normalizeName(w.name), old = best.get(k);
      if (!old || basePoints(w) > basePoints(old)) best.set(k, w);
    }
    for (const [k, w] of best) byWeapon.set(k, [...(byWeapon.get(k) ?? []), { s, w, bonus: pos.has(w) ? RANK_BONUS * (1 - pos.get(w)!) : null }]);
  }
  const weapons = [...byWeapon.values()].map((rows): RatedWeapon => {
    const first = (get: (w: SourceWeapon) => string) => rows.map((r) => get(r.w)).find(Boolean) ?? "";
    const base = mean(rows.map((r) => basePoints(r.w)));
    const hashes = [...new Set(rows.flatMap((r) => r.w.hashes))];
    const recommended = noPicks();
    // A perk is recommended when any source picks it; each is listed once.
    for (const c of COLUMNS) {
      const seen = new Set<string>();
      recommended[c] = rows.flatMap((r) => r.w.recommended[c]).filter((p) => !seen.has(normalizeName(p)) && seen.add(normalizeName(p)));
    }
    return {
      name: rows[0].w.name,
      hashes,
      type: m?.items[hashes[0]]?.itemTypeDisplayName ?? first((w) => w.tab),
      element: first((w) => w.element),
      frame: first((w) => w.frame),
      source: first((w) => w.source),
      tier: tierFor(base),
      points: Math.round((base + mean(rows.flatMap((r) => r.bonus ?? []))) * 10) / 10,
      rank: 0,
      recommended,
      tags: [...new Set(rows.flatMap((r) => r.w.tags ?? []))],
      by: rows.map(({ s, w }) => ({ id: s.id, label: s.label, tier: w.tier, grade: w.grade, rank: w.rank, tab: w.tab, season: w.season, notes: w.notes, summary: w.summary, picks: COLUMNS.flatMap((c) => w.recommended[c]) })),
    };
  });
  for (const list of groupBy(weapons, (w) => w.type).values()) {
    list.sort((a, b) => b.points - a.points || a.name.localeCompare(b.name));
    list.forEach((w, i) => (w.rank = i && list[i - 1].points === w.points ? list[i - 1].rank : i + 1));
  }
  return { weapons, sources: sources.map(({ id, label }) => ({ id, label })) };
}

let last: { inputs: unknown[]; ratings: Ratings } | null = null;

/**
 * The merged ratings of the sources that count, or of every source with `settings` null (for facts such
 * as where a weapon drops, which don't depend on the switches). Null when nothing is imported yet.
 */
export function loadRatings(settings: Settings | null, m: Manifest | null): Ratings | null {
  const list = enabledSources(settings).flatMap((s) => { const d = loadSource(s); return d ? [{ id: s.id, label: s.label, weapons: d.weapons }] : []; });
  if (!list.length) return null;
  if (!settings) return mergeRatings(list, m);
  // The same imports and switches give the same object back, so callers can tell when nothing changed.
  const inputs = [m, ...list.flatMap((x) => [x.id, x.weapons])];
  if (last?.inputs.length !== inputs.length || inputs.some((x, i) => x !== last!.inputs[i])) last = { inputs, ratings: mergeRatings(list, m) };
  return last!.ratings;
}
