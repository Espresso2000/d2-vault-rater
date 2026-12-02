export type Element = "Kinetic" | "Arc" | "Solar" | "Void" | "Stasis" | "Strand" | "Unknown";
export type WeaponSlot = "Kinetic" | "Energy" | "Power" | "Unknown";
export type ArmorSlot = "Helmet" | "Arms" | "Chest" | "Legs" | "Class Item" | "Unknown";
export type ClassName = "Titan" | "Hunter" | "Warlock" | "Any";

/** One perk column on a weapon: every plug the player can currently select there. */
export interface PerkColumn {
  kind: "barrel" | "magazine" | "perk1" | "perk2" | "origin" | "other";
  /** Currently inserted plug name. */
  active: string;
  /** All selectable plug names (includes active). Tier 3+ weapons have several. */
  options: string[];
  /** Names of the options that are enhanced versions. */
  enhanced: string[];
  /** Icon URL by option name, for options that have one. Missing in vault snapshots saved before icons were kept. */
  icons?: Record<string, string>;
  /** Description by option name, for options that have one. Missing in older vault snapshots. */
  descriptions?: Record<string, string>;
  /** The weapon's socket index for this column, and plug hash by option name, for switching perks. Missing in older vault snapshots. */
  socket?: number;
  hashes?: Record<string, number>;
}

export interface Location {
  /** "vault" or a character id */
  where: string;
  equipped: boolean;
  /** In that character's postmaster (Lost Items): not in its slots until it's pulled. */
  postmaster?: boolean;
}

export interface WeaponRecord {
  kind: "weapon";
  instanceId: string;
  itemHash: number;
  name: string;
  type: string; // e.g. "Submachine Gun"
  frame: string; // e.g. "Lightweight Frame"
  element: Element;
  slot: WeaponSlot;
  ammo: "Primary" | "Special" | "Heavy" | "Unknown";
  /** The champions it stuns: its frame's or exotic trait's hidden breaker perk, or an exotic's own. */
  champions?: ("Barrier" | "Overload" | "Unstoppable")[];
  rarity: "Exotic" | "Legendary" | "Other";
  gearTier: number | null;
  power: number | null;
  locked: boolean;
  crafted: boolean;
  adept: boolean;
  columns: PerkColumn[];
  masterwork: string | null;
  /** Stat name -> value: this copy's live stats, then base stats for the ones the live data leaves out. Missing in older vault snapshots. */
  stats?: Record<string, number>;
  /** Names of the stats in `stats` that come from the weapon's base stats, not this copy. */
  baseStats?: string[];
  /** The intrinsic (frame) perk and the masterwork and weapon mod plugs, for the details panel. Missing in older vault snapshots. */
  intrinsic?: WeaponPlug | null;
  mods?: WeaponMod[];
  /** The shader, ornament (none for the default look) and memento on this copy. Missing in older vault snapshots. */
  shader?: WeaponPlug;
  ornament?: WeaponPlug;
  memento?: string;
  /** This copy's tracker counts: everything defeated, and opponents defeated in the Crucible. */
  kills?: number;
  pvpKills?: number;
  /** A shaped weapon's level, progress to the next (0-1) and when it was shaped (Unix seconds). Bungie gives no date for other weapons. */
  shaped?: { level?: number; progress?: number; date?: number };
  /** For the stat preview: this copy's total investment by stat name (definition plus every plug in it), and the
   * stats of each perk it has, by perk name. */
  investment?: Record<string, number>;
  perkStats?: Record<string, Record<string, number>>;
  /** An exotic's catalysts (one or several). Missing for other weapons and in older vault snapshots. */
  catalysts?: Catalyst[];
  icon: string;
  screenshot: string | null;
  location: Location;
}

/** One exotic catalyst on a weapon: what it is, how you get it and whether you have it. */
export interface Catalyst {
  name: string;
  icon: string | null;
  /** What it does, when Bungie words it for this catalyst (most only say "upgrades this weapon to a masterwork"). */
  description: string;
  /** How to unlock it (the record text, e.g. "Defeat targets using X"). */
  unlock?: string;
  /** Where it comes from, e.g. "Acquired from the Season of Defiance Seasonal reward track." */
  source?: string;
  /** It is in the weapon's catalyst socket: you have it. */
  acquired: boolean;
  /** Acquired but not finished: each open objective's kills so far and needed. Missing when it is fully unlocked. */
  progress?: { cur: number; max: number }[];
}

export interface WeaponPlug {
  name: string;
  icon: string | null;
  description: string;
}

/** A masterwork or weapon mod socket: what's in it and, for mod sockets, the mods you could put in instead. */
export interface WeaponMod extends WeaponPlug {
  kind: "masterwork" | "mod";
  /** The socket index, for switching the mod in game. */
  socket?: number;
  /** Mods you own that fit this socket (with the empty socket), by plug item hash. */
  options?: (WeaponPlug & { hash: number })[];
}

export interface ArmorRecord {
  kind: "armor";
  instanceId: string;
  itemHash: number;
  name: string;
  classType: ClassName;
  slot: ArmorSlot;
  rarity: "Exotic" | "Legendary" | "Other";
  gearTier: number | null;
  power?: number | null;
  /** stat name -> value as reported by the API */
  stats: Record<string, number>;
  statTotal: number;
  archetype: string | null;
  /** exotic armor's trait name and description */
  trait: WeaponPlug | null;
  setName: string | null;
  /** true for armor that predates Armor 3.0 (no archetype plug) */
  legacy: boolean;
  locked: boolean;
  icon: string;
  location: Location;
}

/** One perk column of a weapon's full pool: every perk it can roll with today, enhanced versions folded into their base. */
export interface PoolColumn {
  kind: PerkColumn["kind"];
  perks: { name: string; enhanced: boolean; icon: string | null; description: string; stats?: Record<string, number> }[];
}

export interface Vault {
  fetchedAt: string;
  membershipId: string;
  membershipType: number;
  characters: { id: string; className: ClassName }[];
  weapons: WeaponRecord[];
  armor: ArmorRecord[];
  /** Armor stat name -> its icon URL, from the manifest. */
  statIcons?: Record<string, string>;
  /** The full perk pool of each owned weapon, by item hash. */
  pools?: Record<number, PoolColumn[]>;
  /** How each owned weapon's investment becomes shown stats, by item hash then stat name: [[investment, shown], ...]. */
  curves?: Record<number, Record<string, [number, number][]>>;
  /** Items in the vault's general bucket (weapons, armor, ghosts, ships...) and how many it holds. */
  space?: { used: number; capacity: number | null };
}
