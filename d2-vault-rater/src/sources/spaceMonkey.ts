/**
 * SpaceMonkey's Weapon Guide: a Google Doc of written reviews, newest section first. It has no tiers,
 * so those come from a table shipped with the app (space-monkey-tiers.csv), read out of the reviews;
 * the perks, notes and sections come from the document itself. Everything in its "My Favorites" list is S.
 */
import { normalizeName, stripReissue, weaponHashesByName } from "../bungie/defs.js";
import type { Tier } from "../rating/settings.js";
import { parseCsv } from "./csv.js";
import { noPicks, TIERS, withMovement, type ColumnKey, type FetchContext, type RatingSource, type SourceWeapon } from "./ratingSource.js";

const DOC = "https://docs.google.com/document/d/1KGxePntz2loCYlAhdKm0fJyyf_YURJ1Zd7L1smsu4-c";
/** The tiers read out of the reviews: Weapon, Type, Tier, Season, Section, Reason. Edit it to change a call. */
const TIERS_FILE = "space-monkey-tiers.csv";

export interface GuideEntry {
  name: string;
  hash: number;
  type: string;
  element: string;
  frame: string;
  /** Heading it is under, e.g. "EDZ Weapons". */
  section: string;
  /** Season number. A heading that doesn't say has the one of the section above it, which is as new or newer. */
  season: string;
  /** Where it drops, for the sections of the final update, which are named after it. */
  source: string;
  recommended: Record<ColumnKey, string[]>;
  notes: string;
}

/** Markdown marks and escapes off, links down to their text. */
const plain = (s: string) =>
  s.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/\\([^a-z0-9\s])/gi, "$1").replace(/\*\*|~~|\*(?=\S)|(?<=\S)\*/g, "").replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, " ").trim();

const ENTRY = /^\**\[(.+?)\]\(https?:\/\/(?:www\.)?light\.gg\/db\/items\/(\d+)[^)]*\)(.*)$/;
const LABEL: Record<string, ColumnKey> = { "column 1": "barrel", "column 2": "magazine", "perk 1": "perk1", "perk 2": "perk2", masterwork: "masterwork" };
/** "PvE Recommended Perks:", "Perks:", "Curated Roll:": the line above a list of perks. */
const LIST_TITLE = /\b(perks|rolls?)\s*:$/i;

