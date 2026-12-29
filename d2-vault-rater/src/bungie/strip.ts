/**
 * Cuts Bungie's manifest tables down to the fields the rater reads. The full item table is ~200 MB;
 * the stripped one is a few MB. The Node rater caches stripped tables per game version, and the web
 * app ships and stores them (see web/src/strip.ts).
 */

/** Bumped when stripped tables gain fields, so caches made by an older format are rebuilt. 2: plug icons. 3: plug descriptions. 4: stat icons. 5: weapon base stats. 6: weapon mod plug sets. 7: weapon breaker type. 8: plug breaker type. 9: weapon shaders, ornaments, mementos, trackers and shaped plugs (for the browser). 10: weapon perk sockets' plug sets, and the plug set table, for the full perk pool. 11: perks listed on the socket itself. 12: investment stats and stat groups, for the stat preview. 13: the intrinsic (frame) plug. */
export const STRIP_FORMAT = 13;

/** The hidden sandbox perks a weapon's frame (or exotic trait) carries to stun champions: 1 Barrier, 2 Overload, 3 Unstoppable. */
const BREAKER_PERKS: Record<number, number> = { 3469621377: 1, 472686235: 2, 2917776374: 3 };

/** Plug categories that never matter for rating: cosmetics, armor mods and the like. */
const COSMETIC = /shader|ornament|skin|emote|ghost|transmat|vehicle|ship|memento|tracker|^enhancements|spawnfx|sparrow|projection|finisher|deprecated|crafting|hologram|social|events\./i;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Raw = Record<string, any>;

/** Bungie's "weapon perks" socket category (barrel, magazine, traits, origin). */
const PERK_CATEGORY = 4241085061;
/** Its intrinsic socket, which holds the frame. */
const INTRINSIC_CATEGORY = 3956125808;

/**
 * A weapon's socket entries cut to what the rater reads: the plug set of a mod socket (found by its default plug), for
 * the mods you could put in it, its frame, and where a perk socket's perks come from, for the full pool. Undefined if it has neither.
 */
function socketSets(items: Raw, entries: Raw[] | undefined, categories: Raw[] | undefined): Raw[] | undefined {
  if (!entries?.length) return undefined;
  const socketsOf = (category: number) => new Set(categories?.find((c) => c.socketCategoryHash === category)?.socketIndexes ?? []);
  const perks = socketsOf(PERK_CATEGORY), intrinsic = socketsOf(INTRINSIC_CATEGORY);
  let any = false;
  const out = entries.map((e, i) => {
    if (intrinsic.has(i) && e.singleInitialItemHash) {
      any = true;
      return { singleInitialItemHash: e.singleInitialItemHash };
    }
    if (perks.has(i)) {
      any = true;
      return { reusablePlugSetHash: e.reusablePlugSetHash || undefined, randomizedPlugSetHash: e.randomizedPlugSetHash || undefined, singleInitialItemHash: e.singleInitialItemHash || undefined, reusablePlugItems: e.reusablePlugItems?.length ? e.reusablePlugItems.map((p: Raw) => ({ plugItemHash: p.plugItemHash })) : undefined };
    }
    const pci = items[e.singleInitialItemHash]?.plug?.plugCategoryIdentifier ?? "";
    const set = e.reusablePlugSetHash || e.randomizedPlugSetHash;
    if (!/weapon\.mod_/.test(pci) || !set) return {};
    any = true;
    return e.reusablePlugSetHash ? { reusablePlugSetHash: e.reusablePlugSetHash } : { randomizedPlugSetHash: e.randomizedPlugSetHash };
  });
  return any ? out : undefined;
}

/** A weapon's or plug's non-zero stat investments, or undefined. */
const investment = (d: Raw) => {
  const list = (d.investmentStats as Raw[] | undefined)?.filter((x) => x.value).map((x) => ({ statTypeHash: x.statTypeHash, value: x.value, isConditionallyActive: x.isConditionallyActive || undefined }));
  return list?.length ? list : undefined;
};

/** Each plug set as the plugs that can currently roll in it: all the perk pool needs. */
export const stripPlugSets = (table: Raw): Raw =>
  Object.fromEntries(Object.entries(table).map(([k, d]) => [k, [...new Set(((d as Raw).reusablePlugItems ?? []).filter((p: Raw) => p.currentlyCanRoll !== false).map((p: Raw) => p.plugItemHash))]]));

/** Cosmetic-looking plugs the details panel shows for a weapon: its shader, ornament, memento, kill tracker and shaping data. */
const weaponExtra = (d: Raw) => /^shader$|^mementos$|trackers$|frame_identifiers$/.test(d.plug.plugCategoryIdentifier ?? "") || d.itemTypeDisplayName === "Weapon Ornament";

