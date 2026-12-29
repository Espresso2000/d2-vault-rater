import type { WeaponRating, WeaponReport } from "../rating/weapons.js";
import type { ArmorRating, ArmorReport } from "../rating/armor.js";
import type { ReportOptions } from "./report.js";
import { setKey, type ArmorSetData } from "../sources/armorSets.js";
import { baseName } from "../bungie/defs.js";
import { groupBy } from "../util.js";
import { ROLE_LABEL } from "../rating/roles.js";
import { sourceStatus } from "../sources/ratings.js";

/**
 * The data the report page renders: every weapon and armor piece, highlights, RADS, Wrapped and DIM.
 * Pure (no file or network access) so the local report and the browser app share it.
 * `imageKey` turns an image URL into the key the page looks up in its image map; `embed` false marks
 * big art the local report may leave as a URL instead of embedding.
 */
export function buildSiteData(w: WeaponReport, a: ArmorReport, o: ReportOptions, imageKey: (url: string | null | undefined, embed?: boolean) => string | null, setData: ArmorSetData | null) {
  const ids = (list: WeaponRating[]) => list.map((r) => r.instanceId);
  // Full-size screenshots are ~170 KB each, so an embedded report gives only the top picks per slot one.
  const withShot = new Set(Object.values(w.bestBySlot).flatMap((l) => l.slice(0, 1).map((r) => r.instanceId)));

  const recW = new Map((o.vault?.weapons ?? []).map((x) => [x.instanceId, x]));
  const recA = new Map((o.vault?.armor ?? []).map((x) => [x.instanceId, x]));
  const classOf = new Map((o.vault?.characters ?? []).map((c) => [c.id, c.className]));
  const where = (l?: { where: string; equipped: boolean; postmaster?: boolean }) => (!l ? null : l.where === "vault" ? "Vault" : `${classOf.get(l.where) ?? "Character"}${l.postmaster ? " postmaster" : l.equipped ? " (equipped)" : ""}`);
  // DIM Sync: tag, notes and the loadouts each item is in.
  const inLoadouts = new Map<string, string[]>();
  for (const l of o.dim?.loadouts ?? []) for (const id of l.itemIds) inLoadouts.set(id, [...(inLoadouts.get(id) ?? []), l.name]);
  // Your best copy of each weapon by name (first one on a tie), for RADS loot.
  const bestCopy = new Map<string, WeaponRating>();
  for (const r of w.ratings) {
    const k = baseName(r.name);
    if (r.score > (bestCopy.get(k)?.score ?? -Infinity)) bestCopy.set(k, r);
  }
  const dimOf = (id: string) => {
    const rec = recW.get(id) ?? recA.get(id);
    return { tg: o.dim?.tags[id]?.tag ?? null, nt: o.dim?.tags[id]?.notes ?? null, lo: inLoadouts.get(id) ?? [], wh: rec?.location.where ?? null, eq: rec?.location.equipped ?? false, pm: rec?.location.postmaster || undefined };
  };
  // Enhanced perk names on a weapon, for the gold arrow on its perk sockets.
  const enhancedOf = (rec?: { columns: { enhanced: string[] }[] }) => { const e = rec?.columns.flatMap((c) => c.enhanced) ?? []; return e.length ? e : undefined; };
  // Each perk's stats once (the base version), for the stat preview.
  const perkStats: Record<string, Record<string, number>> = {};
  for (const pool of Object.values(o.vault?.pools ?? {})) for (const c of pool) for (const p of c.perks) if (p.stats) perkStats[p.name] ??= p.stats;
  const cosmetic = (p: { name: string; icon: string | null } | undefined) => (p ? { n: p.name, ic: imageKey(p.icon) } : undefined);
  const plugData = (p: { name: string; icon: string | null; description: string } | null | undefined) => (p ? { n: p.name, ic: imageKey(p.icon), d: p.description || undefined } : undefined);
  const weapons = w.ratings.map((r) => {
    const matched = new Set(Object.values(r.matched).flat());
    return {
    ...dimOf(r.instanceId),
    id: r.instanceId,
    h: r.itemHash,
    n: r.name,
    t: r.type,
    f: r.frame,
    e: r.element,
    s: r.slot,
    r: r.rarity,
    ic: imageKey(r.icon),
    ss: o.allScreenshots || withShot.has(r.instanceId) ? imageKey(r.screenshot) : null,
    tier: r.rated?.tier ?? null,
    rank: r.rated?.rank ?? null,
    // Its name in the catalogue below, which has what each rating source says.
    rn: r.rated?.name,
    sc: r.score,
    ws: r.weaponScore,
    rs: r.rollScore,
    pk: r.perks.map((p) => ({ k: p.kind, a: p.active, si: p.socket, o: p.options, m: p.options.filter((x) => matched.has(x)) })),
    en: enhancedOf(recW.get(r.instanceId)),
    v: r.verdict,
    l: r.label,
    c: r.category,
    why: r.reasons,
    wd: r.reasonDirs,
    // Role scores (0-100) for every role, and what earned the ones worth explaining.
    ro: r.roles,
    rwhy: Object.fromEntries(Object.entries(r.roleWhy).filter(([k]) => r.roles[k as keyof typeof r.roles] >= 40)),
    lk: r.locked,
    god: r.godRoll,
    src: o.sourceOf?.(r.itemHash, r.name) ?? null,
    trash: r.trashRoll,
    gt: r.gearTier,
    am: recW.get(r.instanceId)?.ammo ?? null,
    ch: recW.get(r.instanceId)?.champions?.length ? recW.get(r.instanceId)!.champions : null,
    pw: recW.get(r.instanceId)?.power ?? null,
    cr: recW.get(r.instanceId)?.crafted ?? false,
    ad: recW.get(r.instanceId)?.adept ?? false,
    mw: recW.get(r.instanceId)?.masterwork ?? null,
    // Details panel: stats (names in `bst` are base stats, not this copy's), the intrinsic frame perk and the masterwork and mods.
    st: recW.get(r.instanceId)?.stats,
    bst: recW.get(r.instanceId)?.baseStats?.length ? recW.get(r.instanceId)?.baseStats : undefined,
    fr: plugData(recW.get(r.instanceId)?.intrinsic),
    // A mod socket also carries its socket index and the names of the mods that fit (their icons and text are in `modInfo`).
    md: recW.get(r.instanceId)?.mods?.map((x) => ({ ...plugData(x)!, k: x.kind, si: x.socket, o: x.options?.map((o) => o.name) })),
    rmw: r.recMasterwork?.length ? r.recMasterwork : undefined,
    rp: r.recPerks?.length ? r.recPerks : undefined,
    art: imageKey(r.screenshot, false),
    inv: recW.get(r.instanceId)?.investment,
    // Only the perks whose numbers differ from the pool's base version (enhanced ones, or perks the pool doesn't list).
    ps: ((diff) => (diff.length ? Object.fromEntries(diff) : undefined))(Object.entries(recW.get(r.instanceId)?.perkStats ?? {}).filter(([n, s]) => JSON.stringify(s) !== JSON.stringify(perkStats[n] ?? {}))),
    // Beside the sockets: shader, ornament, memento, tracker counts and a shaped weapon's level and date.
    sh: cosmetic(recW.get(r.instanceId)?.shader),
    orn: cosmetic(recW.get(r.instanceId)?.ornament),
    mem: recW.get(r.instanceId)?.memento,
    kl: recW.get(r.instanceId)?.kills,
    pvp: recW.get(r.instanceId)?.pvpKills,
    shp: recW.get(r.instanceId)?.shaped,
    // Exotic catalysts: name, icon, effect (d), unlock text (u), source (s), whether you have it (a) and open objectives (p).
    ct: recW.get(r.instanceId)?.catalysts?.map((c) => ({ n: c.name, ic: imageKey(c.icon), d: c.description || undefined, u: c.unlock, s: c.source, a: c.acquired, p: c.progress })),
    loc: where(recW.get(r.instanceId)?.location),
    };
  });
  const armor = a.ratings.map((r: ArmorRating) => ({
    ...dimOf(r.instanceId),
    id: r.instanceId,
    h: r.itemHash,
    n: r.name,
    cls: r.classType,
    s: r.slot,
    r: r.rarity,
    gt: r.gearTier,
    arch: r.archetype,
    trait: plugData(r.trait),
    st: r.topStats.map((t) => [t.name, t.value]),
    tot: r.statTotal,
    set: r.setName,
    legacy: r.legacy,
    ic: imageKey(r.icon),
    lk: r.locked,
    sc: r.score,
    parts: r.parts,
    v: r.verdict,
    l: r.label,
    why: r.reasons,
    wd: r.reasonDirs,
    all: recA.get(r.instanceId)?.stats ?? null,
    pw: recA.get(r.instanceId)?.power ?? null,
    si: r.setInfo,
    loc: where(recA.get(r.instanceId)?.location),
  }));
  const wrapped = o.wrapped
    ? {
        ...o.wrapped,
        // Per-activity stats are already summed into each raid and dungeon on the R&Ds tab.
        activityStats: undefined,
        characters: o.wrapped.characters.map((c) => ({ ...c, emblem: imageKey(c.emblem) })),
        topWeapons: o.wrapped.topWeapons.map((t) => ({ ...t, icon: imageKey(t.icon), owned: w.ratings.some((r) => r.itemHash === t.hash) })),
      }
    : null;
  const shardW = w.ratings.filter((r) => r.verdict === "shard").length;
  const shardA = a.ratings.filter((r) => r.verdict === "shard").length;
  // One icon per perk name across the vault, so the page can show perks as symbols.
  const perkIcons: Record<string, string> = {};
  for (const r of w.ratings) for (const p of r.perks) for (const [n, url] of Object.entries(p.icons ?? {})) perkIcons[n] ??= imageKey(url) ?? "";
  // Full perk pools by item hash, as [column, [perk names, "+" marking one with an enhanced version]]; the icons and
  // descriptions join the two maps above, so each perk is stored once.
  const pools: Record<number, [string, string[]][]> = {};
  for (const r of w.ratings) {
    const pool = o.vault?.pools?.[r.itemHash];
    if (!pool?.length || pools[r.itemHash]) continue;
    pools[r.itemHash] = pool.map((c) => [c.kind, c.perks.map((p) => {
      if (p.icon) perkIcons[p.name] ??= imageKey(p.icon) ?? "";
      return p.enhanced ? `+${p.name}` : p.name;
    })]);
  }
  // The page's top card per kind (raid, dungeon): highest farm score, then name, as the R&Ds tab sorts them.
  const bestRads = new Set([...groupBy(o.activities ?? [], (x) => x.kind).values()].map((l) => l.sort((x, y) => y.score - x.score || x.name.localeCompare(y.name))[0]));
  const perkDescs: Record<string, string> = {};
  for (const r of w.ratings) for (const p of r.perks) for (const [n, d] of Object.entries(p.descriptions ?? {})) perkDescs[n] ??= d;
  // One icon and description per weapon mod name, for the mod picker.
  const modInfo: Record<string, { ic: string | null; d?: string }> = {};
  for (const rec of recW.values()) for (const x of rec.mods ?? []) for (const op of x.options ?? []) modInfo[op.name] ??= { ic: imageKey(op.icon), d: op.description || undefined };
  for (const pool of Object.values(o.vault?.pools ?? {})) for (const c of pool) for (const p of c.perks) if (p.description) perkDescs[p.name] ??= p.description;
  for (const x of o.catalogue ?? []) for (const p of Object.values(x.picks).flat()) {
    if (p.icon) perkIcons[p.name] ??= imageKey(p.icon) ?? "";
    if (p.description) perkDescs[p.name] ??= p.description;
  }
  const data = {
    pools,
    perkStats,
    curves: o.vault?.curves,
    perkIcons,
    modInfo,
    // One icon per armor stat, for the highest-stat symbol on armor tiles.
    statIcons: Object.fromEntries(Object.entries(o.vault?.statIcons ?? {}).map(([n, url]) => [n, imageKey(url) ?? ""])),
    perkDescs,
    generated: new Date().toISOString(),
    preset: o.settings.preset,
    focus: o.settings.focus,
    summary: {
      vaultSize: o.vaultSize,
      weapons: w.ratings.length,
      weaponKeep: w.ratings.length - shardW,
      weaponShard: shardW,
      armor: a.ratings.length,
      armorKeep: a.ratings.length - shardA,
      armorShard: shardA,
      unrated: w.unratedCount,
    },
    weapons,
    armor,
    bestBySlot: Object.fromEntries(Object.entries(w.bestBySlot).map(([k, v]) => [k, ids(v)])),
    bestByElement: Object.fromEntries(Object.entries(w.bestByElement).map(([k, v]) => [k, ids(v)])),
    bestByArchetype: Object.fromEntries(Object.entries(w.bestByArchetype).map(([k, v]) => [k, ids(v)])),
    duplicates: w.duplicates,
    // Every rated weapon in the game, owned or not. Perk names' icons and descriptions join the maps above.
    catalogue: (o.catalogue ?? []).map((x) => ({
      n: x.name, h: x.hash, t: x.type, f: x.frame, e: x.element, s: x.slot, am: x.ammo, ch: x.champions, r: x.rarity,
      // The local report leaves these as URLs: hundreds of icons for weapons you don't have.
      ic: imageKey(x.icon, false),
      tier: x.tier, rank: x.rank, pts: x.points, by: x.by, src: x.source, mw: x.masterwork,
      rp: Object.fromEntries(Object.entries(x.picks).map(([k, l]) => [k, l.map((p) => p.name)])),
    })),
    armorBest: Object.fromEntries(
      Object.entries(a.best).map(([cls, slots]) => [
        cls,
        Object.fromEntries(Object.entries(slots).map(([slot, b]) => [slot, { overall: b.overall.instanceId, byArchetype: Object.fromEntries(Object.entries(b.byArchetype).map(([k, v]) => [k, v.instanceId])) }])),
      ]),
    ),
    buildStats: a.buildStats,
    setCounts: a.setCounts,
    // Full bonus details for the sets you own.
    sets: Object.fromEntries(
      [...new Set(a.ratings.filter((r) => r.setInfo).map((r) => r.setInfo!.name))].flatMap((n) => {
        const def = setData?.sets[setKey(n)];
        return def ? [[def.name, def]] : [];
      }),
    ),
    wrapped,
    // Raids and dungeons ranked for farming, with their loading-screen art (~130 KB each, so only the
    // best raid's and best dungeon's is embedded; the rest load by URL).
    rads: (o.activities ?? []).map((act) => ({
      ...act,
      image: imageKey(act.image, bestRads.has(act)),
      weapons: act.weapons.map((x) => ({
        ...x,
        icon: imageKey(x.icon),
        src: o.sourceOf?.(x.hash ?? 0, x.name) ?? null,
        // Your best copy, so the page can open its details.
        best: bestCopy.get(baseName(x.name))?.instanceId ?? null,
      })),
    })),
    encounters: o.encounters ?? {},
    chars: (o.vault?.characters ?? []).map((c) => ({ id: c.id, cls: c.className })),
    vaultSpace: o.vault?.space ?? null,
    dimLoadouts: (o.dim?.loadouts ?? []).map((l) => ({ name: l.name, classType: l.classType, ids: l.itemIds })),
    dim: {
      tags: o.settings.dim.tags,
      loadouts: o.settings.dim.loadouts,
      protectTagged: o.settings.dim.tags && o.settings.dim.protectTagged,
      loaded: !!o.dim,
      error: o.dimError ?? null,
      loadoutCount: o.dim?.loadouts.length ?? 0,
      taggedCount: Object.keys(o.dim?.tags ?? {}).length,
    },
    searches: o.searches ?? null,
    // Dry-run lock plan: only the items whose lock would change.
    plan: o.plan
      ? {
          id: o.plan.id,
          counts: o.plan.counts,
          items: o.plan.items.filter((i) => i.lock !== null && !(i.lock === false && i.protected)).map((i) => ({ id: i.instanceId, n: i.name, k: i.kind, lock: i.lock, c: i.category })),
        }
      : null,
    settings: { preset: o.settings.preset, focus: o.settings.focus, byWeaponType: o.settings.byWeaponType, protect: o.settings.protect },
    // Every weapon rating source, on or off, for the switches in Settings.
    ratingSources: sourceStatus(o.settings),
    roles: { threshold: o.settings.roleThreshold, label: ROLE_LABEL },
    weaponTypes: [...new Set(w.ratings.map((r) => r.type))].sort(),
  };
  return data;
}

export type SiteData = ReturnType<typeof buildSiteData>;
