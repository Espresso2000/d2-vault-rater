/**
 * The Builds tab: saved builds and an editor for one, in two layouts. "Library" lists the builds down the left
 * and splits the open one into tabs; "Loadout" shows it on one screen like the game does. Subclass sockets
 * change from popovers that open on hover, focus or tap; weapons, armor and mods are picked inside the page.
 * Edits are a draft until Save. Rendered into the report's #p-builds panel.
 */
import "./builds.css";
import { patchHtml } from "./patch";
import type { ArmorRecord, Vault, WeaponRecord } from "../../../src/vault/types.js";
import { STAT_HASHES, type BuildDefs, type PlugDef, type SocketGroup, type SubclassDef } from "./defs.strip";
import { loadBuildDefs } from "./defs";
import { cachedClarity, cachedRatings, loadClarity, loadRatings } from "./ratings";
import { TIER_POINTS } from "./sheets";
import {
  ARMOR_ENERGY, ARMOR_SLOTS, CLASSES, CLASS_NAME, GENERAL_PCI, MOD_PCI, MOD_SOCKETS, STAT_MAX, WEAPON_SLOTS,
  armorOf, aspectRating, buildScore, defaultPlugs, exoticClash, fragmentRating, fragmentSlots, fromDimLoadout, fromGameLoadout, infoFor, isEmptyPlug,
  commitBuild, isUnsaved, itemOf, lastUsed, modEnergy, newBuild, sameLoadout, newId, socketsOf, statLines, subclassRating, toDimLoadout, trimFragments, weaponOf,
  type Build, type BuildSlot, type Ctx, type GearSlot,
} from "./model";
import { captureCharacter, charFor, fetchBuildProfile, subclassInstance, type BuildProfile } from "./profile";
import { applyPlan, planEquip, type Plan } from "./equip";
import { loadingBlock } from "../loading";
import { dimImportUrl, dimLoadouts, saveToDim, shareDimLoadout } from "./dim";
import { loadBuilds, saveBuilds } from "./store";
import { bungieUrl } from "../shims/client";
import { esc } from "../html";

interface SetBonus {
  pieces: number;
  name: string;
  tier?: string | null;
  effect?: string;
  description?: string;
}

export interface BuildsInput {
  vault: Vault;
  /** The report's site data: the rater's scores per item, and the armor set bonuses. */
  data: {
    weapons: { id: string; sc: number; tier: string | null }[];
    armor: { id: string; sc: number }[];
    sets?: Record<string, { name: string; bonuses: SetBonus[] }>;
    /** Wrapped's per-character play dates, for ordering classes. */
    wrapped?: { characters?: { className: string; lastPlayed: string }[] } | null;
  };
  manifest: { stats: Record<string, { displayProperties: { name: string } }> };
}

const img = (p?: string | null, alt = "") => (p ? `<img src="${esc(bungieUrl(p))}" alt="${esc(alt)}" loading="lazy">` : `<span class="ph"></span>`);
const tierChip = (t?: string | null, title = "") => (t ? `<span class="tier t${esc(t)}"${title ? ` title="${esc(title)}"` : ""}>${esc(t)}</span>` : "");
const scoreTier = (n: number) => (n >= 90 ? "S" : n >= 80 ? "A" : n >= 65 ? "B" : n >= 50 ? "C" : "D");
const statChip = (h: number, v: number) => `<span class="bd-stat ${v > 0 ? "up" : "down"}">${v > 0 ? "+" : ""}${v} ${esc(ctx().statNames[h] ?? "")}</span>`;
const GROUP_LABEL: Record<SocketGroup, string> = { super: "Super", class: "Class ability", movement: "Jump", melee: "Melee", grenade: "Grenade", aspects: "Aspect", fragments: "Fragment", other: "Passive" };
const EL_ORDER = ["Prismatic", "Arc", "Solar", "Void", "Stasis", "Strand"];
/** Aegis's four subclass scores (0–10): his sheet groups Super and Enhancement under damage, Offense and Defense under roaming. */
const ROLES = [
  ["super", "Boss super", "How much boss damage the subclass's best super does. Aegis, 0 to 10."],
  ["enhancement", "Damage buffs", "Aegis's \"Enhancement\": how much the subclass raises damage for you and your team with buffs and debuffs such as Radiant, Weaken, Unravel or Jolt. 0 to 10."],
  ["offense", "Roam offense", "How well the subclass clears adds while roaming. Aegis, 0 to 10."],
  ["defense", "Roam defense", "How well the subclass keeps you alive while roaming (healing, overshields, damage resistance). Aegis, 0 to 10."],
] as const;
const isWeaponSlot = (s: string) => (WEAPON_SLOTS as readonly string[]).includes(s);
const isArmorSlot = (s: string): s is GearSlot => (ARMOR_SLOTS as readonly string[]).includes(s);

let input: BuildsInput | null = null;
let panel: HTMLElement | null = null;
let defs: BuildDefs | null = null;
let profile: BuildProfile | null = null;
/** True while the characters (and so the in-game loadouts) are being read. */
let profileBusy = false;
let builds: Build[] = [];
let cur: Build | null = null;
let loadError = "";
let loading: Promise<void> | null = null;
/** The definitions' load, shared by the tab and the app bar's search. */
let defsP: Promise<BuildDefs> | null = null;
/** Destiny Clarity's notes: plug hash -> paragraphs. */
let clarity: Record<number, string[]> = {};
const log: string[] = [];
/** The character's gear before the last equip, to put it back. */
let undo: { build: Build; charId: string } | null = null;

/** What ctx() needs from the rated vault, worked out once per rating run rather than on every draw. */
let fixed: { scores: Map<string, number>; statNames: Record<number, string>; tiers: Map<string, string | null> } | null = null;
function vaultData() {
  if (fixed) return fixed;
  const scores = new Map<string, number>();
  for (const w of input!.data.weapons) scores.set(w.id, w.sc);
  for (const a of input!.data.armor) scores.set(a.id, a.sc);
  const statNames: Record<number, string> = {};
  for (const h of STAT_HASHES) statNames[h] = input!.manifest.stats[h]?.displayProperties?.name ?? String(h);
  return (fixed = { scores, statNames, tiers: new Map(input!.data.weapons.map((w) => [w.id, w.tier])) });
}
const ctx = (): Ctx => {
  const { scores, statNames } = vaultData();
  return { defs: defs!, ratings: cachedRatings(), vault: input!.vault, scores, statNames, sockets: profile?.sockets };
};
const weaponTier = (id?: string) => (id ? vaultData().tiers.get(id) ?? null : null);
const where = (loc: { where: string; equipped: boolean }) =>
  loc.where === "vault" ? "Vault" : `${input!.vault.characters.find((x) => x.id === loc.where)?.className ?? "Character"}${loc.equipped ? " (equipped)" : ""}`;
/** Roll and perk pages for a weapon on light.gg and D2 Foundry (needs the item hash). */
const weaponLinks = (w: WeaponRecord) =>
  w.itemHash
    ? `<a class="bd-link" href="https://www.light.gg/db/items/${w.itemHash}/" target="_blank" rel="noopener" title="${esc(w.name)} on light.gg">light.gg</a><a class="bd-link" href="https://d2foundry.gg/w/${w.itemHash}" target="_blank" rel="noopener" title="${esc(w.name)} on D2 Foundry">Foundry</a>`
    : "";

/* ---------- Entry points (called by the report page) ---------- */

export function initBuilds(i: BuildsInput) {
  input = i;
  fixed = null;
  builds = loadBuilds();
  window.VR_BUILDS = { render, count: () => builds.length || null, leave: (next) => (unsaved() ? (guard(next), false) : true), search: searchPlugs, focus: focusPlug };
}

/* ---------- App bar search: abilities, aspects, fragments and armor mods ---------- */

export interface PlugHit { h: number; name: string; icon?: string; sub: string; snip: string }
const SEARCH_GROUPS: [string, (g: SocketGroup) => boolean][] = [
  ["Abilities", (g) => ["super", "melee", "grenade", "class", "movement"].includes(g)],
  ["Aspects", (g) => g === "aspects"],
  ["Fragments", (g) => g === "fragments"],
];

/** Plugs whose name or text (description, Clarity's notes) holds q, grouped; loads the definitions on first use. */
async function searchPlugs(q: string): Promise<{ title: string; hits: PlugHit[] }[]> {
  const low = q.trim().toLowerCase();
  if (!low) return [];
  const d = (defs ??= await (defsP ??= loadBuildDefs(() => {})));
  if (!Object.keys(clarity).length) clarity = cachedClarity();
  const match = (p: PlugDef): PlugHit | null => {
    const inName = p.n.toLowerCase().includes(low);
    const t = [p.d, ...(clarity[p.h] ?? [])].find((x) => x.toLowerCase().includes(low));
    if (!inName && !t) return null;
    const src = t ?? p.d;
    const from = Math.max(0, src.toLowerCase().indexOf(low) - 40);
    const snip = (from ? "…" : "") + src.slice(from, from + 130).replace(/\s+/g, " ") + (src.length > from + 130 ? "…" : "");
    return { h: p.h, name: p.n, icon: p.i ? bungieUrl(p.i) : undefined, sub: p.t ?? "", snip };
  };
  const seen = new Set<number>();
  const out: { title: string; hits: PlugHit[] }[] = [];
  const add = (title: string, plugs: Iterable<number>) => {
    const hits: PlugHit[] = [];
    for (const h of plugs) {
      const p = d.plugs[h];
      if (!p || seen.has(h) || isEmptyPlug(p)) continue;
      const hit = match(p);
      if (hit) (seen.add(h), hits.push(hit));
    }
    // Name matches first.
    hits.sort((a, b) => Number(b.name.toLowerCase().includes(low)) - Number(a.name.toLowerCase().includes(low)));
    if (hits.length) out.push({ title, hits });
  };
  for (const [title, test] of SEARCH_GROUPS) add(title, Object.values(d.subclasses).flatMap((sc) => sc.sockets.filter((s) => test(s.group)).flatMap((s) => s.plugs)));
  // Only the newest artifact (the last one the manifest lists) is the live one.
  add("Artifact perks", d.artifacts?.at(-1)?.tiers.flat() ?? []);
  add("Armor mods", Object.values(d.mods).flat());
  return out;
}

/** Opens a plug's full details in the Builds tab's panel, with a button to add it to the build being edited. */
async function focusPlug(h: number) {
  const d = (defs ??= await (defsP ??= loadBuildDefs(() => {})));
  const p = d.plugs[h];
  if (!p) return;
  const group = Object.values(d.subclasses).flatMap((sc) => sc.sockets).find((s) => s.plugs.includes(h))?.group ?? "other";
  const artifact = d.artifacts?.some((a) => a.tiers.some((t) => t.includes(h)));
  openDrawer(`<div class="bd-pick"><div><div class="eyebrow">Builds</div><h2>${esc(p.n)}</h2></div>${plugDetail(p, group, null)}
    ${artifact ? '<p class="small muted">Artifact perks are picked in the game; Bungie gives other apps no way to change them.</p>' : `<div class="bd-acts"><button class="btn primary" data-dact="addplug" data-h="${h}"${cur ? "" : " disabled"}>${cur ? `Add to “${esc(cur.name)}”` : "Open a build to add this"}</button><span class="small muted" id="bd-addmsg" aria-live="polite"></span></div>`}</div>`);
}
function addPlugToCur(t: HTMLElement) {
  const h = Number(t.dataset.h), msg = document.getElementById("bd-addmsg")!;
  const sc = cur?.subclass ? defs!.subclasses[cur.subclass] : null;
  const i = sc?.sockets.findIndex((s) => s.plugs.includes(h)) ?? -1;
  if (!cur || !sc || i < 0) return void (msg.textContent = "This build's subclass can't take it.");
  const g = sc.sockets[i].group;
  let at = i;
  if (g === "aspects" || g === "fragments") {
    if (Object.values(cur.plugs).includes(h)) return void (msg.textContent = "Already in this build.");
    const open = socketsOf(sc, g).slice(0, g === "fragments" ? fragmentSlots(cur, defs!) : 2);
    at = open.find((j) => isEmptyPlug(defs!.plugs[cur!.plugs[j]])) ?? -1;
    if (at < 0) return void (msg.textContent = "No free slot.");
  }
  cur.plugs[at] = h;
  if (g === "aspects") trimFragments(cur, defs!);
  touch();
  msg.textContent = "Added. Save the build to keep it.";
}

function render(el: HTMLElement) {
  panel = el;
  if (!el.dataset.wired) wire(el);
  if (!defs) {
    el.innerHTML = loadingCard();
    // Let the tab switch and the loading card paint before the definitions start loading.
    if (!loading) loading = afterPaint().then(load);
    return;
  }
  draw();
}

/** Resolves once the browser has painted, so what was just drawn is on screen before heavy work starts. */
const afterPaint = () => new Promise<void>((done) => requestAnimationFrame(() => setTimeout(done, 0)));

async function load() {
  const note = (s: string) => {
    log.push(s);
    if (panel && !defs) panel.innerHTML = loadingCard();
  };
  try {
    note("Loading subclass, aspect and fragment definitions…");
    // The sheets are refreshed daily. An older copy is good enough to show the page with, so only a
    // first visit waits for them; otherwise the new ratings are drawn in when they arrive.
    const had = cachedRatings();
    const ratings = loadRatings().catch((e) => (note(`Couldn't read the rating sheets: ${(e as Error).message}`), null));
    const [d] = await Promise.all([(defsP ??= loadBuildDefs(note)), had ? null : ratings]);
    defs = d;
    clarity = cachedClarity();
    cur = builds[0] ? structuredClone(builds[0]) : null;
    profileBusy = true;
    // Drawing the editor takes a moment: show that first so the page doesn't look stuck.
    log.push("Drawing the editor…");
    if (panel) panel.innerHTML = loadingCard();
    await afterPaint();
    draw();
    void refreshProfile();
    if (had) void ratings.then((r) => r && r !== had && draw());
    void loadClarity((h) => !!d.plugs[h]).then((t) => (clarity = t));
  } catch (e) {
    loadError = (e as Error).message;
    loading = null;
    if (panel) panel.innerHTML = loadingCard();
  }
}

async function refreshProfile() {
  try {
    profile = await fetchBuildProfile();
  } catch (e) {
    console.warn("Builds: couldn't read characters", e);
  }
  profileBusy = false;
  draw();
}

function loadingCard() {
  return `<div class="bd-loading glass"><div class="eyebrow">Builds</div><div style="display:flex;align-items:center;gap:14px">${loadError ? "" : '<span class="vr-spin" aria-hidden="true"></span>'}<h2 style="margin:0">${loadError ? "Couldn't load the build data" : "Loading build data…"}</h2></div>
    ${loadError ? `<p class="vr-err">${esc(loadError)}</p><button class="btn primary" data-act="retry">Try again</button>` : ""}
    <ol class="vr-log">${log.map((l) => `<li>${esc(l)}</li>`).join("")}</ol></div>`;
}

/* ---------- Saving ---------- */

// The editor works on a draft (cur, a copy of the saved build). Nothing is written until Save; leaving with
// unsaved changes asks first (switching builds, classes or report tabs, and closing the page).
const unsaved = () => isUnsaved(builds, cur);

function touch(redraw = true) {
  if (!cur) return;
  cur.updated = new Date().toISOString();
  if (redraw) draw();
  else saveState();
}

/** Shows whether there is anything to save, without redrawing the editor (typing in the name or notes). */
function saveState() {
  const dirty = unsaved();
  panel?.querySelectorAll<HTMLButtonElement>("[data-act=save], [data-act=revert]").forEach((b) => (b.disabled = !dirty));
  const s = panel?.querySelector("#bd-saved");
  if (s) (s.textContent = dirty ? "Unsaved changes" : "Saved"), s.classList.toggle("dirty", dirty);
}

function saveCur() {
  if (!cur) return;
  builds = commitBuild(builds, cur);
  saveBuilds(builds);
  cur = structuredClone(builds.find((b) => b.id === cur!.id)!);
  draw();
}

function revertCur() {
  const saved = cur && builds.find((b) => b.id === cur!.id);
  cur = saved ? structuredClone(saved) : (builds.find((b) => b.cls === listCls) ? structuredClone(builds.find((b) => b.cls === listCls)!) : null);
  draw();
}

