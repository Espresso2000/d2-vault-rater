import { ensureDirs } from "./config.js";
import { loadManifest } from "./bungie/manifest.js";
import { loadTokens } from "./bungie/client.js";
import { fetchVault } from "./vault/fetch.js";
import { fetchWrapped } from "./vault/wrapped.js";
import { importRatings, loadRatings, ratingsAgeHours } from "./sources/ratings.js";
import { importBossDamage, loadBossDamage } from "./sources/bossDamage.js";
import { importWishlists, loadWishlists, DEFAULT_WISHLISTS } from "./sources/wishlist.js";
import { importArmorSets, loadArmorSets } from "./sources/armorSets.js";
import { loadSettings } from "./rating/settings.js";
import { rateWeapons } from "./rating/weapons.js";
import { rateArmor } from "./rating/armor.js";
import { writeSite } from "./report/site.js";
import { planDimActions, type DimPlan } from "./dim/actions.js";
import { buildSourceLookup, importActivityLoot, loadActivityLoot } from "./sources/activities.js";
import { rateActivities } from "./rating/activities.js";
import { buildCatalogue } from "./rating/catalogue.js";
import { planEncounters } from "./rating/encounters.js";
import { fetchDimData, withDimKeep } from "./dim/sync.js";

/** The same steps the AI runs through the MCP tools, as plain functions for the local app. */

export function loggedIn(): boolean {
  const t = loadTokens();
  return !!t && Date.now() < t.refresh_expires_at;
}

/** Hours since the oldest rating source was imported, or Infinity if one is missing. */
export function sourcesAgeHours(): number {
  // Loot imported before clears were counted has no activity hashes: import it again.
  if (loadActivityLoot()?.activities.some((a) => !a.hashes)) return Infinity;
  const dates = [loadWishlists()?.importedAt, loadArmorSets()?.importedAt, loadActivityLoot()?.importedAt, loadBossDamage()?.importedAt];
  if (dates.some((d) => !d)) return Infinity;
  return Math.max(ratingsAgeHours(), ...dates.map((d) => (Date.now() - Date.parse(d!)) / 3_600_000));
}

export async function refreshSources(log: (s: string) => void = () => {}) {
  const settings = loadSettings();
  log("Downloading the Destiny manifest (first run takes a minute)...");
  const manifest = await loadManifest();
  const ratings = await importRatings(manifest, settings, log);
  for (const r of ratings) for (const x of r.data.warnings) log(x);
  log("Importing Aegis's Boss Damage sheet...");
  await importBossDamage();
  log("Importing community wishlists...");
  const wl = await importWishlists(settings.wishlists.length ? settings.wishlists : DEFAULT_WISHLISTS);
  log("Importing armor set tiers...");
  const sets = await importArmorSets().catch(() => null);
  log("Mapping raid and dungeon loot...");
  const acts = await importActivityLoot(manifest, loadRatings(null, manifest), sets ?? loadArmorSets()).catch(() => null);
  return { ratings: ratings.map((r) => ({ label: r.label, weapons: r.data.weapons.length, unmatched: r.data.unmatched })), rolls: wl.rolls.length, sets: sets ? Object.keys(sets.sets).length : 0, activities: acts?.activities.length ?? 0 };
}

export interface ReportResult {
  file: string;
  plan: DimPlan;
  weapons: { total: number; shard: number };
  armor: { total: number; shard: number };
}

/** Read the vault, rate it, draft a dry-run lock plan, and write the interactive report. */
export async function buildReport(log: (s: string) => void = () => {}): Promise<ReportResult> {
  ensureDirs();
  if (sourcesAgeHours() > 24) await refreshSources(log);
  const saved = loadSettings();
  const manifest = await loadManifest();
  const ratings = loadRatings(saved, manifest);
  if (!ratings) throw new Error("No weapon ratings could be loaded.");
  // Wrapped only needs the manifest: fetch it alongside the vault instead of after rating.
  const wrappedP = fetchWrapped(manifest).catch(() => null);
  log("Reading your vault...");
  // The vault and DIM are separate services: read them at the same time.
  let dimError: string | null = null;
  const wantDim = saved.dim.tags || saved.dim.loadouts;
  if (wantDim) log(`Reading DIM ${[saved.dim.tags && "tags", saved.dim.loadouts && "loadouts"].filter(Boolean).join(" and ")}...`);
  const [vault, dim] = await Promise.all([fetchVault(), wantDim ? fetchDimData(saved.dim).catch((e) => ((dimError = (e as Error).message), null)) : null]);
  if (dimError) log(`DIM data skipped: ${dimError}`);
  const settings = withDimKeep(saved, dim);
  log("Rating weapons and armor...");
  const w = rateWeapons(vault.weapons, { manifest, ratings, wishlists: loadWishlists() }, settings);
  const a = rateArmor(vault, settings, loadArmorSets());
  const plan = planDimActions(vault, w, a, settings);
  log("Fetching your account stats for Wrapped and your clears...");
  const wrapped = await wrappedP;
  const loot = loadActivityLoot();
  const activities = loot ? rateActivities(loot, ratings, w.ratings, a.ratings, loadArmorSets(), wrapped?.activityStats) : [];
  log("Writing the report (downloading images the first time)...");
  const sourceOf = await buildSourceLookup(manifest, loadRatings(null, manifest), loot);
  const { file } = await writeSite(w, a, { vaultSize: vault.weapons.length + vault.armor.length, settings, searches: plan.searches, vault, wrapped, activities, sourceOf, catalogue: buildCatalogue(manifest, ratings, sourceOf), encounters: planEncounters(w.ratings), dim, dimError, plan });
  return {
    file,
    plan,
    weapons: { total: w.ratings.length, shard: w.ratings.filter((r) => r.verdict === "shard").length },
    armor: { total: a.ratings.length, shard: a.ratings.filter((r) => r.verdict === "shard").length },
  };
}