/**
 * Weapons, armor and plugs, with only the fields the rater reads. `allPlugs` keeps every plug, cosmetic
 * and unnamed ones too, so vault decoding sees exactly what the full table has; the web app leaves them
 * out to stay small.
 */
export function stripItems(items: Raw, allPlugs = false): Raw {
  const out: Raw = {};
  for (const d of Object.values(items)) {
    const dp = d.displayProperties ?? {};
    const inventory = d.inventory && { bucketTypeHash: d.inventory.bucketTypeHash, tierType: d.inventory.tierType };
    if (d.itemType === 3) {
      out[d.hash] = {
        hash: d.hash,
        displayProperties: { name: dp.name, icon: dp.icon },
        screenshot: d.screenshot,
        itemType: 3,
        itemTypeDisplayName: d.itemTypeDisplayName,
        defaultDamageType: d.defaultDamageType,
        inventory,
        equippingBlock: d.equippingBlock && { ammoType: d.equippingBlock.ammoType },
        // An exotic's built-in champion stun (1 Barrier, 2 Overload, 3 Unstoppable).
        breakerType: d.breakerType || undefined,
        // Socket entries only carry what mod sockets and perk sockets can hold.
        sockets: d.sockets && { socketCategories: d.sockets.socketCategories, socketEntries: socketSets(items, d.sockets.socketEntries, d.sockets.socketCategories) },
        // Base stats, for the stats the live item data leaves out (hidden ones like Aim Assistance and Zoom).
        stats: d.stats?.stats && { stats: Object.fromEntries(Object.values(d.stats.stats as Raw).map((x: Raw) => [x.statHash, { statHash: x.statHash, value: x.value }])), statGroupHash: d.stats.statGroupHash },
        investmentStats: investment(d),
        collectibleHash: d.collectibleHash,
      };
    } else if (d.itemType === 2) {
      out[d.hash] = {
        hash: d.hash,
        displayProperties: { name: dp.name, icon: dp.icon },
        itemType: 2,
        classType: d.classType,
        inventory,
        equippingBlock: d.equippingBlock && { equipableItemSetHash: d.equippingBlock.equipableItemSetHash },
        collectibleHash: d.collectibleHash,
      };
    } else if (d.plug && (allPlugs || weaponExtra(d) || (dp.name && !COSMETIC.test(d.plug.plugCategoryIdentifier ?? "")))) {
      out[d.hash] = {
        hash: d.hash,
        // The icon and description are for showing perks as symbols, with what they do, in the report.
        displayProperties: { name: dp.name, icon: dp.icon, description: dp.description },
        itemType: d.itemType,
        itemTypeDisplayName: d.itemTypeDisplayName,
        plug: { plugCategoryIdentifier: d.plug.plugCategoryIdentifier },
        investmentStats: investment(d),
        breakerType: (d.perks as Raw[] | undefined)?.map((p) => BREAKER_PERKS[p.perkHash]).find(Boolean),
      };
    }
  }
  return out;
}

export const stripStatGroups = (table: Raw): Raw =>
  Object.fromEntries(Object.entries(table).map(([k, d]) => [k, Object.fromEntries(((d as Raw).scaledStats ?? []).map((x: Raw) => [x.statHash, (x.displayInterpolation ?? []).map((p: Raw) => [p.value, p.weight])]))]));

export const stripNamed = (table: Raw): Raw => {
  const out: Raw = {};
  for (const [k, d] of Object.entries(table)) out[k] = { hash: d.hash, displayProperties: { name: d.displayProperties?.name ?? "", ...(d.displayProperties?.icon ? { icon: d.displayProperties.icon } : {}) } };
  return out;
};

/** Exotic catalyst records: name, icon, unlock text and the "acquired from" text Bungie keeps in the hidden state. */
export const stripCatalysts = (table: Raw): Raw => {
  const out: Raw = {};
  for (const [k, d] of Object.entries(table)) {
    if (d.recordTypeName !== "Exotic Catalysts") continue;
    const dp = d.displayProperties ?? {};
    out[k] = { hash: d.hash, displayProperties: { name: dp.name ?? "", icon: dp.icon, description: dp.description }, source: d.stateInfo?.obscuredDescription || undefined };
  }
  return out;
};

export const stripCollectibles = (table: Raw): Raw => {
  const out: Raw = {};
  for (const [k, d] of Object.entries(table)) if (d.sourceString && d.itemHash) out[k] = { sourceString: d.sourceString, itemHash: d.itemHash };
  return out;
};

export const stripActivities = (table: Raw): Raw => {
  const out: Raw = {};
  for (const [k, d] of Object.entries(table)) {
    if (!d.pgcrImage) continue;
    out[k] = { displayProperties: { name: d.displayProperties?.name ?? "" }, originalDisplayProperties: { name: d.originalDisplayProperties?.name ?? "" }, pgcrImage: d.pgcrImage };
  }
  return out;
};