/** Runs next() now if nothing is unsaved; otherwise asks Save / Discard / Keep editing first. */
function guard(next: () => void) {
  if (!unsaved()) return next();
  let dlg = document.getElementById("bd-unsaved") as HTMLDialogElement | null;
  if (!dlg) {
    document.body.insertAdjacentHTML("beforeend", `<dialog class="bd-dialog" id="bd-unsaved" aria-labelledby="bd-unsaved-h"><h3 id="bd-unsaved-h">Unsaved changes</h3><p></p>
      <div class="bd-dialog-btns"><button class="btn primary" value="save">Save</button><button class="btn" value="discard">Discard changes</button><button class="btn ghost" value="cancel">Keep editing</button></div></dialog>`);
    dlg = document.getElementById("bd-unsaved") as HTMLDialogElement;
    dlg.addEventListener("click", (e) => {
      const v = (e.target as HTMLElement).closest<HTMLButtonElement>("button")?.value;
      if (v) dlg!.close(v);
    });
  }
  dlg.querySelector("p")!.textContent = `“${cur!.name}” has changes that aren't saved yet.`;
  dlg.returnValue = "cancel";
  dlg.onclose = () => {
    if (dlg!.returnValue === "save") saveCur();
    else if (dlg!.returnValue === "discard") revertCur();
    else return;
    next();
  };
  dlg.showModal();
  dlg.querySelector<HTMLElement>("button[value=save]")?.focus();
}

addEventListener("beforeunload", (e) => {
  if (unsaved()) e.preventDefault();
});

/* ---------- Layouts ---------- */

// Two ways to show the same builds: "library" (your builds listed down the left, the open one in tabs) and
// "loadout" (one screen like the game's: weapons left, subclass in the middle, armor right). Gear and mods are
// picked inside the page in both, straight into the draft. The choice is remembered in this browser.
type Layout = "library" | "loadout";
type GearTab = "weapons" | "armor" | "mods";
type Tab = "subclass" | GearTab | "notes";
const LAYOUT_KEY = "vr-bd-layout";
let layout: Layout = (() => {
  try {
    return localStorage.getItem(LAYOUT_KEY) === "loadout" ? "loadout" : "library";
  } catch {
    return "library";
  }
})();
/** The library layout's open tab. */
let tab: Tab = "subclass";
/** The loadout layout's panel over the middle of the screen (null: the subclass shows). */
let dock: GearTab | "notes" | null = null;
/** The loadout layout's build list. */
let switcher = false;

const LIST_PAGE = 60;
/** What the gear picker shows: the slot being filled, and how its list is filtered and sorted. */
let pick = { weapon: "Kinetic" as (typeof WEAPON_SLOTS)[number], armor: "Helmet" as GearSlot, filter: "all", sort: "score", q: "", shown: LIST_PAGE, note: "" };
const resetPick = () => (pick = { ...pick, filter: "all", q: "", shown: LIST_PAGE, note: "" });

let listQuery = "";
/** The class whose builds are shown; set on the first draw. */
let listCls: number | null = null;
let elFilter: string | null = null;
let tagFilter: string | null = null;

const TRASH = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 3h6l1 2h4v2H4V5h4l1-2zm-3 6h12l-1 12H7L6 9zm4 2v8h1.5v-8H10zm3.5 0v8H15v-8h-1.5z"/></svg>`;

function draw() {
  if (!panel || !defs) return;
  listCls ??= cur?.cls ?? classChoices()[0];
  const c = ctx();
  const b = cur && cur.cls === listCls ? cur : null;
  // Only what changed is rewritten (see patch.ts); a focused control that had to be swapped gets the focus back.
  const active = document.activeElement as HTMLElement | null;
  const focusKey = active && panel.contains(active) ? (active.id ? `#${active.id}` : active.dataset.fk ? `[data-fk="${active.dataset.fk}"]` : "") : "";
  const count = builds.length;
  patchHtml(panel, `<div class="bd">
    <div class="bd-bar"><h2>Builds</h2><span class="badge">${count} saved</span><span class="bd-bar-line" aria-hidden="true"></span>
      <span class="small muted">Layout</span>
      <span class="seg" role="group" aria-label="Page layout">${(["library", "loadout"] as const)
        .map((l) => `<button data-act="layout" data-l="${l}" data-fk="layout-${l}" aria-pressed="${layout === l}">${l === "library" ? "Library" : "Loadout"}</button>`)
        .join("")}</span></div>
    ${layout === "library" ? libraryLayout(b, c) : loadoutLayout(b, c)}</div>`);
  if (focusKey && document.activeElement !== active) panel.querySelector<HTMLElement>(focusKey)?.focus({ preventScroll: true });
  if (pop) refreshPop();
}

/* ---------- The list of builds ---------- */

const listText = (b: Build, c: Ctx) =>
  [b.name, ...b.tags, b.subclass ? defs!.subclasses[b.subclass]?.n : "", ...[...WEAPON_SLOTS, ...ARMOR_SLOTS].map((s) => itemOf(c, b.items[s]?.id)?.name ?? "")].join(" ").toLowerCase();

/** This class's in-game loadouts as builds, in slot order, each with the saved build that matches it exactly. */
function gameLoadouts(cls: number, c: Ctx) {
  const ch = charFor(profile, cls);
  if (!ch || !defs) return [];
  const sub = (id: string) => ch.subclasses.find((x) => x.id === id)?.hash;
  return ch.loadouts.flatMap((l, i) => {
    if (l.empty) return [];
    const look = defs!.loadoutLook;
    const name = look?.names[l.nameHash] || `Loadout ${i + 1}`;
    const b = fromGameLoadout(cls, name, l.items, sub, c);
    return [{ i, b, name, icon: look?.icons[l.iconHash], color: look?.colors[l.colorHash], match: builds.find((x) => x.cls === cls && sameLoadout(x, b, defs!)) }];
  });
}

const rowIco = (c: Ctx, b: Build, slot: BuildSlot) => {
  const x = itemOf(c, b.items[slot]?.id);
  return x ? `<span class="bd-gico${x.rarity === "Exotic" ? " exotic" : ""}" title="${esc(x.name)}">${img(x.icon)}</span>` : `<span class="bd-gico none"></span>`;
};

/** The in-game loadout icon over its colour swatch; falls back to the subclass icon. */
const loadGlyph = (l: { icon?: string; color?: string }, sub?: string | null) =>
  l.icon
    ? `<span class="bd-lglyph"${l.color ? ` style="background-image:url('${esc(bungieUrl(l.color))}')"` : ""}>${img(l.icon)}</span>`
    : `<span class="bd-bico">${img(sub)}</span>`;

/** Search, filters, the class's saved builds and in-game loadouts, and the ways to add one. */
function library(c: Ctx) {
  const cls = listCls!;
  const ofCls = builds.filter((b) => b.cls === cls);
  const elOf = (b: Build) => (b.subclass ? defs!.subclasses[b.subclass]?.el ?? "" : "");
  const els = EL_ORDER.filter((el) => ofCls.some((b) => elOf(b) === el));
  const tags = [...new Set(ofCls.flatMap((b) => b.tags))].sort((a, b) => a.localeCompare(b));
  // A filter whose last build is gone switches itself off.
  if (elFilter && !els.includes(elFilter)) elFilter = null;
  if (tagFilter && !tags.includes(tagFilter)) tagFilter = null;
  const mine = ofCls.filter((b) => (!elFilter || elOf(b) === elFilter) && (!tagFilter || b.tags.includes(tagFilter))).sort((a, b) => lastUsed(b).localeCompare(lastUsed(a)));
  const game = gameLoadouts(cls, c);
  const q = listQuery.toLowerCase();
  const elIcon = (el: string) => Object.values(defs!.subclasses).find((s) => s.cls === cls && s.el === el)?.i;
  return `<div class="bd-libhead">
      <input class="bd-input" id="bd-q" type="search" placeholder="Search ${esc(CLASS_NAME(cls))} builds" value="${esc(listQuery)}" aria-label="Search builds by name, tag, subclass or gear">
      <div class="seg bd-clsseg" role="group" aria-label="Class">${classChoices()
        .map((k) => `<button data-act="lcls" data-cls="${k}" data-fk="cls-${k}" aria-pressed="${k === cls}">${CLASS_NAME(k)}<span class="count">${builds.filter((b) => b.cls === k).length}</span></button>`)
        .join("")}</div>
      ${els.length > 1 || tags.length ? `<div class="bd-filters">${
        els.length > 1 ? els.map((el) => `<button class="bd-fel" data-act="elfilter" data-el="${el}" data-fk="el-${el}" aria-pressed="${elFilter === el}" title="Only ${el} builds" aria-label="Only ${el} builds">${img(elIcon(el))}</button>`).join("") : ""
      }${tags.map((t) => `<button class="subchip" data-act="tagfilter" data-tag="${esc(t)}" data-fk="tag-${esc(t)}" aria-pressed="${tagFilter === t}">${esc(t)}</button>`).join("")}</div>` : ""}
    </div>
    <div class="bd-libscroll" data-keep="library">
      <div class="cap">Saved · ${mine.length}</div>
      <div class="bd-brows">${mine.map((b) => buildRow(b, c, !!q && !listText(b, c).includes(q), game.find((l) => l.match?.id === b.id))).join("") || `<p class="small muted">${ofCls.length ? "No build matches these filters." : `No ${esc(CLASS_NAME(cls))} builds saved yet.`}</p>`}</div>
      ${game.length
        ? `<div class="cap">In your game now · ${game.length}<button class="linkbtn" data-act="loadlist" data-fk="loadlist">View gear</button></div>
      <div class="bd-lgrid">${game
        .map((l) => {
          const sc = l.b.subclass ? defs!.subclasses[l.b.subclass] : null;
          return `<button class="bd-lbtn" data-act="loadgame" data-i="${l.i}" data-fk="game-${l.i}" title="${esc(l.name)}${l.match ? ` (saved as ${esc(l.match.name)})` : ""}" aria-label="${esc(`Open in-game loadout ${l.i + 1}, ${l.name}`)}">${loadGlyph(l, sc?.i)}<b>${l.i + 1}</b>${l.match ? `<i class="bd-lmatch">✓</i>` : ""}</button>`;
        })
        .join("")}</div>`
        : profileBusy ? loadingBlock("Reading in-game loadouts…") : ""}
    </div>
    <div class="bd-libfoot">
      <button class="btn primary bd-sm" data-act="new" data-cls="${cls}" data-fk="new">+ New build</button>
      <button class="btn bd-sm" data-act="import" data-fk="import">Import</button>
      <button class="linkbtn" data-act="importall" data-fk="importall" title="Add every DIM loadout you haven't imported yet as a build">Import all DIM loadouts</button>
      <span class="small muted" id="bd-impall" aria-live="polite">${esc(importMsg)}</span>
    </div>`;
}

function buildRow(b: Build, c: Ctx, hidden: boolean, game?: ReturnType<typeof gameLoadouts>[number]) {
  const sc = b.subclass ? defs!.subclasses[b.subclass] : null;
  const s = buildScore(b, c).total;
  const exotics = [...WEAPON_SLOTS, ...ARMOR_SLOTS].map((slot) => itemOf(c, b.items[slot]?.id)).filter((x) => x?.rarity === "Exotic").map((x) => x!.name);
  const sub = [b.tags.join(", "), exotics.join(" · ") || (sc ? sc.n : "No subclass")].filter(Boolean).join(" · ");
  const id = esc(b.id);
  return `<div class="bd-brow${b.id === cur?.id ? " on" : ""}" style="--el:var(--${sc?.el ?? "Unknown"})" data-id="${id}"${hidden ? " hidden" : ""}>
    <button class="bd-bopen" data-act="open" data-id="${id}" data-fk="open-${id}" aria-current="${b.id === cur?.id}">
      <span class="bd-bico">${img(sc?.i)}</span><span class="bd-bmeta"><b>${esc(b.name)}</b><span>${esc(sub)}</span></span>
      ${game ? `<span class="bd-bgame" title="Matches in-game loadout ${game.i + 1} (${esc(game.name)})">${loadGlyph(game)}</span>` : ""}${s !== null ? `<span class="bd-bscore t${scoreTier(s)}" title="Build rating">${s}</span>` : ""}
    </button>
    <button class="bd-bdel" data-act="askdel" data-id="${id}" data-fk="del-${id}" aria-label="${esc(`Delete ${b.name}`)}" title="Delete from Vault Rater">${TRASH}</button>
  </div>`;
}

/** The modal with every loadout in game order and its gear: click one to load it, Save keeps it as an EVR build. */
function openLoadoutList() {
  const c = ctx();
  const list = gameLoadouts(listCls!, c);
  let dlg = document.getElementById("bd-loadouts") as HTMLDialogElement | null;
  if (!dlg) {
    document.body.insertAdjacentHTML("beforeend", `<dialog class="bd-dialog bd-wide" id="bd-loadouts" aria-labelledby="bd-loadouts-h"></dialog>`);
    dlg = document.getElementById("bd-loadouts") as HTMLDialogElement;
    dlg.addEventListener("click", (e) => {
      const t = (e.target as HTMLElement).closest<HTMLElement>("[data-act]");
      if (t?.dataset.act === "closedlg") return dlg!.close();
      if (!t || !ACTIONS[t.dataset.act!]) return;
      dlg!.close();
      ACTIONS[t.dataset.act!](t);
    });
  }
  dlg.innerHTML = `<h3 id="bd-loadouts-h">In-game loadouts · ${esc(CLASS_NAME(listCls!))}</h3>
    <div class="bd-lrows">${list
      .map((l) => {
        const { i, b, match } = l;
        const sc = b.subclass ? defs!.subclasses[b.subclass] : null;
        return `<div class="bd-lrow" style="--el:var(--${sc?.el ?? "Unknown"})">
          <button class="bd-lopen" data-act="loadgame" data-i="${i}" title="Load this loadout into the builder">
            ${loadGlyph(l, sc?.i)}<span class="bd-lname"><b>${esc(l.name)}</b><small>${i + 1}</small></span>
            ${l.icon ? `<span class="bd-bico bd-lsub">${img(sc?.i)}</span>` : ""}
            <span class="bd-bgear">${WEAPON_SLOTS.map((s) => rowIco(c, b, s)).join("")}<i></i>${ARMOR_SLOTS.map((s) => rowIco(c, b, s)).join("")}</span>
            ${match ? `<span class="bd-lmatch" title="Matches your EVR build “${esc(match.name)}”">✓</span>` : ""}</button>
          ${match ? `<span class="bd-lsaved" title="Matches your EVR build">Saved as <b>${esc(match.name)}</b></span>` : `<button class="btn bd-sm" data-act="savegame" data-i="${i}" title="Save as an EVR build">Save</button>`}
        </div>`;
      })
      .join("")}</div>
    <div class="bd-dialog-btns"><button class="btn ghost" data-act="closedlg">Close</button></div>`;
  if (!dlg.open) dlg.showModal();
}

/** A small modal asking for a name (Enter confirms, Esc or Cancel aborts). */
function askName(title: string, initial: string, done: (name: string) => void) {
  document.getElementById("bd-name-dlg")?.remove();
  document.body.insertAdjacentHTML("beforeend", `<dialog class="bd-dialog" id="bd-name-dlg" aria-labelledby="bd-name-h"><form method="dialog">
    <h3 id="bd-name-h">${esc(title)}</h3>
    <input class="bd-input" name="n" maxlength="80" aria-label="Build name" value="${esc(initial)}" autocomplete="off" style="width:100%;margin-bottom:16px">
    <div class="bd-dialog-btns"><button class="btn primary" value="ok">Create</button><button class="btn ghost" value="cancel" formnovalidate>Cancel</button></div></form></dialog>`);
  const dlg = document.getElementById("bd-name-dlg") as HTMLDialogElement;
  const input = dlg.querySelector("input")!;
  dlg.addEventListener("close", () => {
    const name = input.value.trim();
    dlg.remove();
    if (dlg.returnValue === "ok" && name) done(name);
  });
  dlg.showModal();
  input.select();
}

/** Classes you have, most recently played first (Wrapped's play dates, else the vault's character order). */
const classChoices = () => {
  const played = (cls: string) => input!.data.wrapped?.characters?.find((x) => x.className === cls)?.lastPlayed ?? "";
  const chars = [...input!.vault.characters].sort((a, b) => played(b.className).localeCompare(played(a.className)));
  const have = [...new Set(chars.map((c) => CLASSES.indexOf(c.className as (typeof CLASSES)[number])).filter((x) => x >= 0))];
  return have.length ? have : [0, 1, 2];
};

/* ---------- Pieces both layouts share ---------- */

