/**
 * Rating sources in the browser. The weapon rating documents, the armor set sheets and the voltron
 * wishlist all allow cross-origin reads, so they refresh live once a day like the local app. If one
 * can't be read, the copy shipped with the site is used instead (public/data/ratings for weapon
 * ratings, public/data/sources.json for armor sets).
 */
import { importRatings, loadRatings, ratingsAgeHours } from "../../src/sources/ratings.js";
import { importArmorSets, loadArmorSets, armorSetsFile, type ArmorSetData } from "../../src/sources/armorSets.js";
import { parseWishlist, loadWishlists, wishlistFile, DEFAULT_WISHLISTS, type WishRoll } from "../../src/sources/wishlist.js";
import { importBossDamage, loadBossDamage } from "../../src/sources/bossDamage.js";
import { importActivityLoot, loadActivityLoot } from "../../src/sources/activities.js";
import { writeJson } from "./shims/config";
import type { Manifest } from "./shims/manifest";
import type { Settings } from "../../src/rating/settings.js";

const ageHours = (iso?: string) => (iso ? (Date.now() - Date.parse(iso)) / 3_600_000 : Infinity);

let snapshot: Promise<{ armorSets: ArmorSetData } | null> | null = null;
const loadSnapshot = () => (snapshot ??= fetch("data/sources.json").then((r) => (r.ok ? r.json() : null)).catch(() => null));

export interface SourceStatus {
  wishlist: string;
  armorSets: string;
  warnings: string[];
}

export async function ensureSources(m: Manifest, settings: Settings, log: (s: string) => void, force = false): Promise<SourceStatus> {
  const warnings: string[] = [];
  const stale = (iso?: string) => force || ageHours(iso) > 24;

  if (force || ratingsAgeHours() > 24) for (const r of await importRatings(m, settings, log)) warnings.push(...r.data.warnings);

  if (stale(loadBossDamage()?.importedAt)) {
    log("Importing Aegis's Boss Damage sheet…");
    await importBossDamage();
  }

  const wl = loadWishlists();
  if (stale(wl?.importedAt)) {
    log("Importing the community wishlist (voltron)…");
    try {
      const urls = settings.wishlists.length ? settings.wishlists : DEFAULT_WISHLISTS;
      const rolls: WishRoll[] = [];
      for (const u of urls) {
        const res = await fetch(u);
        if (!res.ok) throw new Error(`${u} -> ${res.status}`);
        // Notes are dropped: the rater only reads perks, and notes make the cache ~10x bigger.
        for (const r of parseWishlist(await res.text())) rolls.push({ itemHash: r.itemHash, perks: r.perks, trash: r.trash, notes: "" });
      }
      writeJson(wishlistFile(), { importedAt: new Date().toISOString(), sources: urls, rolls });
    } catch (e) {
      warnings.push(`Wishlist: ${(e as Error).message}`);
    }
  }

  let sets = loadArmorSets();
  if (stale(sets?.importedAt)) {
    log("Importing armor set tiers…");
    try {
      sets = await importArmorSets();
    } catch (e) {
      warnings.push(`Armor sets: ${(e as Error).message}`);
    }
  }
  if (!sets) {
    const snap = await loadSnapshot();
    if (snap?.armorSets) writeJson(armorSetsFile(), (sets = snap.armorSets));
  }

  const loot = loadActivityLoot();
  // Loot imported before clears were counted has no activity hashes: import it again.
  if (stale(loot?.importedAt) || loot?.manifestVersion !== m.version || loot.activities.some((a) => !a.hashes)) {
    log("Mapping raid and dungeon loot…");
    await importActivityLoot(m, loadRatings(null, m), sets).catch((e) => warnings.push(`Raid and dungeon loot: ${(e as Error).message}`));
  }

  const when = (iso?: string) => (iso ? new Date(iso).toLocaleString() : "not loaded");
  return { wishlist: when(loadWishlists()?.importedAt), armorSets: when(loadArmorSets()?.importedAt), warnings };
}
