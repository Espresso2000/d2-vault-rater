/**
 * Builds the data the site ships with (run before `vite build`; see package.json "snapshot"):
 *   public/data/manifest-v<format>-<version>.json  the stripped manifest for the live game version
 *   public/data/ratings/<source>.json    each rating source's last import, used if its document can't be read
 *   public/data/sources.json             Aegis's armor set tiers, used if that sheet can't be read
 * The manifest key comes from BUNGIE_API_KEY (or ../.env). Sources come from the local app's cache
 * (~/.d2-vault-rater/sources), so run the local app's refresh first if they're old.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { MANIFEST_SNAPSHOT, TABLES, type LiteManifest, type TableKey } from "../src/strip";
import { stripBuildDefs } from "../src/builds/defs.strip";
import { versionSlug } from "../../src/bungie/defs.js";
import { RATING_SOURCES } from "../../src/sources/ratings.js";
import { readEnv } from "../local-server.ts";

const here = resolve(import.meta.dirname, "..");
const out = join(here, "public", "data");
mkdirSync(out, { recursive: true });

function apiKey(): string {
  const key = readEnv().BUNGIE_API_KEY;
  if (!key) throw new Error("Set BUNGIE_API_KEY (any Bungie API key works for the manifest).");
  return key;
}

const meta = (await (await fetch("https://www.bungie.net/Platform/Destiny2/Manifest/", { headers: { "X-API-Key": apiKey() } })).json()).Response as {
  version: string;
  jsonWorldComponentContentPaths: Record<string, Record<string, string>>;
};
const file = `${MANIFEST_SNAPSHOT}-${versionSlug(meta.version)}.json`;
if (existsSync(join(out, file))) console.log(`Manifest ${meta.version} snapshot is current.`);
else {
  const lite = { version: meta.version } as LiteManifest;
  for (const [k, [table, strip]] of Object.entries(TABLES) as [TableKey, (typeof TABLES)[TableKey]][]) {
    console.log(`Downloading ${table}…`);
    const res = await fetch("https://www.bungie.net" + meta.jsonWorldComponentContentPaths.en[table]);
    if (!res.ok) throw new Error(`${table}: ${res.status}`);
    lite[k] = strip(await res.json());
  }
  for (const f of readdirSync(out)) if (/^manifest-.*\.json$/.test(f)) rmSync(join(out, f));
  writeFileSync(join(out, file), JSON.stringify(lite));
  console.log(`Wrote ${file}`);
}

// The Builds tab's definitions (subclasses, aspects, fragments, mods), so browsers skip the 200 MB item table.
const buildsFile = `builds-${versionSlug(meta.version)}.json`;
if (!existsSync(join(out, buildsFile))) {
  const get = async (t: string) => (await fetch("https://www.bungie.net" + meta.jsonWorldComponentContentPaths.en[t])).json();
  console.log("Downloading the Builds tab's definitions…");
  const defs = stripBuildDefs(meta.version, await get("DestinyInventoryItemDefinition"), await get("DestinyPlugSetDefinition"), await get("DestinySandboxPerkDefinition"), await get("DestinyLoadoutConstantsDefinition"), {
    names: await get("DestinyLoadoutNameDefinition"),
    icons: await get("DestinyLoadoutIconDefinition"),
    colors: await get("DestinyLoadoutColorDefinition"),
  });
  for (const f of readdirSync(out)) if (/^builds-.*\.json$/.test(f)) rmSync(join(out, f));
  writeFileSync(join(out, buildsFile), JSON.stringify(defs));
  console.log(`Wrote ${buildsFile}`);
}

const src = join(process.env.VAULT_RATER_HOME || join(homedir(), ".d2-vault-rater"), "sources");
mkdirSync(join(out, "ratings"), { recursive: true });
for (const s of RATING_SOURCES) {
  const { importedAt, weapons, shipped } = JSON.parse(readFileSync(join(src, `${s.id}.json`), "utf8"));
  if (shipped) throw new Error(`${s.label} was last read from the shipped copy; refresh the local app while its document is up.`);
  for (const w of weapons) w.hashes = [];
  writeFileSync(join(out, "ratings", `${s.id}.json`), JSON.stringify({ importedAt, weapons, unmatched: [], warnings: [] }));
  console.log(`Wrote ratings/${s.id}.json (${weapons.length} weapons, ${importedAt})`);
}
const armorSets = JSON.parse(readFileSync(join(src, "armor-sets.json"), "utf8"));
writeFileSync(join(out, "sources.json"), JSON.stringify({ armorSets }));
console.log(`Wrote sources.json (armor sets ${armorSets.importedAt})`);