function emptyBuild() {
  const k = listCls ?? classChoices()[0];
  return `<div class="bd-empty glass">
    <div class="eyebrow">Start a ${esc(CLASS_NAME(k))} build</div><h2>What are you <span class="grad-text">playing</span>?</h2>
    <p class="muted">Start from scratch, or bring in what your ${esc(CLASS_NAME(k))} is wearing right now or a DIM loadout.</p>
    <div class="bd-pills"><button class="btn primary" data-act="new" data-cls="${k}">+ New ${esc(CLASS_NAME(k))} build</button><button class="btn" data-act="import">Import from a character or DIM</button></div></div>`;
}

const tagsHtml = (b: Build) =>
  `<div class="bd-tags">${b.tags.map((t, i) => `<span class="chip">${esc(t)}<button class="bd-x" data-act="untag" data-i="${i}" aria-label="Remove tag ${esc(t)}">✕</button></span>`).join("")}
    <input class="bd-input bd-taginput" id="bd-tag" placeholder="+ tag" maxlength="24" aria-label="Add a tag"></div>`;

function gameBadge(b: Build, c: Ctx) {
  const g = gameLoadouts(b.cls, c).find((l) => l.match?.id === b.id);
  return g ? ` <span class="bd-bgame" title="Matches in-game loadout ${g.i + 1} “${esc(g.name)}”">${loadGlyph(g)}<span class="bd-gname">In-game loadout ${g.i + 1}: ${esc(g.name)}</span></span>` : "";
}

/** Save state, Save, Equip, DIM, and Duplicate or Delete behind "⋯". */
function actions(b: Build) {
  const char = charFor(profile, b.cls);
  return `<div class="bd-savebar">
    <span class="small${unsaved() ? " dirty" : ""}" id="bd-saved" aria-live="polite">${unsaved() ? "Unsaved changes" : "Saved"}</span>
    <button class="btn ghost bd-sm" data-act="revert" data-fk="revert"${unsaved() ? "" : " disabled"}>Discard</button>
    <button class="btn" data-act="save" data-fk="save"${unsaved() ? "" : " disabled"}>Save</button>
    <button class="btn primary" data-act="equip" data-fk="equip"${char || !profile ? "" : " disabled"}>Equip${char ? ` on ${CLASS_NAME(b.cls)}` : ""}…</button>
    <button class="btn" data-act="dim" data-fk="dim">Export to DIM</button>
    <details class="bd-menu"><summary class="btn" data-fk="menu" aria-label="Duplicate or delete">⋯</summary>
      <div><button data-act="dup">Duplicate</button><button data-act="del" class="bd-menu-danger">Delete…</button></div></details>
  </div>`;
}

function ring(total: number | null) {
  const v = total ?? 0;
  return `<div class="bd-ring" style="--v:${v}" title="Build rating out of 100"><div><b class="num">${total ?? "—"}</b><span>${total === null ? "Unrated" : `${scoreTier(v)} tier`}</span></div></div>`;
}

const partsHtml = (score: ReturnType<typeof buildScore>) =>
  `<div class="bd-parts">${score.parts
    .map((p) => `<div class="bd-part" title="${esc(p.note)}"><span>${p.label}</span><span class="bd-pbar"><i style="width:${p.points ?? 0}%"></i></span><b class="num">${p.points === null ? "—" : Math.round(p.points)}</b></div>`)
    .join("")}</div>`;

/** Bar pieces for a stat line: armor, mods, Fonts, fragments (positive parts only), cut off at the total. */
function segments(l: { armor: number; mods: number; fonts: number; fragments: number; total: number }): [string, number][] {
  let left = Math.max(0, l.total);
  return ([["a", l.armor], ["m", l.mods], ["o", l.fonts], ["f", l.fragments]] as [string, number][]).map(([k, v]) => {
    const w = Math.min(left, Math.max(0, v));
    left -= w;
    return [k, w];
  });
}

function statsBlock(b: Build, c: Ctx) {
  const lines = statLines(b, c);
  const pct = (n: number) => `${(Math.max(0, n) / STAT_MAX) * 100}%`;
  const sum = lines.reduce((n, l) => n + l.total, 0);
  return `<section class="bd-sumsec bd-statsec"><div class="cap">Stats <span class="bd-capnote">${sum} total · 100 is full benefit, up to 200 enhanced</span></div>
    <div class="bd-slines">${lines
      .map((l) => {
        const met = l.target > 0 && l.total >= l.target;
        const sign = (n: number) => `${n > 0 ? "+" : ""}${n}`;
        const parts = [`Armor ${l.armor}`, l.mods ? `mods ${sign(l.mods)}` : "", l.fonts ? `Font ${sign(l.fonts)} (with Armor Charge)` : "", l.fragments ? `fragments ${sign(l.fragments)}` : ""].filter(Boolean).join(" · ");
        return `<div class="bd-sline" title="${esc(parts)}">
          <span class="bd-sname">${esc(l.name)}</span>
          <span class="bd-sbarwrap"><span class="bd-sbar">${segments(l).map(([k, v]) => `<i class="${k}" style="width:${pct(v)}"></i>`).join("")}
            <s style="left:50%"></s></span>
            <input class="bd-aim${l.target ? " set" : ""}" type="range" min="0" max="${STAT_MAX}" step="10" value="${l.target}" data-target="${l.hash}" data-fk="aim-${l.hash}" aria-label="${esc(l.name)} aim" aria-valuetext="${l.target ? `Aim ${l.target}` : "No aim"}" title="Drag to set an aim for ${esc(l.name)}; drag to 0 to clear"></span>
          <b class="num bd-stot${met ? " met" : l.target ? " short" : ""}${l.total < 0 ? " neg" : ""}">${l.total}</b>
          <span class="bd-aimv num">${l.target ? `/ ${l.target}` : ""}</span>
        </div>`;
      })
      .join("")}</div>
    <div class="bd-legend small muted"><span><i class="a"></i>Armor</span><span><i class="m"></i>Mods</span><span><i class="o"></i>Fonts</span><span><i class="f"></i>Fragments</span><span><u></u>Your aim: drag on a bar</span></div></section>`;
}

/** Armor set bonuses the build's armor pieces turn on (bonus details from the report's set data). */
function setsBlock(b: Build, c: Ctx) {
  const counts = new Map<string, number>();
  for (const s of ARMOR_SLOTS) {
    const n = armorOf(c, b.items[s]?.id)?.setName;
    if (n) counts.set(n, (counts.get(n) ?? 0) + 1);
  }
  if (!counts.size) return "";
  // Single pieces turn nothing on: one line for them, full bonus lists for sets of two or more.
  const singles = [...counts].filter(([, n]) => n < 2).map(([name]) => name);
  return `<section class="bd-sumsec"><div class="cap">Set bonuses</div><div class="bd-sets">${[...counts]
    .filter(([, n]) => n >= 2)
    .sort((x, y) => y[1] - x[1])
    .map(([name, n]) => {
      const bonuses = input!.data.sets?.[name]?.bonuses ?? [];
      return `<div class="bd-set"><div class="bd-sethead"><b>${esc(name)}</b><span class="num">${n} piece${n === 1 ? "" : "s"}</span></div>${bonuses
        .map((x) => `<div class="bd-bonus${n >= x.pieces ? " on" : ""}" title="${esc(x.description || x.effect || "")}"><span class="num">${x.pieces}pc</span>${tierChip(x.tier)}<span>${esc(x.name)}</span></div>`)
        .join("")}</div>`;
    })
    .join("")}${singles.length ? `<p class="small muted">One piece each: ${singles.map(esc).join(", ")}</p>` : ""}</div></section>`;
}

const notesBox = (b: Build) =>
  `<textarea id="bd-notes" rows="12" aria-label="Notes" placeholder="How to play it, what it's for, which artifact perks it wants…">${esc(b.notes)}</textarea>`;

/* ---------- Library layout ---------- */

function libraryLayout(b: Build | null, c: Ctx) {
  const rail = `<aside class="bd-rail glass" aria-label="Your builds">${library(c)}</aside>`;
  if (!b) return `<div class="bd-lib">${rail}<div class="bd-empty-col">${emptyBuild()}</div></div>`;
  const sc = b.subclass ? defs!.subclasses[b.subclass] : null;
  const score = buildScore(b, c);
  return `<div class="bd-lib">${rail}
    <section class="bd-main" aria-label="${esc(b.name)}">
      <header class="bd-head glass" style="--el:var(--${sc?.el ?? "Unknown"})">
        <div class="bd-head-ico">${img(sc?.i)}</div>
        <div class="bd-head-text">
          <div class="eyebrow">${esc(sc?.n ?? CLASS_NAME(b.cls))}${gameBadge(b, c)}</div>
          <input class="bd-name" id="bd-name" value="${esc(b.name)}" aria-label="Build name" maxlength="80">
          ${tagsHtml(b)}
        </div>
        ${actions(b)}
      </header>
      ${tabStrip(b, c)}
      <div class="bd-tabpane" id="bd-tabpane" role="tabpanel">${tabBody(b, c)}</div>
    </section>
    <aside class="bd-stats glass" aria-label="Rating and stats" data-keep="stats">
      <div class="bd-sumtop">${ring(score.total)}${partsHtml(score)}</div>
      ${statsBlock(b, c)}
      ${setsBlock(b, c)}
    </aside></div>`;
}

function tabStrip(b: Build, c: Ctx) {
  const sc = b.subclass ? defs!.subclasses[b.subclass] : null;
  const filled = (slots: readonly BuildSlot[]) => slots.filter((s) => itemOf(c, b.items[s]?.id)).length;
  const frags = sc ? socketsOf(sc, "fragments").filter((i) => !isEmptyPlug(defs!.plugs[b.plugs[i]])).length : 0;
  const mods = ARMOR_SLOTS.reduce((n, s) => n + (b.mods[s] ?? []).filter(Boolean).length, 0);
  const tabs: [Tab, string, string][] = [
    ["subclass", "Subclass", sc ? `${sc.el} · ${frags} fragment${frags === 1 ? "" : "s"}` : "Not picked"],
    ["weapons", "Weapons", `${filled(WEAPON_SLOTS)} of ${WEAPON_SLOTS.length} filled`],
    ["armor", "Armor", `${filled(ARMOR_SLOTS)} of ${ARMOR_SLOTS.length} filled`],
    ["mods", "Mods", `${mods} of ${ARMOR_SLOTS.length * MOD_SOCKETS} slots`],
    ["notes", "Notes", b.notes.trim() ? "Written" : "Empty"],
  ];
  return `<div class="bd-tabstrip glass" role="tablist" aria-label="Parts of the build">${tabs
    .map(([k, label, sub]) => `<button role="tab" data-act="tab" data-tab="${k}" data-fk="tab-${k}" aria-selected="${tab === k}" aria-controls="bd-tabpane"><b>${label}</b><span>${esc(sub)}</span></button>`)
    .join("")}</div>`;
}

function tabBody(b: Build, c: Ctx) {
  const sc = b.subclass ? defs!.subclasses[b.subclass] : null;
  if (tab === "subclass") return subclassCard(b, sc, c) + abilitiesCard(b, sc, c);
  if (tab === "notes") return `<section class="bd-card glass bd-notes">${notesBox(b)}</section>`;
  return `<section class="bd-card glass">${gearPane(b, c, tab)}</section>`;
}

/* ---------- Loadout layout ---------- */

function loadoutLayout(b: Build | null, c: Ctx) {
  const mine = builds.filter((x) => x.cls === listCls);
  const at = b ? [...mine].sort((x, y) => lastUsed(y).localeCompare(lastUsed(x))).findIndex((x) => x.id === b.id) : -1;
  const sc = b?.subclass ? defs!.subclasses[b.subclass] : null;
  const head = `<header class="bd-screen-head glass" style="--el:var(--${sc?.el ?? "Unknown"})">
    <div class="bd-switch">
      <button class="bd-switchbtn" data-act="switcher" data-fk="switcher" aria-expanded="${switcher}" aria-haspopup="dialog">
        <span class="bd-bico">${img(sc?.i)}</span><span class="bd-bmeta"><b>${b ? esc(CLASS_NAME(b.cls)) : esc(CLASS_NAME(listCls!))} builds</b><span>${at >= 0 ? `${at + 1} of ${mine.length}` : b ? "Not saved yet" : "Choose one"}</span></span><span class="bd-caret" aria-hidden="true"></span></button>
      ${switcher ? `<div class="bd-switchpop" role="dialog" aria-label="Your builds">${library(c)}</div>` : ""}
    </div>
    ${b
      ? `<div class="bd-head-text"><input class="bd-name" id="bd-name" value="${esc(b.name)}" aria-label="Build name" maxlength="80"><div class="bd-head-sub">${tagsHtml(b)}<span class="small muted">${sc ? esc(sc.n) : ""}${gameBadge(b, c)}</span></div></div>${actions(b)}`
      : ""}
  </header>`;
  if (!b) return `<div class="bd-screen">${head}${emptyBuild()}</div>`;
  const score = buildScore(b, c);
  return `<div class="bd-screen">${head}
    <div class="bd-columns">
      <div class="bd-side bd-side-weapons"><div class="cap">Weapons</div>${WEAPON_SLOTS.map((s) => weaponCard(b, c, s)).join("")}${setsBlock(b, c)}</div>
      <div class="bd-center">${stage(b, sc, c)}${dock ? dockPanel(b, c) : ""}</div>
      <div class="bd-side bd-side-armor"><div class="cap">Armor and mods</div>${ARMOR_SLOTS.map((s) => armorCard(b, c, s)).join("")}</div>
    </div>
    <section class="bd-statbar glass" aria-label="Rating and stats">
      <div class="bd-statbar-rate">${ring(score.total)}
        <details class="bd-menu bd-rating"><summary class="linkbtn" data-fk="rating">Rating details</summary><div>${partsHtml(score)}</div></details>
        <button class="linkbtn" data-act="gear" data-gt="notes" data-fk="notes">Notes${b.notes.trim() ? " ✓" : ""}</button></div>
      ${statsBlock(b, c)}
    </section></div>`;
}

/** The middle of the loadout layout: the subclass, its super in the centre with everything else around it. */
function stage(b: Build, sc: SubclassDef | null, c: Ctx) {
  const all = subclassButtons(b, c);
  if (!sc) return `<section class="bd-stage glass" style="--el:var(--Unknown)">${all}<p class="muted">Pick a subclass to choose its super, abilities, aspects and fragments.</p></section>`;
  const r = subclassRating(c.ratings, sc);
  const slots = fragmentSlots(b, defs!);
  const orb = (i: number) => socketChip(b, sc, i, c, slots, "orb");
  const g = (k: SocketGroup) => socketsOf(sc, k);
  const frags = g("fragments");
  const fragsIn = frags.filter((i, k) => k < slots && !isEmptyPlug(defs!.plugs[b.plugs[i]])).length;
  const why = r ? ROLES.map(([k, label]) => `${label} ${r.scores[k] ?? "—"}`).join(" · ") + (r.usage ? `. “${r.usage}”` : "") : "";
  return `<section class="bd-stage glass" style="--el:var(--${sc.el})" data-keep="stage">
    ${all}
    <div class="bd-stage-tools">${r ? `<span class="small muted" tabindex="0" data-tip="" data-tiptext="${esc(why)}">Aegis ${tierChip(r.tier)} ${r.total !== null ? `${r.total}/40` : ""}</span>` : "<span></span>"}${popSwitch()}</div>
    <div class="bd-ring-of">
      <div>${[...g("melee"), ...g("class")].map(orb).join("")}</div>
      <div class="bd-super">${g("super").map(orb).join("")}</div>
      <div>${[...g("grenade"), ...g("movement")].map(orb).join("")}</div>
    </div>
    <div class="bd-orbsplit">
      <div><div class="cap">Aspects <span class="bd-capnote">open ${slots} fragment slot${slots === 1 ? "" : "s"}</span></div>
        <div class="bd-orbrow">${g("aspects").map(orb).join("")}</div></div>
      ${g("other").length ? `<div><div class="cap">${sc.el === "Prismatic" ? "Prismatic" : "Also"}</div><div class="bd-orbrow">${g("other").map(orb).join("")}</div></div>` : ""}
    </div>
    <div class="cap">Fragments <span class="bd-capnote">${fragsIn} of ${slots} slots used</span></div>
    <div class="bd-orbrow bd-orbfrags">${frags.map(orb).join("")}</div>
  </section>`;
}

