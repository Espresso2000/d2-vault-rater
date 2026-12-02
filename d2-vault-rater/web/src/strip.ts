/**
 * The stripped manifest the web app ships and keeps in IndexedDB (~4 MB instead of ~200 MB): the
 * shared strip functions in src/bungie/strip.ts, minus cosmetic plugs.
 * Used by the manifest worker (in the browser) and the snapshot script (in Node).
 */
import { STRIP_FORMAT, stripActivities, stripCatalysts, stripCollectibles, stripPlugSets, stripItems, stripNamed, stripStatGroups, type Raw } from "../../src/bungie/strip.js";

export const TABLES = {
  items: ["DestinyInventoryItemDefinition", (t: Raw) => stripItems(t)],
  stats: ["DestinyStatDefinition", stripNamed],
  itemSets: ["DestinyEquipableItemSetDefinition", stripNamed],
  collectibles: ["DestinyCollectibleDefinition", stripCollectibles],
  records: ["DestinyRecordDefinition", stripCatalysts],
  activities: ["DestinyActivityDefinition", stripActivities],
  plugSets: ["DestinyPlugSetDefinition", stripPlugSets],
  statGroups: ["DestinyStatGroupDefinition", stripStatGroups],
} as const;

export type TableKey = keyof typeof TABLES;

/**
 * Name prefix of the shipped manifest snapshot (data/<prefix>-<version>.json). It carries the strip
 * format, so a snapshot made before a format bump is never taken for the new format.
 */
export const MANIFEST_SNAPSHOT = `manifest-v${STRIP_FORMAT}`;

/** The stripped manifest the web app keeps: the rater's Manifest plus the two "extra" tables. */
export interface LiteManifest {
  version: string;
  items: Raw;
  stats: Raw;
  itemSets: Raw;
  collectibles: Raw;
  records: Raw;
  activities: Raw;
  plugSets: Raw;
  statGroups: Raw;
}

/** In a worker: download one manifest table from bungie.net, telling the page which. */
export async function downloadTable(paths: Record<string, string>, table: string): Promise<Raw> {
  self.postMessage({ progress: `Downloading ${table.replace(/^Destiny|Definition$/g, "")} definitions…` });
  const res = await fetch("https://www.bungie.net" + paths[table]);
  if (!res.ok) throw new Error(`Manifest download failed for ${table}: ${res.status}`);
  return res.json();
}
