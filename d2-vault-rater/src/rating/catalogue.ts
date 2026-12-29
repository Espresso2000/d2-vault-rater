/**
 * Every rated weapon in the game, owned or not: what it is, its merged rating, the recommended perks
 * and where it drops. The page works out from it what you still need (Chase Weapons), and takes each
 * owned weapon's reviews from it.
 */
import { normalizeName, type Manifest } from "../bungie/defs.js";
import type { WeaponSource } from "../sources/activities.js";
import type { Opinion, Ratings } from "../sources/ratings.js";
import { COLUMNS, type ColumnKey } from "../sources/ratingSource.js";
import { describeWeapon, poolOf } from "../vault/decode.js";
import type { PoolColumn } from "../vault/types.js";
import type { Tier } from "./settings.js";

type Perk = PoolColumn["perks"][number];

export interface CatalogueWeapon extends ReturnType<typeof describeWeapon> {
  name: string;
  hash: number;
  tier: Tier;
  rank: number;
  points: number;
  by: Opinion[];
  /** Recommended perks the weapon can roll, by column. */
  picks: Partial<Record<ColumnKey, Perk[]>>;
  /** Recommended masterworks. */
  masterwork: string[];
  source: WeaponSource;
}

export function buildCatalogue(m: Manifest, ratings: Ratings, sourceOf: (hash: number, name: string) => WeaponSource): CatalogueWeapon[] {
  return ratings.weapons.flatMap((w) => {
    // Reissues share a name: take the version that can roll the most of the recommended perks.
    const versions = w.hashes.filter((h) => m.items[h]).map((hash) => {
      const can = new Map(poolOf(m, m.items[hash]).flatMap((c) => c.perks.map((p) => [normalizeName(p.name), p] as const)));
      const picks: CatalogueWeapon["picks"] = {};
      for (const k of COLUMNS) {
        const list = k === "masterwork" ? [] : w.recommended[k].flatMap((n) => can.get(normalizeName(n)) ?? []);
        if (list.length) picks[k] = list;
      }
      return { hash, picks, n: Object.values(picks).reduce((s, l) => s + l.length, 0) };
    });
    if (!versions.length) return [];
    const { hash, picks } = versions.reduce((a, b) => (b.n > a.n ? b : a));
    return [{ name: w.name, hash, ...describeWeapon(m, m.items[hash]), tier: w.tier, rank: w.rank, points: w.points, by: w.by, picks, masterwork: w.recommended.masterwork, source: sourceOf(hash, w.name) }];
  });
}