function weaponCard(b: Build, c: Ctx, slot: (typeof WEAPON_SLOTS)[number]) {
  const w = weaponOf(c, b.items[slot]?.id);
  const score = w ? c.scores.get(w.instanceId) : undefined;
  const on = dock === "weapons" && pick.weapon === slot;
  const perks = (w?.columns ?? []).filter((k) => k.active && k.kind !== "other");
  return `<button class="bd-slotcard${on ? " on" : ""}${w?.rarity === "Exotic" ? " exotic" : ""}" data-act="gear" data-slot="${slot}" data-fk="card-${slot}" aria-label="${esc(`${slot}: ${w ? w.name : "empty"}. Change`)}">
    <span class="bd-iico">${w ? img(w.icon) : `<span class="bd-plus">+</span>`}${tierChip(weaponTier(w?.instanceId))}</span>
    <span class="bd-imeta"><span class="cap">${slot}</span><b>${w ? esc(w.name) : b.items[slot] ? "Missing item" : "Choose a weapon"}</b>${w ? `<span class="sm">${esc(w.type)} · <span class="el" style="color:var(--${esc(w.element)})"><i></i><span>${esc(w.element)}</span></span></span>` : ""}
      ${perks.length ? `<span class="bd-miniperks">${perks.map((k) => `<span title="${esc(`${PERK_KIND[k.kind] ?? "Perk"}: ${k.active}`)}">${img(k.icons?.[k.active!], k.active!)}</span>`).join("")}</span>` : ""}</span>
    ${score !== undefined ? `<span class="bd-iscore" title="Vault score">${score}</span>` : ""}</button>`;
}

function armorCard(b: Build, c: Ctx, slot: GearSlot) {
  const a = armorOf(c, b.items[slot]?.id);
  const score = a ? c.scores.get(a.instanceId) : undefined;
  const mods = b.mods[slot] ?? Array(MOD_SOCKETS).fill(0);
  const used = modEnergy(mods, defs!);
  const on = (dock === "armor" || dock === "mods") && pick.armor === slot;
  return `<div class="bd-slotcard bd-armorslot${on ? " on" : ""}${a?.rarity === "Exotic" ? " exotic" : ""}">
    <button class="bd-rowbtn" data-act="gear" data-slot="${slot}" data-fk="card-${slot}" aria-label="${esc(`${slot}: ${a ? a.name : "empty"}. Change`)}">
      <span class="bd-iico">${a ? img(a.icon) : `<span class="bd-plus">+</span>`}${a?.gearTier ? `<span class="tier tU">T${a.gearTier}</span>` : ""}</span>
      <span class="bd-imeta"><span class="cap">${slot}</span><b>${a ? esc(a.name) : b.items[slot] ? "Missing item" : `Choose ${slot === "Arms" ? "arms" : slot.toLowerCase()}`}</b>${a ? `<span class="sm">${esc([a.archetype ?? "Legacy", a.setName ?? "", `${a.statTotal} total`].filter(Boolean).join(" · "))}</span>` : ""}</span>
      ${score !== undefined ? `<span class="bd-iscore" title="Vault score">${score}</span>` : ""}</button>
    <div class="bd-modline">${mods
      .map((h, k) => {
        const p = h ? defs!.plugs[h] : undefined;
        const kind = k === 0 ? "General" : slot;
        return `<button class="bd-mod${p ? "" : " is-empty"}" data-act="gear" data-gt="mods" data-slot="${slot}" data-fk="mod-${slot}-${k}"${p ? ` data-tip="" data-tipplug="${p.h}"` : ""} aria-label="${esc(p ? `${kind} mod: ${p.n}, ${p.cost ?? 0} energy. Change` : `Add a ${kind.toLowerCase()} mod`)}">${p ? img(p.i) : `<span class="bd-plus">${k === 0 ? "G" : "+"}</span>`}</button>`;
      })
      .join("")}<span class="bd-energy${used > ARMOR_ENERGY ? " over" : ""}" title="Mod energy used"><span style="width:${Math.min(100, (used / ARMOR_ENERGY) * 100)}%"></span><b class="num">${used}/${ARMOR_ENERGY}</b></span></div>
  </div>`;
}

/** The picker (or notes) over the middle of the loadout layout, so weapons and armor stay in view. */
function dockPanel(b: Build, c: Ctx) {
  const title = dock === "notes" ? "Notes" : dock === "weapons" ? `${pick.weapon} weapon` : dock === "armor" ? pick.armor : `${pick.armor} mods`;
  return `<section class="bd-dock" role="region" aria-label="${esc(title)}" data-keep="dock">
    <div class="bd-dock-head"><h3>${esc(title)}</h3><button class="btn ghost bd-sm" data-act="dockclose" data-fk="dockclose">Close</button></div>
    ${dock === "notes" ? notesBox(b) : gearPane(b, c, dock!, false)}
  </section>`;
}

/* ---------- Picking gear and mods ---------- */

/**
 * The gear picker for one tab. The library layout shows the slot switcher and the equipped item's full details
 * above the list; the loadout layout already has both on screen, so it shows the list alone.
 */
function gearPane(b: Build, c: Ctx, kind: GearTab, full = true) {
  if (kind === "mods") return `${modSockets(b, full ? ARMOR_SLOTS : [pick.armor])}${picker(b, c, kind)}`;
  const slot: BuildSlot = kind === "weapons" ? pick.weapon : pick.armor;
  const has = !!itemOf(c, b.items[slot]?.id);
  const remove = b.items[slot] ? `<button class="linkbtn bd-clear" data-act="gclear" data-slot="${slot}" data-fk="clear">Remove from this build</button>` : "";
  if (!full) return `${remove}${picker(b, c, kind)}`;
  const slots = kind === "weapons" ? WEAPON_SLOTS : ARMOR_SLOTS;
  return `<div class="bd-slots" style="--n:${slots.length}">${slots
    .map((s) => {
      const x = itemOf(c, b.items[s]?.id);
      const score = x ? c.scores.get(x.instanceId) : undefined;
      return `<button class="bd-slotbtn${x?.rarity === "Exotic" ? " exotic" : ""}" data-act="slot" data-slot="${s}" data-fk="slot-${s}" aria-pressed="${s === slot}" title="${esc(x?.name ?? `Choose ${s}`)}">
        <span class="bd-iico">${x ? img(x.icon) : `<span class="bd-plus">+</span>`}${kind === "weapons" ? tierChip(weaponTier(x?.instanceId)) : ""}</span>
        <span class="cap">${s}</span><b>${x ? esc(x.name) : "Empty"}</b>${score !== undefined ? `<span class="bd-iscore">${score}</span>` : ""}</button>`;
    })
    .join("")}</div>
    ${has ? `<div class="${kind === "armor" ? "bd-armorcard" : "bd-wlist"}">${kind === "weapons" ? weaponRow(b, c, pick.weapon) : armorRow(b, c, pick.armor)}</div>` : ""}
    ${remove}${picker(b, c, kind)}`;
}

function modSockets(b: Build, slots: readonly GearSlot[]) {
  return `<div class="bd-tmodlist">${slots.map((s) => {
    const mods = b.mods[s] ?? Array(MOD_SOCKETS).fill(0);
    const used = modEnergy(mods, defs!);
    return `<div class="bd-tmods${pick.armor === s ? " on" : ""}"><button class="bd-tmlabel" data-act="slot" data-slot="${s}" data-fk="modslot-${s}" aria-pressed="${pick.armor === s}">${s}</button>${Array.from({ length: MOD_SOCKETS }, (_, k) => {
      const p = mods[k] ? defs!.plugs[mods[k]] : undefined;
      return p
        ? `<button class="bd-mod" data-act="gunmod" data-slot="${s}" data-k="${k}" data-fk="sock-${s}-${k}" title="${esc(`${p.n}: click to remove`)}" aria-label="Remove ${esc(p.n)}">${img(p.i)}${p.cost ? `<i>${p.cost}</i>` : ""}</button>`
        : `<button class="bd-mod is-empty" data-act="slot" data-slot="${s}" data-fk="sock-${s}-${k}" aria-label="Add a mod to ${s}"><span class="bd-plus">${k === 0 ? "G" : "+"}</span></button>`;
    }).join("")}<span class="bd-energy${used > ARMOR_ENERGY ? " over" : ""}" title="Mod energy used"><span style="width:${Math.min(100, (used / ARMOR_ENERGY) * 100)}%"></span><b class="num">${used}/${ARMOR_ENERGY}</b></span></div>`;
  }).join("")}</div>`;
}

const pickSorts = (kind: GearTab, c: Ctx): [string, string][] =>
  kind === "weapons" ? [["score", "Vault score"], ["tier", "Aegis tier"], ["name", "Name"]]
  : kind === "armor" ? [["score", "Vault score"], ["total", "Stat total"], ...STAT_HASHES.map((h): [string, string] => [`s${h}`, `${c.statNames[h]} stat`]), ["name", "Name"]]
  : [["name", "Name"], ["cost", "Energy cost"]];

const pickFilters = (kind: GearTab): [string, string][] =>
  kind === "weapons" ? [["all", "All"], ["exotic", "Exotic"], ...["Kinetic", "Arc", "Solar", "Void", "Stasis", "Strand"].map((e): [string, string] => [e, e])]
  : kind === "armor" ? [["all", "All"], ["exotic", "Exotic"], ["legendary", "Legendary"], ["t5", "Tier 5"]]
  : [["all", "All"], ["stat", "Stat mods"], ["general", "General"], ["slot", `${pick.armor} only`]];

function picker(b: Build, c: Ctx, kind: GearTab) {
  const sorts = pickSorts(kind, c);
  if (!sorts.some(([k]) => k === pick.sort)) pick.sort = sorts[0][0];
  const filters = pickFilters(kind);
  if (!filters.some(([k]) => k === pick.filter)) pick.filter = "all";
  const what = kind === "weapons" ? `for the ${pick.weapon} slot` : kind === "armor" ? `for ${pick.armor}` : `mods for ${pick.armor}`;
  return `<div class="bd-picker">
    <div class="bd-picker-head"><span class="cap">Choose ${esc(what)}</span>
      <input class="bd-input" id="bd-pq" type="search" placeholder="Search" aria-label="Search" value="${esc(pick.q)}">
      <select id="bd-psort" aria-label="Sort by">${sorts.map(([k, l]) => `<option value="${k}"${k === pick.sort ? " selected" : ""}>${esc(l)}</option>`).join("")}</select></div>
    <div class="subchips">${filters.map(([k, l]) => `<button class="subchip" data-act="gfilter" data-f="${esc(k)}" data-fk="f-${esc(k)}" aria-pressed="${k === pick.filter}">${esc(l)}</button>`).join("")}</div>
    <p class="small bd-gnote" aria-live="polite">${esc(pick.note)}</p>
    <div class="bd-glist" id="bd-plist" data-kind="${kind}" data-keep="list-${kind}-${kind === "weapons" ? pick.weapon : pick.armor}" role="listbox" aria-multiselectable="${kind === "mods"}" aria-label="Choices">${pickRows(b, c, kind)}</div>
    ${kind === "mods" ? `<div class="bd-gdetail" id="bd-gdetail"><p class="small muted">Point at a mod to see what it does.</p></div>` : ""}
  </div>`;
}

function pickItems(c: Ctx, kind: "weapons" | "armor"): (WeaponRecord | ArmorRecord)[] {
  const slot = kind === "weapons" ? pick.weapon : pick.armor;
  const cls = CLASS_NAME(cur!.cls);
  const q = pick.q.trim().toLowerCase();
  const list: (WeaponRecord | ArmorRecord)[] = kind === "weapons" ? c.vault.weapons : c.vault.armor.filter((a) => a.classType === cls || a.classType === "Any");
  const pass = (x: WeaponRecord | ArmorRecord) => {
    if (x.slot !== slot) return false;
    if (pick.filter === "exotic" && x.rarity !== "Exotic") return false;
    if (pick.filter === "legendary" && x.rarity === "Exotic") return false;
    if (pick.filter === "t5" && (x.kind !== "armor" || x.gearTier !== 5)) return false;
    if (x.kind === "weapon" && !["all", "exotic"].includes(pick.filter) && x.element !== pick.filter) return false;
    if (!q) return true;
    const text = x.kind === "weapon" ? `${x.name} ${x.type} ${x.element} ${x.frame}` : `${x.name} ${x.archetype} ${x.setName}`;
    return `${text} ${x.rarity}`.toLowerCase().includes(q);
  };
  const score = (x: WeaponRecord | ArmorRecord) => c.scores.get(x.instanceId) ?? -1;
  const key: Record<string, (x: WeaponRecord | ArmorRecord) => number> = {
    score,
    tier: (x) => TIER_POINTS[weaponTier(x.instanceId) ?? ""] ?? -1,
    total: (x) => (x.kind === "armor" ? x.statTotal : 0),
  };
  const by = pick.sort.startsWith("s") && pick.sort !== "score" ? (x: WeaponRecord | ArmorRecord) => (x.kind === "armor" ? x.stats[c.statNames[Number(pick.sort.slice(1))]] ?? 0 : 0) : key[pick.sort];
  const out = list.filter(pass);
  return pick.sort === "name" ? out.sort((x, y) => x.name.localeCompare(y.name)) : out.sort((x, y) => by(y) - by(x) || score(y) - score(x));
}

function pickMods(): PlugDef[] {
  const q = pick.q.trim().toLowerCase();
  const pcis = pick.filter === "general" ? [GENERAL_PCI] : pick.filter === "slot" ? [MOD_PCI[pick.armor]] : [MOD_PCI[pick.armor], GENERAL_PCI];
  const out = pcis
    .flatMap((pci) => defs!.mods[pci] ?? [])
    .map((h) => defs!.plugs[h])
    .filter((p): p is PlugDef => !!p && !isEmptyPlug(p) && (pick.filter !== "stat" || !!p.st?.length) && (!q || `${p.n} ${p.d}`.toLowerCase().includes(q)));
  return pick.sort === "cost" ? out.sort((x, y) => (y.cost ?? 0) - (x.cost ?? 0) || x.n.localeCompare(y.n)) : out.sort((x, y) => x.n.localeCompare(y.n));
}

function pickRows(b: Build, c: Ctx, kind: GearTab) {
  if (kind === "mods") {
    const mods = b.mods[pick.armor] ?? [];
    const free = ARMOR_ENERGY - modEnergy(mods, defs!);
    return (
      pickMods()
        .map((p) => {
          const n = mods.filter((h) => h === p.h).length;
          const cant = (p.cost ?? 0) > free;
          return `<button class="bd-grow bd-gmod${n ? " on" : ""}${cant ? " dim" : ""}" role="option" aria-selected="${n > 0}" data-act="gmod" data-h="${p.h}" data-fk="pmod-${p.h}" title="${esc(cant ? `Needs ${p.cost} energy, ${free} free on ${pick.armor}` : p.n)}">
            <span class="bd-iico">${img(p.i)}${p.cost ? `<span class="bd-cost">${p.cost}</span>` : ""}</span>
            <span class="bd-gmeta"><b>${esc(p.n)}</b><span>${p.c === GENERAL_PCI ? "General" : esc(pick.armor)}${p.st ? " · " + p.st.map(([h, v]) => `+${v} ${esc(c.statNames[h])}`).join(", ") : ""}${clarity[p.h] ? " · Clarity" : ""}</span></span>
            ${n ? `<span class="bd-count num">×${n}</span>` : ""}</button>`;
        })
        .join("") || `<p class="small muted">Nothing matches.</p>`
    );
  }
  const all = pickItems(c, kind);
  const picked = new Set(Object.values(b.items).map((x) => x?.id));
  return (
    all
      .slice(0, pick.shown)
      .map((x) => {
        const score = c.scores.get(x.instanceId);
        const on = picked.has(x.instanceId);
        const sub =
          x.kind === "weapon"
            ? `${x.type} · <span class="el" style="color:var(--${esc(x.element)})"><i></i><span>${esc(x.element)}</span></span>`
            : `${esc(x.archetype ?? "Legacy")}${x.setName ? ` · ${esc(x.setName)}` : ""}`;
        const stats =
          x.kind === "armor"
            ? `<span class="bd-gstats">${STAT_HASHES.map((h) => {
                const v = x.stats[c.statNames[h]] ?? 0;
                return `<span class="${v >= 25 ? "hi" : v <= 0 ? "lo" : ""}" title="${esc(c.statNames[h])}"><i>${esc((c.statNames[h] ?? "").slice(0, 3))}</i>${v}</span>`;
              }).join("")}<span class="tot" title="Stat total"><i>Tot</i>${x.statTotal}</span></span>`
            : `<span></span>`;
        return `<button class="bd-grow${on ? " on" : ""}${x.rarity === "Exotic" ? " exotic" : ""}" role="option" aria-selected="${on}" data-act="gpick" data-id="${esc(x.instanceId)}" data-fk="pick-${esc(x.instanceId)}">
          <span class="bd-iico">${img(x.icon)}${x.kind === "weapon" ? tierChip(weaponTier(x.instanceId)) : x.gearTier ? `<span class="tier tU">T${x.gearTier}</span>` : ""}</span>
          <span class="bd-gmeta"><b>${esc(x.name)}</b><span>${sub} · ${esc(where(x.location))}</span></span>
          ${stats}${score !== undefined ? `<span class="bd-iscore" title="Vault score">${score}</span>` : `<span></span>`}<span class="bd-check" aria-hidden="true"></span></button>`;
      })
      .join("") + (all.length > pick.shown ? `<button class="btn ghost bd-more" data-act="gmore" data-fk="more">Show all ${all.length}</button>` : "") || `<p class="small muted">Nothing matches.</p>`
  );
}

