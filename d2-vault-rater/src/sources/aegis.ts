/** Aegis's Endgame Analysis sheet: a rating source, plus the perk list the weapon roles use. */
import { join } from "node:path";
import { paths, readJsonCached, writeJson } from "../config.js";
import type { Tier } from "../rating/settings.js";
import { gvizCsvUrl, parseCsv } from "./csv.js";
import { noPicks, TIERS, withMovement, type ColumnKey, type FetchContext, type RatingSource, type SourceWeapon } from "./ratingSource.js";

export const AEGIS_SHEET_ID = "1JM-0SlxVDAi-C6rGVlLxa-J1WGewEeL8Qvq4htWZHhY";
/** Gid of the "Exotic Weapons" tab, imported even if the htmlview tab list misses it. */
export const AEGIS_EXOTIC_TAB = { name: "Exotic Weapons", gid: "1789798057" };

/** One row of the sheet's Perks tab. */
export interface AegisPerk {
  name: string;
  season: string;
  /** Lowercased: utility, sustained, burst, splash, spree, refill, reload, ammo, overflow, ability, pvp... */
  tags: string[];
  trigger: string;
  effect: string;
  usage: string;
  tier: Tier | "E" | "F";
}

export interface AegisPerkData {
  importedAt: string;
  perks: AegisPerk[];
}

export const aegisPerksFile = () => join(paths.sourcesDir, "aegis-perks.json");
/** Gid of the "Perks" tab, used when the htmlview tab list misses it. */
export const AEGIS_PERKS_TAB = { name: "Perks", gid: "1589555995" };

type Field = "name" | "season" | "element" | "frame" | "source" | "notes" | "rank" | "tier" | ColumnKey;

