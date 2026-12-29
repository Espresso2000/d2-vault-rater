/**
 * What a weapon rating source is. A source only has to download its document and turn it into rows;
 * ratings.ts does the rest the same way for every source: caching, the copy shipped with the app when
 * the document can't be read, matching rows to items, and merging all sources into one rating.
 *
 * To add a source: write a module that exports a RatingSource and add it to RATING_SOURCES in ratings.ts.
 */
import type { Manifest } from "../bungie/defs.js";
import type { Settings, Tier } from "../rating/settings.js";

export const TIERS: readonly Tier[] = ["S", "A", "B", "C", "D"];
export const COLUMNS = ["barrel", "magazine", "masterwork", "perk1", "perk2", "origin"] as const;
export type ColumnKey = (typeof COLUMNS)[number];

/** What one source says about one weapon. */
export interface SourceWeapon {
  name: string;
  /** The tab or section it is listed under. */
  tab: string;
  season: string;
  element: string;
  frame: string;
  /** Where the weapon drops, when the source says. */
  source: string;
  recommended: Record<ColumnKey, string[]>;
  notes: string;
  /** One line on why it has this tier, for sources whose notes are long. */
  summary?: string;
  /** Place within its tab, when the source ranks weapons inside a tier. */
  rank: number | null;
  tier: Tier;
  /** Grade below D ("E" or "F"); `tier` is clamped to D for those. */
  grade?: "E" | "F";
  /** Lowercased uses the source tags it with ("dps", "roam", "boss", "add clear", "movement", ...). */
  tags?: string[];
  /** Item hash the source links to, when it links one: matched before the name. */
  itemHash?: number;
  /** Manifest hashes of this weapon, filled in after the import (empty when unmatched). */
  hashes: number[];
}

export const noPicks = (): Record<ColumnKey, string[]> => ({ barrel: [], magazine: [], masterwork: [], perk1: [], perk2: [], origin: [] });

/** Adds the "movement" tag when the notes call it a movement weapon ("non-movement" and "movement-focused" don't count). */
export const withMovement = (tags: string[], notes: string) => (!tags.includes("movement") && /(?<!non-)\bmovement\b(?!-)/i.test(notes) ? [...tags, "movement"] : tags);

/** A source's saved import. */
export interface SourceData {
  importedAt: string;
  weapons: SourceWeapon[];
  unmatched: string[];
  warnings: string[];
  /** True when this is the copy shipped with the app, because the document couldn't be read. */
  shipped?: boolean;
}

export interface FetchContext {
  manifest: Manifest;
  settings: Settings;
  /** Reads a file shipped with the app under data/ratings, or null. */
  shipped: (name: string) => Promise<string | null>;
}

export interface RatingSource {
  /** Names its cache file, its shipped copy and its switch in settings. */
  id: string;
  /** What the page calls it. */
  label: string;
  /** The document, for people. */
  url: string;
  /** Raise when the parser changes, so older saved imports are read again. */
  version: number;
  /** Download and parse the document. Throw when it can't be read. */
  fetch(ctx: FetchContext): Promise<{ weapons: SourceWeapon[]; warnings: string[] }>;
}