/** Redraws only the picker's list, so typing in its search box keeps the focus and the caret. */
function redrawRows() {
  const box = panel?.querySelector<HTMLElement>("#bd-plist");
  if (box && cur) patchHtml(box, pickRows(cur, ctx(), box.dataset.kind as GearTab));
}

/** Opens the picker for a slot: its tab in the library layout, the panel in the loadout layout. */
function openSlot(slot: BuildSlot | undefined, kind?: GearTab | "notes") {
  kind ??= slot && isArmorSlot(slot) ? "armor" : "weapons";
  if (slot && isWeaponSlot(slot)) pick.weapon = slot as (typeof WEAPON_SLOTS)[number];
  if (slot && isArmorSlot(slot)) pick.armor = slot;
  resetPick();
  closePop();
  if (layout === "library") tab = kind;
  else dock = kind;
  draw();
  if (layout === "loadout") panel?.querySelector<HTMLElement>(".bd-dock")?.scrollIntoView({ block: "nearest", behavior: "smooth" });
}

/** A click on an item in the list: put it in the build, or take it out if it's already there. */
function pickItem(id: string) {
  const c = ctx();
  const x = itemOf(c, id);
  if (!cur || !x || x.slot === "Unknown") return;
  const s = x.slot as BuildSlot;
  pick.note = "";
  if (cur.items[s]?.id === x.instanceId) {
    delete cur.items[s];
    pick.note = `${s} cleared.`;
  } else {
    const clash = exoticClash(cur, c, s, x);
    if (clash) (delete cur.items[clash]), (pick.note = `Only one exotic ${x.kind}: took it out of ${clash}.`);
    cur.items[s] = { id: x.instanceId, hash: x.itemHash };
  }
  touch();
}

function pickMod(hash: number) {
  if (!cur) return;
  const p = defs!.plugs[hash];
  const mods = [...(cur.mods[pick.armor] ?? Array(MOD_SOCKETS).fill(0))];
  const k = p.c === GENERAL_PCI ? (mods[0] ? -1 : 0) : mods.findIndex((h, j) => j > 0 && !h);
  const free = ARMOR_ENERGY - modEnergy(mods, defs!);
  pick.note = k < 0 ? `No free ${p.c === GENERAL_PCI ? "general" : pick.armor} socket: click the mod above to remove it.` : (p.cost ?? 0) > free ? `${p.n} needs ${p.cost} energy; ${pick.armor} has ${free} free.` : "";
  if (pick.note) return draw();
  mods[k] = p.h;
  cur.mods[pick.armor] = mods;
  touch();
}

/* ---------- Subclass ---------- */

/** The subclass choice: one button per element, with Aegis's tier. */
function subclassButtons(b: Build, c: Ctx) {
  const all = Object.values(defs!.subclasses)
    .filter((s) => s.cls === b.cls)
    .sort((x, y) => EL_ORDER.indexOf(x.el) - EL_ORDER.indexOf(y.el));
  const char = charFor(profile, b.cls);
  const owned = (s: SubclassDef) => !char || char.subclasses.some((x) => x.hash === s.h);
  return `<div class="bd-els" role="radiogroup" aria-label="Subclass">${all
    .map((s) => {
      const r = subclassRating(c.ratings, s);
      return `<button class="bd-el${s.h === b.subclass ? " on" : ""}" role="radio" aria-checked="${s.h === b.subclass}" data-act="subclass" data-h="${s.h}" data-fk="sub-${s.h}" aria-label="${esc(`${s.el}${r ? `, Aegis tier ${r.tier}` : ""}`)}" style="--el:var(--${s.el})"
        ${owned(s) ? `data-tip="${s.h}" aria-describedby="bd-tip"` : `title="Not unlocked on this character" disabled`}>
        ${img(s.i)}<span>${esc(s.el)}</span>${tierChip(r?.tier)}</button>`;
    })
    .join("")}</div>`;
}

/** Subclass choice and Aegis's view of it. The slots themselves are in the Abilities card below. */
function subclassCard(b: Build, sc: SubclassDef | null, c: Ctx) {
  const picker = subclassButtons(b, c);
  if (!sc) return `<section class="bd-card glass bd-subclass"><div class="bd-card-head"><h3>Subclass</h3></div>${picker}<p class="small muted">Pick a subclass to choose its super, abilities, aspects and fragments.</p></section>`;
  const r = subclassRating(c.ratings, sc);
  return `<section class="bd-card glass bd-subclass" style="--el:var(--${sc.el})">
    <div class="bd-card-head"><h3>Subclass</h3>${r ? `<span class="small muted">Aegis ${tierChip(r.tier)} ${r.total !== null ? `${r.total}/40` : ""}</span>` : ""}</div>
    ${picker}
    ${r ? `<div class="bd-roles">${ROLES.map(([k, label, why]) => `<div tabindex="0" data-tip="" data-tiptext="${esc(why)}" aria-label="${esc(`${label} ${r.scores[k] ?? "unrated"} of 10. ${why}`)}"><span>${label}</span><b class="num">${r.scores[k] ?? "—"}</b><i style="width:${(r.scores[k] ?? 0) * 10}%"></i></div>`).join("")}</div>
      ${r.usage ? `<p class="small muted bd-usage">“${esc(r.usage)}”</p>` : ""}` : ""}
  </section>`;
}

const popSwitch = () =>
  `<span class="bd-popmode"><span class="small muted">${popMode === "hover" ? "Rest on a slot, or click it, to change it" : "Click a slot to change it"}</span>
    <span class="seg" role="group" aria-label="Open slot pickers on">${(["hover", "click"] as const).map((m) => `<button data-act="popmode" data-m="${m}" data-fk="pm-${m}" aria-pressed="${popMode === m}">${m === "hover" ? "Hover" : "Click"}</button>`).join("")}</span></span>`;

/** The subclass's slots: the super large beside the abilities, then aspects, then fragments under them. */
function abilitiesCard(b: Build, sc: SubclassDef | null, c: Ctx) {
  if (!sc) return "";
  const slots = fragmentSlots(b, defs!);
  const group = (g: SocketGroup) => socketsOf(sc, g);
  const chips = (list: number[], kind: ChipKind) => list.map((i) => socketChip(b, sc, i, c, slots, kind)).join("");
  // The game's order: class ability, jump, melee, grenade.
  const abilities = (["class", "movement", "melee", "grenade"] as const).flatMap(group);
  const frags = group("fragments");
  const fragsIn = frags.filter((i, k) => k < slots && !isEmptyPlug(defs!.plugs[b.plugs[i]])).length;
  return `<section class="bd-card glass bd-abilities" style="--el:var(--${sc.el})">
    <div class="bd-card-head"><h3>Abilities</h3>${popSwitch()}</div>
    <div class="bd-kit">
      <div class="bd-kit-super">${chips(group("super"), "super")}</div>
      <div class="bd-kit-list">${chips(abilities, "wide")}</div>
    </div>
    ${group("other").length ? `<div class="bd-abgrid">${chips(group("other"), "wide")}</div>` : ""}
    <div class="bd-fragsec bd-aspsec">
      <div class="cap">Aspects <span class="bd-capnote">open ${slots} fragment slot${slots === 1 ? "" : "s"}</span></div>
      <div class="bd-abgrid">${chips(group("aspects"), "wide")}</div>
    </div>
    <div class="bd-fragsec">
      <div class="cap">Fragments <span class="bd-capnote">${fragsIn} of ${slots} slots used</span></div>
      <div class="bd-frags">${chips(frags, "pill")}</div>
      ${slots ? `<div class="bd-fragbtn"><button class="btn bd-sm" data-pop="${frags[0]}" aria-haspopup="dialog">Modify fragments</button></div>` : ""}
    </div>
  </section>`;
}

type ChipKind = "super" | "wide" | "pill" | "orb";

/** The first sentence or line of a plug's description, for the space beside its icon. */
const blurb = (p?: PlugDef) => (p?.d ?? "").split(/\n/)[0].replace(/\[[^\]]+\]\s*/g, "").replace(/^[\s:;,.-]+/, "").trim();

function socketChip(b: Build, sc: SubclassDef, i: number, c: Ctx, slots: number, kind: ChipKind = "wide") {
  const s = sc.sockets[i];
  const p = defs!.plugs[b.plugs[i] ?? s.init];
  const locked = s.plugs.length < 2;
  const off = s.group === "fragments" && socketsOf(sc, "fragments").indexOf(i) >= slots;
  const empty = isEmptyPlug(p);
  const rated = s.group === "aspects" ? aspectRating(c.ratings, p) : s.group === "fragments" ? fragmentRating(c.ratings, p) : null;
  const label = s.group === "other" ? p?.t ?? GROUP_LABEL.other : GROUP_LABEL[s.group];
  const name = empty ? (off ? "Locked" : kind === "pill" ? "Empty slot" : "Empty") : p?.n ?? "";
  const icon = empty ? `<span class="bd-plus">${off ? LOCK : "+"}</span>` : img(p?.i);
  const desc = !empty && (kind === "wide" || kind === "super") ? blurb(p) : "";
  const stats = (p?.st ?? []).map(([h, v]) => statChip(h, v)).join("");
  const inner =
    kind === "orb"
      ? `<span class="bd-sico">${icon}${rated ? tierChip(rated.tier) : ""}</span><b>${esc(name)}</b>${s.group === "fragments" ? stats : `<span class="cap">${esc(label)}</span>`}`
      : `<span class="bd-sico">${icon}${rated ? tierChip(rated.tier) : ""}</span>
    <span class="bd-cmeta">${kind === "pill" ? "" : `<span class="cap">${esc(label)}</span>`}<b>${esc(name)}</b>${stats}${desc ? `<span class="bd-cdesc">${esc(desc)}</span>` : ""}</span>`;
  const cls = `bd-chip bd-k-${kind}${empty ? " is-empty" : ""}`;
  // An orb has no room for the description, so it shows it on hover.
  const about = kind === "orb" && !empty && p ? ` title="${esc(`${p.n}: ${blurb(p)}`)}"` : "";
  if (locked || off)
    return `<span class="${cls} ${off ? "off" : "fixed"}" ${off ? `title="Pick aspects with more fragment slots to use this one"` : `data-tip="" data-tiptext="${esc(`${label}: ${p?.n ?? ""}. Fixed for this subclass.`)}" tabindex="0"`}>${inner}</span>`;
  return `<button class="${cls}${pop?.i === i ? " open" : ""}" data-pop="${i}"${popMode === "click" ? about : ""} aria-haspopup="dialog" aria-expanded="${pop?.i === i}" aria-label="${esc(`${label}: ${empty ? "empty" : p?.n}. Change`)}">${inner}</button>`;
}

const LOCK = `<svg class="bd-lock" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 10V7a5 5 0 0 1 10 0v3h1a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1h1zm2 0h6V7a3 3 0 0 0-6 0v3z"/></svg>`;

/* ---------- Subclass hover card ---------- */

/** What a subclass is: the game's description, Aegis's rating and any community notes. Shown on hover and keyboard focus. */
function subclassTip(h: number) {
  const s = defs!.subclasses[h];
  if (!s) return "";
  const r = subclassRating(cachedRatings(), s);
  const info = infoFor(cachedRatings(), s.n);
  const notes = clarity[s.h] ?? [];
  const supers = socketsOf(s, "super").flatMap((i) => s.sockets[i].plugs).map((p) => defs!.plugs[p]?.n).filter((n): n is string => !!n && !/^Empty /i.test(n));
  const aspects = socketsOf(s, "aspects").length;
  return `<div class="bd-dhead">${img(s.i)}<div><b>${esc(s.n)}</b><span>${esc(CLASS_NAME(s.cls))} · ${esc(s.el)}</span></div>${r ? `<span class="bd-dtier">${tierChip(r.tier)}<span>${r.total !== null ? `${r.total}/40` : ""}</span></span>` : ""}</div>
    ${s.d ? `<p class="bd-desc bd-flavor">“${esc(s.d)}”</p>` : ""}
    ${supers.length ? `<div class="bd-tipline"><span class="cap">Supers</span><span>${[...new Set(supers)].map(esc).join(" · ")}</span></div>` : ""}
    <div class="bd-tipline"><span class="cap">Slots</span><span>${aspects} aspect${aspects === 1 ? "" : "s"} · fragments by aspect</span></div>
    ${notes.length ? `<div class="bd-clarity"><div class="cap">Clarity · community tested</div>${notes.map((t) => `<p>${esc(t)}</p>`).join("")}</div>` : ""}
    ${r ? `<div class="bd-aegis"><div class="cap">Aegis · ${esc(r.tier)} tier</div>
      <div class="bd-tiproles">${ROLES.map(([k, label]) => `<span>${label} <b class="num">${r.scores[k] ?? "—"}</b></span>`).join("")}</div>
      ${r.supers ? `<div><span>Picks</span><p>${esc(r.supers)}</p></div>` : ""}${r.usage ? `<div><span>Why</span><p>${esc(r.usage)}</p></div>` : ""}</div>` : ""}
    ${info && !r ? `<p class="small muted">${esc(info)}</p>` : ""}`;
}

function tipEl(): HTMLElement {
  let el = document.getElementById("bd-tip");
  if (!el) {
    document.body.insertAdjacentHTML("beforeend", `<div class="bd-tip" id="bd-tip" role="tooltip" hidden></div>`);
    el = document.getElementById("bd-tip")!;
    addEventListener("scroll", () => hideTip(), { passive: true });
  }
  return el;
}
function showTip(t: HTMLElement) {
  const el = tipEl();
  const plug = t.dataset.tipplug ? defs!.plugs[Number(t.dataset.tipplug)] : undefined;
  const html = plug ? plugDetail(plug, "other", null, true) : t.dataset.tiptext ? `<p>${esc(t.dataset.tiptext)}</p>` : subclassTip(Number(t.dataset.tip));
  if (!html) return;
  el.innerHTML = html;
  el.hidden = false;
  const r = t.getBoundingClientRect();
  const below = r.bottom + 8 + el.offsetHeight < innerHeight;
  el.style.left = `${Math.max(8, Math.min(r.left, innerWidth - el.offsetWidth - 8))}px`;
  el.style.top = `${below ? r.bottom + 8 : Math.max(8, r.top - el.offsetHeight - 8)}px`;
}
const hideTip = () => {
  const el = document.getElementById("bd-tip");
  if (el) el.hidden = true;
};

/* ---------- Socket popover ---------- */

/** The open popover: the socket it belongs to, and whether a click or tap pinned it open. */
let pop: { i: number; pinned: boolean; q: string; detail: number | null } | null = null;
/** How slot popovers open: on hover (after a short rest, so sweeping the mouse across slots opens nothing) or only on click. Remembered in this browser. */
let popMode: "hover" | "click" = (() => {
  try {
    return localStorage.getItem("vr-bd-popmode") === "click" ? "click" : "hover";
  } catch {
    return "hover";
  }
})();
/** Hover intent: the pointer has to rest this long on a slot before its popover opens (or replaces an open one). */
const HOVER_OPEN_MS = 350;
const HOVER_SWITCH_MS = 300;
let popTimer = 0;