/** Every weapon review in the document, in its order (newest first). Reads Google's Markdown export. */
export function parseGuide(md: string): GuideEntry[] {
  const out: GuideEntry[] = [];
  let part = "", section = "", season = "", cur: GuideEntry | null = null, pvp = false;
  // Where a whole section is set as headings, the next section's title can end up at the end of its last review.
  for (const raw of md.replace(/^(## .{80,}?[.!?])\s+((?:[A-Z][\w'’]*|of|the|and|&)(?: (?:[A-Z][\w'’]*|of|the|and|&))* Weapons)\s*$/gm, "$1\n## $2").split(/\r?\n/)) {
    // Some sections have every line, list items included, set as a heading.
    const line = raw.replace(/^\s*(\*\s+)?#{1,6}\s+/, "$1").replace(/\s*\{#[^}]*\}\s*$/, "").trim();
    const head = raw.match(/^(#{1,2})\s/)?.[1].length;
    const e = line.match(ENTRY);
    if (e) {
      // " - Hand Cannon - Solar, Adaptive Frame"
      const parts = plain(e[3]).replace(/^-\s*/, "").split(/\s*-\s+/);
      const about = parts.length > 1 ? parts.pop()! : "", type = parts.join("-").trim();
      const [element = "", ...frame] = about.split(/\s*,\s*/);
      cur = {
        name: stripReissue(plain(e[1])).replace(/ \(.*\)$/, ""), hash: Number(e[2]), type, element, frame: frame.join(", ").replace(/ Frame$/i, ""),
        section: section || part, season,
        source: /^Final Update/.test(part) && section ? [/Monument of Triumph/.test(part) ? "Monument of Triumph" : "", section.replace(/ Weapons$/, "")].filter(Boolean).join(" · ") : "",
        recommended: noPicks(), notes: "",
      };
      pvp = false;
      out.push(cur);
      continue;
    }
    if (head && (head === 1 || /Weapons|Ops/.test(line)) && (head === 1 || line.length < 60 || /Origin Trait/.test(line))) {
      const title = plain(line).replace(/\s*Origin Trait\s*:.*$/, "");
      if (!title) continue;
      if (head === 1) (part = title), (section = "");
      else section = title;
      season = `${part} ${section}`.match(/\bS(\d\d)\b/)?.[1] ?? season;
      cur = null;
      continue;
    }
    if (!cur || !line) continue;
    const text = plain(line);
    const item = text.replace(/^\*\s*/, "").match(/^([\w ]+?)\s*:\s*(.*)$/);
    const col = item && LABEL[item[1].toLowerCase()];
    if (col) {
      // The guide is read for PvE, like the rest of the rating: PvP rolls are left out.
      if (!pvp) cur.recommended[col].push(...splitPerks(item[2]).filter((p) => !cur!.recommended[col].includes(p)));
    } else if (LIST_TITLE.test(text) && text.length < 60) pvp = /pvp/i.test(text);
    else if (!/^\*\s/.test(line) && text) cur.notes += (cur.notes ? "\n" : "") + text;
  }
  return out;
}

/** Shorthand the guide uses for perks, as the game spells them. */
const SHORTHAND: [RegExp, string][] = [[/^Alloy Mag$/i, "Alloy Magazine"], [/^Bait & Switch$/i, "Bait and Switch"], [/^Autoloading/i, "Auto-Loading"]];
const splitPerks = (s: string) => s.split(/\s*(?:,|\/|\+|;|>|=|\bor\b)\s*/i).map((p) => SHORTHAND.reduce((x, [from, to]) => x.replace(from, to), p.replace(/\(.*?\)|[*.\]]/g, "").trim())).filter((p) => p && p.length < 40);

export interface GuideTier { tier: Tier; season: number; reason: string }

/** The tier table by weapon name. */
export function parseTiers(csv: string): Map<string, GuideTier> {
  const [, ...rows] = parseCsv(csv);
  return new Map(rows.filter((r) => TIERS.includes(r[2] as Tier)).map(([name, , tier, season, , reason = ""]) => [normalizeName(name), { tier: tier as Tier, season: Number(season), reason }]));
}

/** The names in the guide's "My Favorites" section, with its headings and "n/a"s: callers keep the ones that are weapons. */
export function parseFavorites(md: string): string[] {
  const [, section = ""] = md.split(/^# \**My Favou?rites\b.*$/im);
  // "**Compact Defender** w/Repulsor Brace **\=** **\*Evening SI4** w/Heal Clip"
  return section.split(/^# /m)[0].split("\n").flatMap((l) => plain(l).split(/\s*[>=]\s*/)).map((x) => x.replace(/^[*$\s]+/, "").replace(/\s*\bw\/.*$/, "").trim()).filter(Boolean);
}

/**
 * The reviews that have a tier. A weapon reviewed more than once keeps its newest review, and reviews
 * older than anything in the table are left out: they describe a game that has since changed.
 * A favorite is always S, with or without a review.
 */
export function rateGuide(entries: GuideEntry[], tiers: Map<string, GuideTier>, favorites: string[] = []): { weapons: SourceWeapon[]; warnings: string[] } {
  const oldest = Math.min(...[...tiers.values()].map((t) => t.season));
  const weapons: SourceWeapon[] = [], untiered: string[] = [];
  const seen = new Set<string>();
  const favorite = new Map(favorites.map((name) => [normalizeName(name), name]));
  const FAVORITE = "One of Space Monkey's favorites.";
  for (const e of entries) {
    const key = normalizeName(e.name);
    if (seen.has(key)) continue;
    seen.add(key);
    const fav = favorite.has(key) && Number(e.season) >= oldest;
    const t = tiers.get(key) ?? (fav ? { tier: "S" as Tier, season: Number(e.season), reason: "" } : undefined);
    if (t) favorite.delete(key);
    // No tier yet, or a newer review than the one the tier was read from.
    if ((!t && Number(e.season) >= oldest) || (t && Number(e.season) > t.season)) untiered.push(e.name);
    if (!t) continue;
    const tags = withMovement([], e.notes);
    weapons.push({
      name: e.name, tab: e.section, season: e.season, element: e.element, frame: e.frame, source: e.source, recommended: e.recommended,
      summary: fav ? `${FAVORITE} ${t.reason}`.trim() : t.reason, notes: e.notes, ...(tags.length ? { tags } : {}), rank: null, tier: fav ? "S" : t.tier, itemHash: e.hash, hashes: [],
    });
  }
  // The ones without a current review, such as exotics.
  for (const name of favorite.values())
    weapons.push({ name, tab: "My Favorites", season: "", element: "", frame: "", source: "", recommended: noPicks(), summary: FAVORITE, notes: "", rank: null, tier: "S", hashes: [] });
  return { weapons, warnings: untiered.length ? [`${untiered.length} new reviews have no tier yet in ${TIERS_FILE}: ${untiered.slice(0, 8).join(", ")}${untiered.length > 8 ? "…" : ""}`] : [] };
}

export const spaceMonkeySource: RatingSource = {
  id: "space-monkey",
  label: "Space Monkey",
  url: DOC,
  version: 2,
  async fetch({ manifest, shipped }: FetchContext) {
    const tiers = await shipped(TIERS_FILE);
    if (!tiers) throw new Error(`${TIERS_FILE} is missing`);
    const res = await fetch(`${DOC}/export?format=md`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const md = await res.text(), known = weaponHashesByName(manifest);
    return rateGuide(parseGuide(md), parseTiers(tiers), parseFavorites(md).filter((name) => known.has(normalizeName(name))));
  },
};