/** Map a header cell (gviz joins stacked header rows, e.g. "PERKS Barrel") to a field. */
export function headerField(h: string): Field | null {
  const s = h.toLowerCase().replace(/[^\w# ]+/g, " ").trim();
  const last = s.split(/\s+/).slice(-2).join(" ");
  if (/^#$|\brank\b/.test(last) || s.endsWith("#")) return "rank";
  if (/\btier\b/.test(last)) return "tier";
  if (/\bperk 1\b|\bperk1\b/.test(last)) return "perk1";
  if (/\bperk 2\b|\bperk2\b/.test(last)) return "perk2";
  if (/\borigin\b/.test(last)) return "origin";
  if (/\bmw\b|masterwork/.test(last)) return "masterwork";
  if (/\bmag|\barrow|\bbattery|\bguard|\bbolt/.test(last)) return "magazine";
  if (/\bbarrel|\bscope|\bsight|\bhaft|\bblade|\bstring|\blauncher|\btube/.test(last)) return "barrel";
  if (/\bnotes?\b/.test(last)) return "notes";
  if (/\bseason\b/.test(last)) return "season";
  if (/\benergy\b|\belement\b/.test(last)) return "element";
  if (/\bframe\b|\barchetype\b/.test(last)) return "frame";
  if (/\bsource\b/.test(last)) return "source";
  if (/\bname\b/.test(last)) return "name";
  return null;
}

const splitCell = (v: string) =>
  v
    .split(/\r?\n|\s*\/\s*/)
    .map((x) => x.trim())
    .filter(Boolean);

const splitTags = (v: string) => v.toLowerCase().split(/\r?\n|\s*[,/]\s*/).map((x) => x.trim()).filter(Boolean);

/** Parse one tab's CSV. Returns null when the tab is not a weapon tier tab. */
export function parseAegisTab(tab: string, csv: string): SourceWeapon[] | null {
  const rows = parseCsv(csv);
  const headerAt = rows.findIndex((r) => {
    const f = r.map(headerField);
    return f.includes("tier") && f.includes("perk1") && f.includes("name");
  });
  if (headerAt < 0) return null;
  const fields = rows[headerAt].map(headerField);
  const out: SourceWeapon[] = [];
  for (const r of rows.slice(headerAt + 1)) {
    const get = (f: Field) => r[fields.indexOf(f)] ?? "";
    // Reissues carry a second line in the name cell ("Prosecutor\nRotN version"); match on the first line.
    const [name = "", ...version] = get("name").trim().split(/\s*\n\s*/);
    const tier = get("tier").trim().toUpperCase() as Tier;
    if (!name || !TIERS.includes(tier)) continue;
    const rank = parseInt(get("rank"), 10);
    const notes = [...version, get("notes").trim()].filter(Boolean).join(". ");
    const tags = withMovement([], notes);
    out.push({
      tab,
      name,
      season: get("season").trim(),
      element: get("element").trim(),
      frame: get("frame").trim(),
      source: get("source").trim(),
      recommended: {
        barrel: splitCell(get("barrel")),
        magazine: splitCell(get("magazine")),
        masterwork: splitCell(get("masterwork")),
        perk1: splitCell(get("perk1")),
        perk2: splitCell(get("perk2")),
        origin: splitCell(get("origin")),
      },
      notes,
      ...(tags.length ? { tags } : {}),
      rank: Number.isFinite(rank) ? rank : null,
      tier,
      hashes: [],
    });
  }
  return out;
}

/**
 * Parse the "Exotic Weapons" tab. It has no perk columns and grades S to F, so it is not a tier tab:
 * E and F rows are kept as tier D with `grade` set, and the Usage cell becomes the notes.
 */
export function parseAegisExotics(tab: string, csv: string): SourceWeapon[] | null {
  const rows = parseCsv(csv);
  const norm = (c: string) => c.toLowerCase().replace(/[^\w ]+/g, " ").trim().split(/\s+/).slice(-1)[0] ?? "";
  const headerAt = rows.findIndex((r) => {
    const c = r.map(norm);
    return c.includes("name") && c.includes("tier") && c.includes("usage");
  });
  if (headerAt < 0) return null;
  const cols = rows[headerAt].map(norm);
  const out: SourceWeapon[] = [];
  for (const r of rows.slice(headerAt + 1)) {
    const get = (k: string) => (r[cols.indexOf(k)] ?? "").trim();
    const name = get("name");
    const raw = get("tier").toUpperCase();
    if (!name || !/^[SABCDEF]$/.test(raw)) continue;
    const below = raw === "E" || raw === "F";
    out.push({
      tab,
      name,
      season: get("season"),
      element: "",
      // The exotic tab's "type" column is the ammo slot (primary, special, power), not a frame.
      frame: "",
      source: "",
      recommended: noPicks(),
      notes: get("usage"),
      tags: withMovement(splitTags(get("tags")), get("usage")),
      rank: null,
      tier: below ? "D" : (raw as Tier),
      ...(below ? { grade: raw as "E" | "F" } : {}),
      hashes: [],
    });
  }
  return out;
}

/**
 * Parse the "Perks" tab (name, season, tags, trigger, effect, ..., usage, #, tier). A picture column
 * in front shares the "Name" header, so the last name column is the real one.
 */
export function parseAegisPerks(csv: string): AegisPerk[] | null {
  const rows = parseCsv(csv);
  const norm = (c: string) => c.toLowerCase().replace(/[^\w ]+/g, " ").trim().split(/\s+/).slice(-1)[0] ?? "";
  const headerAt = rows.findIndex((r) => {
    const c = r.map(norm);
    return c.includes("name") && c.includes("tier") && c.includes("trigger");
  });
  if (headerAt < 0) return null;
  const cols = rows[headerAt].map(norm);
  const out: AegisPerk[] = [];
  for (const r of rows.slice(headerAt + 1)) {
    const get = (k: string) => (r[k === "name" ? cols.lastIndexOf(k) : cols.indexOf(k)] ?? "").trim();
    const name = get("name");
    const tier = get("tier").toUpperCase();
    if (!name || !/^[SABCDEF]$/.test(tier)) continue;
    out.push({ name, season: get("season"), tags: splitTags(get("tags")), trigger: get("trigger"), effect: get("effect"), usage: get("usage"), tier: tier as AegisPerk["tier"] });
  }
  return out;
}

/** Find tab names and gids in the sheet's public htmlview page. */
export function parseTabList(html: string): { name: string; gid: string }[] {
  const seen = new Map<string, string>();
  for (const m of html.matchAll(/name:\s*"((?:[^"\\]|\\.)*)"[^}]*?gid:\s*"(\d+)"/g)) seen.set(m[2], JSON.parse(`"${m[1]}"`));
  for (const m of html.matchAll(/id="sheet-button-(\d+)"[^>]*>\s*<a[^>]*>([^<]+)<\/a>/g)) if (!seen.has(m[1])) seen.set(m[1], m[2].trim());
  return [...seen].map(([gid, name]) => ({ gid, name }));
}

async function getText(url: string): Promise<string> {
  const res = await fetch(url, { redirect: "follow" });
  if (!res.ok) throw new Error(`GET ${url} -> ${res.status}`);
  return res.text();
}

/**
 * Read every weapon tab of the sheet. Tabs come from the htmlview page, plus any listed in settings
 * (`aegisTabs`) in case Google changes that page. The perk list is saved on the side.
 */
async function fetchAegis({ settings }: FetchContext): Promise<{ weapons: SourceWeapon[]; warnings: string[] }> {
  const warnings: string[] = [];
  let tabs: { name: string; gid: string }[] = [];
  try {
    tabs = parseTabList(await getText(`https://docs.google.com/spreadsheets/d/${AEGIS_SHEET_ID}/htmlview`));
  } catch (e) {
    warnings.push(`Could not list tabs: ${(e as Error).message}`);
  }
  for (const t of [AEGIS_EXOTIC_TAB, ...settings.aegisTabs]) if (!tabs.some((x) => x.gid === t.gid)) tabs.push(t);

  const weapons: SourceWeapon[] = [];
  for (const t of tabs) {
    try {
      const csv = await getText(gvizCsvUrl(AEGIS_SHEET_ID, t.gid));
      // Only the exotic tab is read by its looser header: the Perks, Aspects and Fragments tabs share it.
      weapons.push(...((t.gid === AEGIS_EXOTIC_TAB.gid ? parseAegisExotics(t.name, csv) : parseAegisTab(t.name, csv)) ?? []));
    } catch (e) {
      warnings.push(`Tab ${t.name}: ${(e as Error).message}`);
    }
  }
  // Without the tab list only the exotic tab is left: that is a failed read, not a short list.
  if (!weapons.some((w) => w.tab !== AEGIS_EXOTIC_TAB.name)) throw new Error(warnings[0] ?? "no weapon tabs found");
  // The perk list is kept apart from the weapons; when it can't be read the previous one stays.
  try {
    const t = tabs.find((x) => x.name === AEGIS_PERKS_TAB.name) ?? AEGIS_PERKS_TAB;
    const perks = parseAegisPerks(await getText(gvizCsvUrl(AEGIS_SHEET_ID, t.gid)));
    if (perks?.length) writeJson(aegisPerksFile(), { importedAt: new Date().toISOString(), perks } satisfies AegisPerkData);
    else warnings.push("Perks tab: no rows found; kept the previous perk list.");
  } catch (e) {
    warnings.push(`Perks tab: ${(e as Error).message}; kept the previous perk list.`);
  }
  return { weapons, warnings };
}

export const aegisSource: RatingSource = {
  id: "aegis",
  label: "Aegis",
  url: `https://docs.google.com/spreadsheets/d/${AEGIS_SHEET_ID}`,
  version: 2,
  fetch: fetchAegis,
};

export function loadAegisPerks(): AegisPerk[] {
  return readJsonCached<AegisPerkData | null>(aegisPerksFile(), null)?.perks ?? [];
}