function popEl(): HTMLElement {
  let el = document.getElementById("bd-pop");
  if (el) return el;
  document.body.insertAdjacentHTML("beforeend", `<div class="bd-pop" id="bd-pop" role="dialog" hidden></div>`);
  el = document.getElementById("bd-pop")!;
  el.addEventListener("pointerenter", () => clearTimeout(popTimer));
  el.addEventListener("pointerleave", (e) => e.pointerType === "mouse" && !pop?.pinned && closeSoon());
  el.addEventListener("click", (e) => {
    const t = (e.target as HTMLElement).closest<HTMLElement>("[data-ph], [data-popclose]");
    if (!t) return;
    if (t.dataset.popclose !== undefined) return closePop(true);
    if (t.getAttribute("aria-disabled") !== "true") pickPlug(Number(t.dataset.ph));
  });
  const showDetail = (e: Event) => {
    const t = (e.target as HTMLElement).closest<HTMLElement>("[data-ph]");
    if (!t || !pop || pop.detail === Number(t.dataset.ph)) return;
    pop.detail = Number(t.dataset.ph);
    el!.querySelector("#bd-popd")!.innerHTML = popDetail();
  };
  el.addEventListener("pointerover", showDetail);
  el.addEventListener("focusin", showDetail);
  el.addEventListener("input", (e) => {
    if (!pop || (e.target as HTMLElement).id !== "bd-popq") return;
    pop.q = (e.target as HTMLInputElement).value;
    el!.querySelector("#bd-popg")!.innerHTML = popGrid();
  });
  el.addEventListener("keydown", (e) => {
    if (e.key === "Escape") return e.stopPropagation(), closePop(true);
    const opts = [...el!.querySelectorAll<HTMLElement>("[data-ph]")];
    const at = opts.indexOf(document.activeElement as HTMLElement);
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (step && (at >= 0 || (e.key === "ArrowDown" && (e.target as HTMLElement).id === "bd-popq"))) {
      e.preventDefault();
      opts[Math.max(0, Math.min(opts.length - 1, at + step))]?.focus();
    } else if ((e.key === "Home" || e.key === "End") && at >= 0) {
      e.preventDefault();
      opts[e.key === "Home" ? 0 : opts.length - 1]?.focus();
    }
  });
  el.addEventListener("focusout", (e) => leaveCheck(e.relatedTarget as Node | null));
  document.addEventListener("pointerdown", (e) => {
    if (pop && !el!.contains(e.target as Node) && !popTrigger()?.contains(e.target as Node)) closePop();
  });
  addEventListener("scroll", () => pop && placePop(), { passive: true });
  addEventListener("resize", () => pop && placePop());
  return el;
}

const popTrigger = () => (pop ? panel?.querySelector<HTMLElement>(`[data-pop="${pop.i}"]`) ?? null : null);
const closeSoon = () => {
  clearTimeout(popTimer);
  popTimer = window.setTimeout(() => closePop(), 220);
};
/** Focus left both the socket and its popover: close it. */
function leaveCheck(to: Node | null) {
  if (!pop) return;
  if (to && (popEl().contains(to) || popTrigger()?.contains(to))) return;
  setTimeout(() => {
    const a = document.activeElement;
    if (pop && a && a !== document.body && !popEl().contains(a) && !popTrigger()?.contains(a)) closePop();
  });
}

function openPop(i: number, pinned: boolean, focus = false) {
  clearTimeout(popTimer);
  const same = pop?.i === i;
  pop = { i, pinned: pinned || (same && pop!.pinned), q: same ? pop!.q : "", detail: same ? pop!.detail : null };
  for (const t of panel?.querySelectorAll<HTMLElement>("[data-pop]") ?? []) {
    t.setAttribute("aria-expanded", String(t.dataset.pop === String(i)));
    t.classList.toggle("open", t.dataset.pop === String(i));
  }
  refreshPop();
  if (focus) popEl().querySelector<HTMLElement>("[data-ph][aria-selected=true], #bd-popq, [data-ph]")?.focus();
}

function closePop(returnFocus = false) {
  clearTimeout(popTimer);
  if (!pop) return;
  const t = popTrigger();
  pop = null;
  popEl().hidden = true;
  t?.setAttribute("aria-expanded", "false");
  t?.classList.remove("open");
  if (returnFocus) t?.focus();
}

interface PopCtx {
  sc: SubclassDef;
  group: SocketGroup;
  multi: boolean;
  sockets: number[];
  limit: number;
  chosen: Set<number>;
  opts: PlugDef[];
}

function popCtx(): PopCtx | null {
  const b = cur;
  const sc = b?.subclass ? defs!.subclasses[b.subclass] : null;
  if (!b || !sc || !pop || !sc.sockets[pop.i]) return null;
  const s = sc.sockets[pop.i];
  const multi = s.group === "aspects" || s.group === "fragments";
  const sockets = multi ? socketsOf(sc, s.group) : [pop.i];
  const limit = s.group === "fragments" ? fragmentSlots(b, defs!) : sockets.length;
  const chosen = new Set(sockets.slice(0, limit).map((j) => b.plugs[j]).filter((h) => !isEmptyPlug(defs!.plugs[h])));
  const r = cachedRatings();
  const rank = (p: PlugDef) => TIER_POINTS[(s.group === "aspects" ? aspectRating(r, p) : s.group === "fragments" ? fragmentRating(r, p) : null)?.tier ?? ""] ?? -1;
  // Best rated first; unrated keep the game's order.
  const opts = s.plugs.map((h) => defs!.plugs[h]).filter((p): p is PlugDef => !!p && !isEmptyPlug(p)).sort((x, y) => rank(y) - rank(x));
  return { sc, group: s.group, multi, sockets, limit, chosen, opts };
}

function refreshPop() {
  const pc = popCtx();
  if (!pc) return closePop();
  const el = popEl();
  const focusedHash = (document.activeElement as HTMLElement | null)?.closest?.("#bd-pop [data-ph]")?.getAttribute("data-ph");
  const hadSearch = document.activeElement?.id === "bd-popq";
  pop!.detail ??= [...pc.chosen][0] ?? pc.opts[0]?.h ?? null;
  const label = GROUP_LABEL[pc.group];
  el.setAttribute("aria-label", `Choose ${label.toLowerCase()}`);
  el.innerHTML = `<div class="bd-pop-head"><div><span class="cap">${esc(pc.multi ? `${label}s` : label)}</span>
      <b>${pc.multi ? `${pc.chosen.size} of ${pc.limit} picked` : esc(pc.sc.n)}</b></div>
      <button class="bd-x bd-pop-x" data-popclose aria-label="Close">✕</button></div>
    ${pc.opts.length > 10 ? `<input class="bd-input" id="bd-popq" type="search" placeholder="Filter ${esc(label.toLowerCase())}s" value="${esc(pop!.q)}" aria-label="Filter">` : ""}
    <div class="bd-pop-body"><div class="bd-pop-grid" id="bd-popg" role="listbox" aria-multiselectable="${pc.multi}" aria-label="${esc(label)}">${popGrid(pc)}</div>
    <div class="bd-pop-detail" id="bd-popd" aria-live="polite">${popDetail()}</div></div>
    <p class="bd-pop-hint">${pc.multi ? "Click to add or remove · arrow keys move · Esc closes" : "Click to use it · arrow keys move · Esc closes"}</p>`;
  el.hidden = false;
  placePop();
  if (focusedHash) el.querySelector<HTMLElement>(`[data-ph="${focusedHash}"]`)?.focus();
  else if (hadSearch) el.querySelector<HTMLInputElement>("#bd-popq")?.focus();
}

function popGrid(pc = popCtx()) {
  if (!pc || !pop) return "";
  const b = cur!;
  const unlocked = profile?.unlocked.get(subclassInstance(profile, b.cls, pc.sc.h)?.id ?? "")?.[pop.i];
  const r = cachedRatings();
  const q = pop.q.trim().toLowerCase();
  const list = pc.opts.filter((p) => !q || `${p.n} ${p.d}`.toLowerCase().includes(q));
  return (
    list
      .map((p) => {
        const on = pc.multi ? pc.chosen.has(p.h) : b.plugs[pop!.i] === p.h;
        const rated = pc.group === "aspects" ? aspectRating(r, p) : pc.group === "fragments" ? fragmentRating(r, p) : null;
        const lock = unlocked && !unlocked.has(p.h) ? "Not unlocked yet" : "";
        const sub = [...(p.st ?? []).map(([h, v]) => `${v > 0 ? "+" : ""}${v} ${ctx().statNames[h]}`), pc.group === "aspects" ? `${p.cap ?? 0} fragment slot${p.cap === 1 ? "" : "s"}` : ""].filter(Boolean).join(" · ");
        return `<button class="bd-popt${on ? " on" : ""}" role="option" aria-selected="${on}" data-ph="${p.h}"${lock ? ` aria-disabled="true" title="${lock}"` : ""}>
          <span class="bd-sico">${img(p.i)}${tierChip(rated?.tier)}</span><span class="bd-pmeta"><b>${esc(p.n)}</b>${sub || lock ? `<span>${esc(lock || sub)}</span>` : ""}</span>${pc.multi ? `<span class="bd-check" aria-hidden="true"></span>` : ""}</button>`;
      })
      .join("") || `<p class="small muted">Nothing matches.</p>`
  );
}

function popDetail() {
  const pc = popCtx();
  const p = pop?.detail ? defs!.plugs[pop.detail] : undefined;
  return pc && p ? plugDetail(p, pc.group, pc.sc, true) : "";
}

function placePop() {
  const t = popTrigger();
  const el = popEl();
  if (!t) return closePop();
  if (innerWidth < 640) return void ((el.style.left = ""), (el.style.top = ""));
  const r = t.getBoundingClientRect();
  const w = el.offsetWidth;
  const h = el.offsetHeight;
  let top = r.bottom + 6;
  if (top + h > innerHeight - 8) top = Math.max(8, r.top - h - 6 > 8 ? r.top - h - 6 : innerHeight - h - 8);
  el.style.left = `${Math.max(8, Math.min(r.left, innerWidth - w - 8))}px`;
  el.style.top = `${top}px`;
}

/** A plug from the popover: replaces an ability; adds or removes an aspect or fragment. */
function pickPlug(h: number) {
  const pc = popCtx();
  const b = cur;
  if (!pc || !b || !pop) return;
  const i = pop.i;
  if (!pc.multi) {
    b.plugs[i] = h;
    closePop();
    touch();
    panel?.querySelector<HTMLElement>(`[data-pop="${i}"]`)?.focus();
    return;
  }
  const open = pc.sockets.slice(0, pc.limit);
  const emptyOf = (j: number) => pc.sc.sockets[j].plugs.find((x) => isEmptyPlug(defs!.plugs[x])) ?? pc.sc.sockets[j].init;
  const at = open.find((j) => b.plugs[j] === h);
  if (at !== undefined) b.plugs[at] = emptyOf(at);
  else {
    // A free slot first; when they are all full, the slot the popover was opened from.
    const target = open.find((j) => isEmptyPlug(defs!.plugs[b.plugs[j]])) ?? (open.includes(i) ? i : open[open.length - 1]);
    if (target === undefined) return;
    b.plugs[target] = h;
  }
  if (pc.group === "aspects") trimFragments(b, defs!);
  pop.detail = h;
  touch();
}

/* ---------- One equipped item in full ---------- */

const PERK_KIND: Record<string, string> = { barrel: "Barrel", magazine: "Magazine", perk1: "Trait 1", perk2: "Trait 2", origin: "Origin trait", other: "Perk" };

function weaponRow(b: Build, c: Ctx, slot: (typeof WEAPON_SLOTS)[number]) {
  const w = weaponOf(c, b.items[slot]?.id);
  const sc = w ? c.scores.get(w.instanceId) : undefined;
  // Equipped perks in the game's column order: barrel, magazine, trait 1, trait 2, origin. Traits named, the rest icons (names on hover).
  const cols = (w?.columns ?? []).filter((k) => k.active && k.kind !== "other");
  const perk = (k: (typeof cols)[number]) => {
    const named = k.kind === "perk1" || k.kind === "perk2";
    return `<span class="bd-perk${named ? " named" : ""}" tabindex="0" data-tip="" data-tiptext="${esc(`${PERK_KIND[k.kind] ?? "Perk"}: ${k.active}${k.enhanced.includes(k.active) ? " (enhanced)" : ""}`)}">${k.icons?.[k.active] ? img(k.icons[k.active], k.active) : `<span class="ph"></span>`}${named ? `<span>${esc(k.active)}</span>` : ""}</span>`;
  };
  const facts = w ? [w.frame, w.ammo !== "Unknown" ? `${w.ammo} ammo` : "", w.masterwork ? `MW ${w.masterwork}` : "", w.crafted ? "Crafted" : "", w.adept ? "Adept" : "", w.gearTier ? `Tier ${w.gearTier}` : "", w.power ? `Power ${w.power}` : ""].filter(Boolean) : [];
  return `<div class="bd-row bd-wrow${w?.rarity === "Exotic" ? " exotic" : ""}">
    <button class="bd-rowbtn" data-act="gear" data-slot="${slot}" aria-label="${esc(`${slot}: ${w ? w.name : "empty"}. Change`)}">
      <span class="bd-iico">${w ? img(w.icon) : `<span class="bd-plus">+</span>`}${tierChip(weaponTier(w?.instanceId))}</span>
      <span class="bd-imeta"><span class="cap">${slot}</span><b>${w ? esc(w.name) : b.items[slot] ? "Missing item" : "Choose a weapon"}</b>${w ? `<span class="sm">${esc(w.type)} · <span class="el" style="color:var(--${esc(w.element)})"><i></i><span>${esc(w.element)}</span></span></span>` : ""}</span>
      ${sc !== undefined ? `<span class="bd-iscore" title="Vault score">${sc}</span>` : ""}</button>
    ${cols.length ? `<div class="bd-wperks">${cols.map(perk).join("")}</div>` : ""}
    ${w ? `<div class="bd-wfacts">${facts.map((f) => `<span>${esc(f)}</span>`).join("")}<span class="bd-links">${weaponLinks(w)}</span></div>` : ""}
  </div>`;
}

function armorRow(b: Build, c: Ctx, slot: GearSlot) {
  const a = armorOf(c, b.items[slot]?.id);
  const mods = b.mods[slot] ?? Array(MOD_SOCKETS).fill(0);
  const used = modEnergy(mods, defs!);
  const sc = a ? c.scores.get(a.instanceId) : undefined;
  const meta = a ? [a.archetype ?? "Legacy", a.gearTier ? `Tier ${a.gearTier}` : "", a.setName ?? (a.rarity === "Exotic" ? "Exotic" : ""), `${a.statTotal} total`].filter(Boolean).join(" · ") : "";
  return `<div class="bd-row bd-arow${a?.rarity === "Exotic" ? " exotic" : ""}">
    <button class="bd-rowbtn" data-act="gear" data-slot="${slot}" aria-label="${esc(`${slot}: ${a ? a.name : "empty"}. Change`)}">
      <span class="bd-iico">${a ? img(a.icon) : `<span class="bd-plus">+</span>`}${a?.gearTier ? `<span class="tier tU">T${a.gearTier}</span>` : ""}</span>
      <span class="bd-imeta"><span class="cap">${slot}${sc !== undefined ? ` · <span class="bd-ascore" title="Vault score">${sc}</span>` : ""}</span><b>${a ? esc(a.name) : b.items[slot] ? "Missing item" : `Choose ${slot === "Arms" ? "arms" : slot.toLowerCase()}`}</b>${a ? `<span class="sm">${esc(meta)}</span>` : ""}</span></button>
    <span class="bd-astats">${a ? STAT_HASHES.map((h) => {
      const v = a.stats[c.statNames[h]] ?? 0;
      return `<span class="${v >= 25 ? "hi" : v <= 0 ? "lo" : ""}" title="${esc(c.statNames[h])}"><i>${esc((c.statNames[h] ?? "").slice(0, 3))}</i>${v}</span>`;
    }).join("") : ""}</span>
    ${mods
      .map((h, k) => {
        const p = h ? defs!.plugs[h] : undefined;
        const kind = k === 0 ? "General" : slot;
        return p
          ? `<button class="bd-amod" data-act="gear" data-gt="mods" data-slot="${slot}" data-tip="" data-tipplug="${p.h}" aria-label="${esc(`${kind} mod: ${p.n}, ${p.cost ?? 0} energy. Change`)}">${img(p.i)}<span><b>${esc(p.n)}</b><i>${esc(kind)} · ${p.cost ?? 0}</i></span></button>`
          : `<button class="bd-amod is-none" data-act="gear" data-gt="mods" data-slot="${slot}" aria-label="${esc(`Add a ${kind.toLowerCase()} mod`)}"><span class="bd-plus">+</span><span><b>Add mod</b><i>${esc(kind)}</i></span></button>`;
      })
      .join("")}
    <span class="bd-aenergy${used > ARMOR_ENERGY ? " over" : ""}" title="Mod energy used"><b class="num">${used}/${ARMOR_ENERGY}</b><span><i style="width:${Math.min(100, (used / ARMOR_ENERGY) * 100)}%"></i></span></span>
  </div>`;
}

/* ---------- Drawer (equip plan, export, import) ---------- */

function drawer(): { el: HTMLElement; scrim: HTMLElement } {
  let el = document.getElementById("bd-drawer");
  let scrim = document.getElementById("bd-scrim");
  if (!el) {
    document.body.insertAdjacentHTML("beforeend", `<div class="scrim" id="bd-scrim"></div><aside class="drawer bd-drawer" id="bd-drawer" role="dialog" aria-modal="true" aria-label="Builds"></aside>`);
    el = document.getElementById("bd-drawer")!;
    scrim = document.getElementById("bd-scrim")!;
    scrim.onclick = closeDrawer;
    el.addEventListener("click", onDrawerClick);
    el.addEventListener("change", (e) => onDrawerChange(e));
    window.addEventListener("keydown", (e: KeyboardEvent) => e.key === "Escape" && el!.classList.contains("open") && closeDrawer());
  }
  return { el, scrim: scrim! };
}
function openDrawer(html: string) {
  const d = drawer();
  d.el.innerHTML = `<button class="d-close" aria-label="Close" data-dact="close">✕</button>${html}`;
  d.el.scrollTop = 0;
  d.el.classList.add("open");
  d.scrim.classList.add("open");
  d.el.querySelector<HTMLElement>("input, .d-close")?.focus();
}
function closeDrawer() {
  const d = drawer();
  d.el.classList.remove("open");
  d.scrim.classList.remove("open");
}

function onDrawerClick(e: Event) {
  const t = (e.target as HTMLElement).closest<HTMLElement>("[data-dact]");
  if (!t) return;
  const a = t.dataset.dact;
  if (a === "close") return closeDrawer();
  DRAWER_ACTIONS[a!]?.(t);
}
const DRAWER_ACTIONS: Record<string, (t: HTMLElement) => void> = { addplug: addPlugToCur };
let onDrawerChange: (e: Event) => void = () => {};

/* ---------- Details ---------- */

function plugDetail(p: PlugDef, group: SocketGroup, sc: SubclassDef | null, compact = false) {
  const r = ctx().ratings;
  const rated = group === "aspects" ? aspectRating(r, p) : group === "fragments" ? fragmentRating(r, p) : null;
  const info = infoFor(r, p.n);
  const notes = clarity[p.h] ?? [];
  const stats = (p.st ?? []).map(([h, v]) => statChip(h, v)).join("");
  const sub = sc && group === "super" ? subclassRating(r, sc) : null;
  return `<div class="bd-dhead">${img(p.i)}<div><b>${esc(p.n)}</b><span>${esc(p.t ?? GROUP_LABEL[group])}${p.cap ? ` · ${p.cap} fragment slots` : ""}${p.cost && group !== "fragments" ? ` · ${p.cost} energy` : ""}</span></div>
      ${rated ? `<span class="bd-dtier">${tierChip(rated.tier)}<span>${rated.rank ? `#${rated.rank}` : ""}</span></span>` : ""}</div>
    ${stats ? `<div class="bd-dstats">${stats}</div>` : ""}
    ${p.d ? `<p class="bd-desc">${esc(p.d)}</p>` : ""}
    ${notes.length ? `<div class="bd-clarity"><div class="cap">Clarity · community tested</div>${notes.map((t) => `<p>${esc(t)}</p>`).join("")}</div>` : ""}
    ${rated ? `<div class="bd-aegis"><div class="cap">Aegis · ${esc(rated.tier)} tier${rated.subclass ? ` · ${esc(rated.subclass)}` : ""}</div>
      ${!compact && rated.trigger ? `<div><span>Trigger</span><p>${esc(rated.trigger)}</p></div>` : ""}${rated.effect && !(compact && notes.length) ? `<div><span>Effect</span><p>${esc(rated.effect)}</p></div>` : ""}${rated.usage ? `<div><span>Why</span><p>${esc(rated.usage)}</p></div>` : ""}</div>` : ""}
    ${sub ? `<div class="bd-aegis"><div class="cap">Aegis · super ${sub.scores.super ?? "—"}/10 for ${esc(sub.element)} ${esc(sub.cls)}</div><p>${esc(sub.supers)}</p></div>` : ""}
    ${info && !(compact && (notes.length || rated)) ? `<details class="bd-info"${rated || notes.length ? "" : " open"}><summary class="cap">Data Compendium</summary><p>${esc(info)}</p></details>` : ""}`;
}

/* ---------- Actions ---------- */

function wire(el: HTMLElement) {
  el.dataset.wired = "1";
  el.addEventListener("click", (e) => {
    hideTip();
    const p = (e.target as HTMLElement).closest<HTMLElement>("[data-pop]");
    if (p) {
      const i = Number(p.dataset.pop);
      // A second click on a pinned popover's socket closes it; a click (or tap) otherwise pins it open.
      if (pop?.i === i && pop.pinned) return closePop();
      return openPop(i, true, (e as MouseEvent).detail === 0);
    }
    const t = (e.target as HTMLElement).closest<HTMLElement>("[data-act]");
    if (t && !(t as HTMLButtonElement).disabled) ACTIONS[t.dataset.act!]?.(t);
  });
  // Subclass buttons: a hover card with what the subclass is (mouse and keyboard focus).
  el.addEventListener("pointerover", (e) => {
    const t = (e.target as HTMLElement).closest<HTMLElement>("[data-tip]");
    if (t && e.pointerType === "mouse") showTip(t);
  });
  el.addEventListener("pointerout", (e) => {
    const t = (e.target as HTMLElement).closest<HTMLElement>("[data-tip]");
    if (t && !t.contains(e.relatedTarget as Node | null)) hideTip();
  });
  el.addEventListener("focusin", (e) => {
    const t = (e.target as HTMLElement).closest<HTMLElement>("[data-tip]");
    if (t?.matches(":focus-visible")) showTip(t);
  });
  el.addEventListener("focusout", (e) => (e.target as HTMLElement).closest("[data-tip]") && hideTip());
  // Hover opens a socket's popover (mouse only; touch taps go through click).
  el.addEventListener("pointerover", (e) => {
    const p = (e.target as HTMLElement).closest<HTMLElement>("[data-pop]");
    if (!p || e.pointerType !== "mouse" || pop?.pinned) return;
    clearTimeout(popTimer);
    if (pop?.i === Number(p.dataset.pop)) return;
    if (popMode !== "hover") return;
    popTimer = window.setTimeout(() => openPop(Number(p.dataset.pop), false), pop ? HOVER_SWITCH_MS : HOVER_OPEN_MS);
  });
  el.addEventListener("pointerout", (e) => {
    const p = (e.target as HTMLElement).closest<HTMLElement>("[data-pop]");
    if (!p || e.pointerType !== "mouse" || pop?.pinned) return;
    const to = e.relatedTarget as Node | null;
    if (to && (p.contains(to) || document.getElementById("bd-pop")?.contains(to))) return;
    if (pop) closeSoon();
    else clearTimeout(popTimer);
  });
  // Keyboard focus shows the popover; arrow down moves into it.
  el.addEventListener("focusin", (e) => {
    const p = (e.target as HTMLElement).closest<HTMLElement>("[data-pop]");
    if (p && popMode === "hover" && p.matches(":focus-visible") && pop?.i !== Number(p.dataset.pop)) openPop(Number(p.dataset.pop), false);
  });
  el.addEventListener("focusout", (e) => {
    if ((e.target as HTMLElement).closest("[data-pop]")) leaveCheck(e.relatedTarget as Node | null);
  });
  el.addEventListener("keydown", (e) => {
    const p = (e.target as HTMLElement).closest<HTMLElement>("[data-pop]");
    if (p && e.key === "ArrowDown") return e.preventDefault(), openPop(Number(p.dataset.pop), true, true);
    if (p && e.key === "Escape" && pop) return closePop();
    if (e.key === "Escape" && !p && (dock || switcher)) return ACTIONS[dock ? "dockclose" : "switcher"](e.target as HTMLElement);
    const t = e.target as HTMLInputElement;
    if (t.id === "bd-tag" && e.key === "Enter" && cur && t.value.trim()) {
      cur.tags = [...new Set([...cur.tags, t.value.trim()])];
      touch();
      panel?.querySelector<HTMLInputElement>("#bd-tag")?.focus();
    }
  });
  el.addEventListener("input", (e) => {
    const t = e.target as HTMLInputElement;
    if (t.classList.contains("bd-aim")) {
      t.classList.toggle("set", Number(t.value) > 0);
      const v = t.closest(".bd-sline")?.querySelector(".bd-aimv");
      if (v) v.textContent = Number(t.value) > 0 ? `/ ${t.value}` : "";
      return;
    }
    if (t.id === "bd-q") {
      listQuery = t.value;
      const c = ctx();
      for (const row of panel!.querySelectorAll<HTMLElement>(".bd-brow")) {
        const b = builds.find((x) => x.id === row.dataset.id);
        row.hidden = !!b && !!listQuery && !listText(b, c).includes(listQuery.toLowerCase());
      }
    } else if (t.id === "bd-pq") {
      pick.q = t.value;
      pick.shown = LIST_PAGE;
      redrawRows();
    } else if (cur && t.id === "bd-name") {
      cur.name = t.value || "Untitled build";
      touch(false);
    } else if (cur && t.id === "bd-notes") (cur.notes = t.value), touch(false);
  });
  // Pointing at a mod in the picker shows what it does.
  el.addEventListener("pointerover", (e) => {
    const t = (e.target as HTMLElement).closest<HTMLElement>("[data-act=gmod]");
    const d = t && el.querySelector("#bd-gdetail");
    const p = t && defs!.plugs[Number(t.dataset.h)];
    if (p && d) d.innerHTML = plugDetail(p, "other", null, true);
  });
  // A click anywhere else closes the loadout layout's build list and the small menus.
  document.addEventListener("pointerdown", (e) => {
    const t = e.target as HTMLElement;
    for (const m of el.querySelectorAll<HTMLDetailsElement>("details.bd-menu[open]")) if (!m.contains(t)) m.open = false;
    if (switcher && !t.closest?.(".bd-switch") && !t.closest?.("dialog, .drawer, .scrim")) {
      switcher = false;
      el.querySelector(".bd-switchpop")?.remove();
      el.querySelector(".bd-switchbtn")?.setAttribute("aria-expanded", "false");
    }
  });
  el.addEventListener("change", (e) => {
    const t = e.target as HTMLInputElement;
    if (t.id === "bd-psort") return (pick.sort = t.value), redrawRows();
    if (cur && t.dataset.target) {
      const v = Math.max(0, Math.min(STAT_MAX, Math.round(Number(t.value) || 0)));
      if (v) cur.targets[Number(t.dataset.target)] = v;
      else delete cur.targets[Number(t.dataset.target)];
      touch();
    }
  });
}

const ACTIONS: Record<string, (t: HTMLElement) => void> = {
  retry: () => {
    loadError = "";
    log.length = 0;
    if (panel) panel.innerHTML = loadingCard();
    loading = afterPaint().then(load);
  },
  popmode: (t) => {
    popMode = t.dataset.m === "click" ? "click" : "hover";
    try {
      localStorage.setItem("vr-bd-popmode", popMode);
    } catch {}
    closePop();
    draw();
  },
  save: () => saveCur(),
  revert: () => revertCur(),
  loadlist: () => openLoadoutList(),
  new: (t) => guard(() => {
    const cls = t.dataset.cls ? Number(t.dataset.cls) : (listCls ?? classChoices()[0] ?? 0);
    askName(`Name your new ${CLASS_NAME(cls)} build`, `${CLASS_NAME(cls)} build ${builds.filter((b) => b.cls === cls).length + 1}`, (name) => createBuild(cls, name));
  }),
  open: (t) => {
    if (t.dataset.id === cur?.id) {
      if (switcher) ACTIONS.switcher(t);
      return;
    }
    guard(() => {
      closePop();
      const b = builds.find((x) => x.id === t.dataset.id);
      if (b) cur = structuredClone(b);
      switcher = false;
      resetPick();
      draw();
    });
  },
  loadgame: (t) => {
    const l = gameLoadouts(listCls!, ctx()).find((x) => x.i === Number(t.dataset.i));
    if (!l) return;
    guard(() => {
      closePop();
      // Matching EVR build: open that one; otherwise a new, unsaved draft ("Save" in the title card keeps it).
      cur = structuredClone(l.match ?? l.b);
      switcher = false;
      draw();
    });
  },
  savegame: (t) => {
    const l = gameLoadouts(listCls!, ctx()).find((x) => x.i === Number(t.dataset.i));
    if (!l) return;
    guard(() =>
      askName("Name this EVR build", l.name, (name) => {
        builds = commitBuild(builds, { ...l.b, name });
        saveBuilds(builds);
        cur = structuredClone(builds.find((x) => x.id === l.b.id)!);
        draw();
      }),
    );
  },
  untag: (t) => {
    if (!cur) return;
    cur.tags.splice(Number(t.dataset.i), 1);
    touch();
  },
  // A copy of what's on screen, as a new unsaved draft.
  dup: () =>
    guard(() => {
      if (!cur) return;
      cur = { ...structuredClone(cur), id: newId(), name: cur.name + " (copy)", dimId: undefined, created: new Date().toISOString() };
      touch();
    }),
  // Delete asks first, and removes the build from this app only: DIM and the game are untouched.
  del: () => cur && askDelete(cur.id),
  askdel: (t) => askDelete(t.dataset.id!),
  lcls: (t) => {
    const k = Number(t.dataset.cls);
    if (k === listCls) return;
    guard(() => {
      closePop();
      listCls = k;
      listQuery = "";
      elFilter = tagFilter = null;
      resetPick();
      const b = builds.find((x) => x.cls === k);
      cur = b ? structuredClone(b) : null;
      draw();
    });
  },
  subclass: (t) => {
    hideTip();
    const sc = defs!.subclasses[Number(t.dataset.h)];
    if (!cur || !sc || sc.h === cur.subclass) return;
    closePop();
    setSubclass(sc);
    touch();
  },
  layout: (t) => {
    const l: Layout = t.dataset.l === "loadout" ? "loadout" : "library";
    if (l === layout) return;
    layout = l;
    try {
      localStorage.setItem(LAYOUT_KEY, l);
    } catch {}
    dock = null;
    switcher = false;
    closePop();
    hideTip();
    draw();
  },
  tab: (t) => {
    tab = t.dataset.tab as Tab;
    resetPick();
    closePop();
    draw();
  },
  switcher: () => {
    switcher = !switcher;
    closePop();
    draw();
    panel?.querySelector<HTMLElement>(switcher ? "#bd-q" : ".bd-switchbtn")?.focus();
  },
  elfilter: (t) => {
    elFilter = elFilter === t.dataset.el ? null : t.dataset.el!;
    draw();
  },
  tagfilter: (t) => {
    tagFilter = tagFilter === t.dataset.tag ? null : t.dataset.tag!;
    draw();
  },
  gear: (t) => {
    hideTip();
    openSlot(t.dataset.slot as BuildSlot | undefined, t.dataset.gt as GearTab | "notes" | undefined);
  },
  dockclose: () => {
    const back = dock === "weapons" ? pick.weapon : dock === "notes" ? null : pick.armor;
    dock = null;
    draw();
    panel?.querySelector<HTMLElement>(back ? `[data-fk="card-${back}"]` : `[data-fk="notes"]`)?.focus();
  },
  slot: (t) => {
    const s = t.dataset.slot!;
    if (isWeaponSlot(s)) pick.weapon = s as (typeof WEAPON_SLOTS)[number];
    else if (isArmorSlot(s)) pick.armor = s;
    resetPick();
    draw();
  },
  gpick: (t) => pickItem(t.dataset.id!),
  gmod: (t) => pickMod(Number(t.dataset.h)),
  gunmod: (t) => {
    const mods = cur?.mods[t.dataset.slot as GearSlot];
    if (!mods) return;
    mods[Number(t.dataset.k)] = 0;
    pick.note = "";
    touch();
  },
  gclear: (t) => {
    if (!cur) return;
    delete cur.items[t.dataset.slot as BuildSlot];
    pick.note = "";
    touch();
  },
  gfilter: (t) => {
    pick.filter = t.dataset.f!;
    pick.shown = LIST_PAGE;
    draw();
  },
  gmore: () => {
    pick.shown = Infinity;
    redrawRows();
  },
  equip: () => void equipFlow(),
  dim: () => dimFlow(),
  import: () => importFlow(),
  importall: (t) => void importAllDim(t as HTMLButtonElement),
};

let importMsg = "";

/** Adds every DIM loadout not already in the list (matched by its DIM id) as a saved build. */
async function importAllDim(btn: HTMLButtonElement) {
  const say = (s: string) => {
    importMsg = s;
    const el = document.getElementById("bd-impall");
    if (el) el.textContent = s;
  };
  btn.disabled = true;
  say("Reading DIM…");
  try {
    const have = new Set(builds.map((b) => b.dimId).filter(Boolean));
    const fresh = (await dimLoadouts()).filter((l) => !have.has(l.id));
    for (const l of fresh) builds = commitBuild(builds, fromDimLoadout(l, ctx()));
    if (fresh.length) saveBuilds(builds);
    importMsg = fresh.length ? `Imported ${fresh.length} DIM loadout${fresh.length === 1 ? "" : "s"}.` : "Nothing new: every DIM loadout is already imported.";
    draw();
  } catch (e) {
    btn.disabled = false;
    say(`Couldn't read DIM: ${(e as Error).message}`);
  }
}

function createBuild(cls: number, name: string) {
  cur = newBuild(cls, name);
  listCls = cls;
  switcher = false;
  dock = null;
  tab = "subclass";
  resetPick();
  const sc = Object.values(defs!.subclasses).find((s) => s.cls === cls && s.el === "Prismatic");
  if (sc && (!charFor(profile, cls) || subclassInstance(profile, cls, sc.h))) setSubclass(sc);
  touch();
}

function askDelete(id: string) {
  const b = builds.find((x) => x.id === id);
  if (!b) return;
  document.getElementById("bd-del-dlg")?.remove();
  document.body.insertAdjacentHTML("beforeend", `<dialog class="bd-dialog" id="bd-del-dlg" aria-labelledby="bd-del-h"><form method="dialog">
    <h3 id="bd-del-h">Delete “${esc(b.name)}”?</h3>
    <p>It is removed from Vault Rater. ${b.dimId ? "Its DIM loadout stays in DIM. " : ""}Nothing changes in DIM or the game. This can't be undone.</p>
    <div class="bd-dialog-btns"><button class="btn bd-danger" value="yes">Delete</button><button class="btn ghost" value="no" autofocus>Cancel</button></div></form></dialog>`);
  const dlg = document.getElementById("bd-del-dlg") as HTMLDialogElement;
  dlg.addEventListener("close", () => {
    const yes = dlg.returnValue === "yes";
    dlg.remove();
    if (!yes) return;
    builds = builds.filter((x) => x.id !== b.id);
    saveBuilds(builds);
    if (cur?.id === b.id) {
      const next = builds.find((x) => x.cls === listCls);
      cur = next ? structuredClone(next) : null;
    }
    draw();
  });
  dlg.showModal();
}

function setSubclass(sc: SubclassDef) {
  if (!cur) return;
  // Keep the aspects and fragments that the new subclass also takes (Prismatic shares many).
  const old = cur.subclass ? defs!.subclasses[cur.subclass] : null;
  const keep = new Map<SocketGroup, number[]>();
  if (old) for (const g of ["aspects", "fragments"] as SocketGroup[]) keep.set(g, socketsOf(old, g).map((i) => cur!.plugs[i]).filter((h) => h && !isEmptyPlug(defs!.plugs[h])));
  cur.subclass = sc.h;
  cur.plugs = defaultPlugs(sc);
  for (const [g, hs] of keep) {
    const free = socketsOf(sc, g);
    for (const h of hs) if (sc.sockets[free[0]]?.plugs.includes(h)) cur.plugs[free.shift()!] = h;
  }
  trimFragments(cur, defs!);
}

/* ---------- Equip ---------- */

let lastPlan: Plan | null = null;

async function equipFlow(target: Build | null = cur, undoing = false) {
  if (!target) return;
  openDrawer(`<div class="bd-pick"><div><div class="eyebrow">Dry run</div><h2>Checking your ${esc(CLASS_NAME(target.cls))}…</h2></div><p class="small muted">Reading your characters from Bungie. Nothing changes yet.</p></div>`);
  try {
    profile = await fetchBuildProfile();
  } catch (e) {
    return openDrawer(`<div class="bd-pick"><h2>Couldn't read your characters</h2><p class="vr-err">${esc((e as Error).message)}</p></div>`);
  }
  const slotSel = (charFor(profile, target.cls)?.loadouts ?? []).map((l, i) => `<option value="${i}">Loadout ${i + 1}${l.empty ? " (empty)" : ""}</option>`).join("");
  const drawPlan = (slot = -1) => {
    lastPlan = planEquip(target, ctx(), profile!, { loadoutSlot: slot });
    const steps = lastPlan.steps;
    const changes = steps.filter((s) => s.kind !== "note" && !(s.kind === "move" && !s.run));
    openDrawer(`<div class="bd-pick bd-plan">
      <div><div class="eyebrow">${undoing ? "Undo · dry run" : "Dry run"} · nothing has changed yet</div><h2>${esc(target.name)} → ${esc(CLASS_NAME(target.cls))}</h2></div>
      ${lastPlan.noop && slot < 0 ? `<p class="bd-ok">Your ${esc(CLASS_NAME(target.cls))} already matches this build.</p>` : `<p class="small muted">${changes.length} change${changes.length === 1 ? "" : "s"}. Bungie needs you in orbit, the Tower or a social space for subclass and mod changes.</p>`}
      <ol class="bd-steps">${steps.map((s, i) => `<li class="k-${s.kind}${s.warn ? " warn" : ""}" data-step="${i}"><span class="bd-dot"></span><span>${esc(s.text)}</span><em></em></li>`).join("")}</ol>
      ${slotSel ? `<label class="small bd-slot">Also save it to an in-game loadout <select id="bd-lslot"><option value="-1">No</option>${slotSel}</select></label>` : ""}
      <div class="bd-pfoot"><button class="btn primary" data-dact="apply" ${lastPlan.noop && slot < 0 ? "disabled" : ""}>${undoing ? "Put it back" : "Equip now"}</button><button class="btn ghost" data-dact="close">Cancel</button></div>
      <p class="small muted" id="bd-eqmsg" aria-live="polite"></p></div>`);
    const sel = document.getElementById("bd-lslot") as HTMLSelectElement | null;
    if (sel) sel.value = String(slot);
  };
  onDrawerChange = (e) => {
    if ((e.target as HTMLElement).id === "bd-lslot") drawPlan(Number((e.target as HTMLSelectElement).value));
  };
  DRAWER_ACTIONS.apply = async (btn) => {
    if (!lastPlan?.charId) return;
    (btn as HTMLButtonElement).disabled = true;
    const before = undoing ? null : { build: captureCharacter(lastPlan.charId, profile!, ctx(), `Before ${target.name}`), charId: lastPlan.charId };
    const msg = document.getElementById("bd-eqmsg")!;
    msg.textContent = "Working…";
    const r = await applyPlan(lastPlan, (i, st, m) => {
      const li = document.querySelector<HTMLElement>(`#bd-drawer [data-step="${i}"]`);
      if (!li) return;
      li.dataset.st = st;
      li.querySelector("em")!.textContent = st === "ok" ? "✓" : st === "fail" ? `✕ ${m ?? ""}` : "…";
    });
    if (before) undo = before;
    const saved = !undoing && builds.find((x) => x.id === target.id);
    if (saved) {
      saved.applied = new Date().toISOString();
      saveBuilds(builds);
      if (cur?.id === saved.id) cur.applied = saved.applied;
    }
    msg.innerHTML = r.ok
      ? `Done. ${undo && !undoing ? `<button class="linkbtn" data-dact="undo">Undo: put the previous gear back</button>` : ""}`
      : `Not everything worked: ${esc(r.error)} ${undo && !undoing ? `<button class="linkbtn" data-dact="undo">Put the previous gear back</button>` : ""}`;
    profile = await fetchBuildProfile().catch(() => profile);
    draw();
  };
  DRAWER_ACTIONS.undo = () => undo && void equipFlow(undo.build, true);
  drawPlan();
}

/* ---------- DIM ---------- */

function dimFlow() {
  const b = cur!;
  const inst = subclassInstance(profile, b.cls, b.subclass)?.id;
  const json = toDimLoadout(b, ctx(), inst);
  openDrawer(`<div class="bd-pick">
    <div><div class="eyebrow">Export</div><h2>${esc(b.name)} → DIM</h2></div>
    <p class="small muted">DIM gets the weapons, armor, subclass setup, mods and stat targets. Save it to your DIM loadouts, or share a link anyone can open.</p>
    <div class="bd-dimbtns">
      <button class="btn primary" data-dact="dimsave">Save to my DIM loadouts</button>
      <button class="btn" data-dact="dimshare">Copy dim.gg share link</button>
      <a class="btn" href="${esc(dimImportUrl(json))}" target="_blank" rel="noopener">Open in DIM</a>
      <button class="btn ghost" data-dact="dimjson">Copy JSON</button>
    </div>
    <p class="small" id="bd-dimmsg" aria-live="polite"></p>
    <details class="bd-info"><summary class="cap">Loadout JSON</summary><textarea class="bd-json" readonly rows="10">${esc(JSON.stringify(json, null, 2))}</textarea></details></div>`);
  const msg = (s: string) => (document.getElementById("bd-dimmsg")!.innerHTML = s);
  const copy = async (text: string, done: string) => {
    try {
      await navigator.clipboard.writeText(text);
      msg(done);
    } catch {
      msg(`Copy this: <input class="bd-input" readonly value="${esc(text)}" onfocus="this.select()">`);
    }
  };
  DRAWER_ACTIONS.dimsave = async (t) => {
    (t as HTMLButtonElement).disabled = true;
    msg("Saving to DIM…");
    try {
      await saveToDim(json);
      b.dimId = json.id;
      touch(false);
      msg("Saved. It shows in DIM's Loadouts after DIM syncs (reload DIM if it's open).");
    } catch (e) {
      msg(`Couldn't save to DIM: ${esc((e as Error).message)}`);
    }
    (t as HTMLButtonElement).disabled = false;
  };
  DRAWER_ACTIONS.dimshare = async (t) => {
    (t as HTMLButtonElement).disabled = true;
    msg("Asking DIM for a link…");
    try {
      const link = await shareDimLoadout(json);
      await copy(link, `Copied <a href="${esc(link)}" target="_blank" rel="noopener">${esc(link)}</a>`);
    } catch (e) {
      msg(`Couldn't make a share link: ${esc((e as Error).message)}`);
    }
    (t as HTMLButtonElement).disabled = false;
  };
  DRAWER_ACTIONS.dimjson = () => void copy(JSON.stringify(json), "Copied the loadout JSON.");
}

/* ---------- Import ---------- */

function importFlow() {
  const chars = profile?.chars ?? [];
  openDrawer(`<div class="bd-pick">
    <div><div class="eyebrow">Import</div><h2>Start from something you have</h2></div>
    <div class="cap">What a character is wearing</div>
    <div class="bd-dimbtns">${chars.length ? chars.map((c) => `<button class="btn" data-dact="fromchar" data-id="${c.id}">${esc(CLASS_NAME(c.cls))} · ${c.light}</button>`).join("") : `<span class="small muted">${profile ? "No characters found." : "Still reading your characters… try again in a moment."}</span>`}</div>
    <div class="cap">DIM loadouts</div>
    <div id="bd-dimlist"><button class="btn" data-dact="dimlist">Load my DIM loadouts</button></div></div>`);
  DRAWER_ACTIONS.fromchar = (t) => {
    const c = chars.find((x) => x.id === t.dataset.id)!;
    previewImport(captureCharacter(c.id, profile!, ctx(), `${CLASS_NAME(c.cls)} current gear`), `What your ${CLASS_NAME(c.cls)} is wearing now`);
  };
  let list: Awaited<ReturnType<typeof dimLoadouts>> = [];
  DRAWER_ACTIONS.dimlist = async (t) => {
    (t as HTMLButtonElement).disabled = true;
    const box = document.getElementById("bd-dimlist")!;
    box.innerHTML = `<p class="small muted">Reading DIM…</p>`;
    try {
      list = (await dimLoadouts()).filter((l) => l.classType <= 2 || l.classType === 3);
      box.innerHTML = list.length
        ? `<div class="bd-pgrid">${list
            .map((l, i) => {
              const sc = l.equipped?.map((e) => defs!.subclasses[e.hash]).find(Boolean);
              return `<button class="bd-opt" data-dact="fromdim" data-i="${i}"><span class="bd-oico">${img(sc?.i)}</span><span class="bd-ometa"><b>${esc(l.name)}</b><span>${esc(l.classType <= 2 ? CLASS_NAME(l.classType) : "Any class")} · ${(l.equipped?.length ?? 0) + (l.unequipped?.length ?? 0)} items</span></span></button>`;
            })
            .join("")}</div>`
        : `<p class="small muted">You have no DIM loadouts.</p>`;
    } catch (e) {
      box.innerHTML = `<p class="vr-err">Couldn't read DIM: ${esc((e as Error).message)}</p>`;
    }
  };
  DRAWER_ACTIONS.fromdim = (t) => {
    const l = list[Number(t.dataset.i)];
    if (!l) return;
    previewImport(fromDimLoadout(l, ctx()), `DIM loadout “${l.name}”`);
  };
}

/** Shows what an import would add, and adds it (saved) only when confirmed. */
function previewImport(b: Build, from: string) {
  const c = ctx();
  const sc = b.subclass ? defs!.subclasses[b.subclass] : null;
  const plugNames = (g: SocketGroup) => (sc ? socketsOf(sc, g).map((i) => defs!.plugs[b.plugs[i]]).filter((p): p is PlugDef => !isEmptyPlug(p)).map((p) => p.n) : []);
  const row = (label: string, value: string) => `<div class="bd-pvrow"><span class="cap">${esc(label)}</span><span>${value || '<span class="muted">None</span>'}</span></div>`;
  const item = (slot: BuildSlot) => {
    const x = itemOf(c, b.items[slot]?.id);
    return `<div class="bd-pvitem${x?.rarity === "Exotic" ? " exotic" : ""}">${x ? img(x.icon) : `<span class="ph"></span>`}<span><span class="cap">${slot}</span><b>${x ? esc(x.name) : "Not set"}</b></span></div>`;
  };
  const mods = ARMOR_SLOTS.reduce((n, s) => n + (b.mods[s] ?? []).filter(Boolean).length, 0);
  const stats = statLines(b, c);
  const score = buildScore(b, c).total;
  openDrawer(`<div class="bd-pick bd-preview">
    <div><div class="eyebrow">Import preview · ${esc(from)}</div><h2>${esc(b.name)}</h2>
      <p class="small muted">${esc(CLASS_NAME(b.cls))}${sc ? ` · ${esc(sc.n)}` : ""}${score !== null ? ` · rated ${score}` : ""}. Nothing is added until you confirm.</p></div>
    <div class="bd-pvsec">
      ${row("Super", plugNames("super").map(esc).join(""))}
      ${row("Abilities", [...plugNames("grenade"), ...plugNames("melee"), ...plugNames("class"), ...plugNames("movement")].map(esc).join(" · "))}
      ${row("Aspects", plugNames("aspects").map(esc).join(" · "))}
      ${row("Fragments", plugNames("fragments").map(esc).join(" · "))}
    </div>
    <div class="cap">Gear</div>
    <div class="bd-pvgear">${[...WEAPON_SLOTS, ...ARMOR_SLOTS].map(item).join("")}</div>
    <p class="small muted">${mods} armor mod${mods === 1 ? "" : "s"}</p>
    <div class="cap">Stats</div>
    <div class="bd-pvstats">${stats.map((l) => `<span><i>${esc(l.name)}</i><b class="num">${l.total}</b></span>`).join("")}</div>
    <div class="bd-pfoot"><button class="btn primary" data-dact="importyes">Import this build</button><button class="btn ghost" data-dact="importback">Back</button></div>
  </div>`);
  DRAWER_ACTIONS.importback = () => importFlow();
  DRAWER_ACTIONS.importyes = () => {
    closeDrawer();
    guard(() => {
      builds = commitBuild(builds, b);
      saveBuilds(builds);
      cur = structuredClone(builds.find((x) => x.id === b.id)!);
      listCls = cur.cls;
      draw();
    });
  };
}

declare global {
  interface Window {
    VR_BUILDS?: {
      render: (el: HTMLElement) => void; count: () => number | null; leave?: (next: () => void) => boolean;
      search?: (q: string) => Promise<{ title: string; hits: PlugHit[] }[]>; focus?: (h: number) => void;
    };
  }
}
