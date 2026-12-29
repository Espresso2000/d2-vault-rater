# Data files and browser storage

## On disk (local app and MCP server)

Everything lives in one folder, `~/.d2-vault-rater` unless `VAULT_RATER_HOME` says otherwise ([src/config.ts:6](../../src/config.ts#L6)). The CLI and MCP server create its subfolders on start ([src/config.ts:19-23](../../src/config.ts#L19-L23)).

| Path | Contents | Written by |
| --- | --- | --- |
| `tokens.json` | Bungie access and refresh tokens with expiry times | [src/bungie/client.ts:21-38](../../src/bungie/client.ts#L21-L38) |
| `oauth-state.json` | The state value of a login in progress | [src/bungie/oauth.ts:6](../../src/bungie/oauth.ts#L6) |
| `settings.json` | [Settings](settings.md) | [src/rating/settings.ts:125-129](../../src/rating/settings.ts#L125-L129) |
| `dim-app.json` | The DIM API key registered for the rater | [src/dim/sync.ts:14](../../src/dim/sync.ts#L14) |
| `dim-token.json` | DIM Sync access token and expiry | [src/dim/sync.ts:15](../../src/dim/sync.ts#L15) |
| `manifest/<version>/<table>.lite.json` | Manifest tables cut down to the fields the rater reads, one folder per game version. The item table is `.lite.v2.json`, named for its strip format, so an older cache without perk icons is rebuilt (a full `<table>.json` from older versions is stripped once and can be deleted). `DestinyRecordDefinition.lite.json` keeps only the exotic catalyst records (name, icon, unlock text, source) | [src/bungie/tables.ts:11-25](../../src/bungie/tables.ts#L11-L25), [src/bungie/manifest.ts:29-33](../../src/bungie/manifest.ts#L29-L33), [src/sources/activities.ts:87-93](../../src/sources/activities.ts#L87-L93) |
| `sources/<source>.json` | Each weapon rating source's last import (`aegis`, `space-monkey`), with matched item hashes | [src/sources/ratings.ts:66](../../src/sources/ratings.ts#L66) |
| `sources/aliases.json` | Your own `{"Name in the source": "Manifest name"}` fixes, read on import | [src/sources/ratings.ts:93](../../src/sources/ratings.ts#L93) |
| `sources/wishlists.json` | Parsed wishlist rolls, without notes | [src/sources/wishlist.ts:21](../../src/sources/wishlist.ts#L21) |
| `sources/armor-sets.json` | Armor set bonuses with Aegis's tiers | [src/sources/armorSets.ts:41](../../src/sources/armorSets.ts#L41) |
| `sources/activities.json` | Raid and dungeon loot | [src/sources/activities.ts:79](../../src/sources/activities.ts#L79) |
| `plans/<id>.json` | A dry-run lock plan | [src/dim/actions.ts:39](../../src/dim/actions.ts#L39) |
| `plans/<id>-dim-tags.csv` | DIM tags CSV for that plan | [src/dim/actions.ts:117](../../src/dim/actions.ts#L117) |
| `snapshots/<id>.json` | Lock states before a plan was applied, for undo | [src/dim/actions.ts:40](../../src/dim/actions.ts#L40) |
| `reports/vault-report-<date>.html` | The interactive report | [src/report/site.ts:72](../../src/report/site.ts#L72) |
| `images/` | Downloaded icons and screenshots, reused by later reports | [src/report/site.ts:24](../../src/report/site.ts#L24) |

Plan ids are a timestamp plus six random hex characters ([src/dim/actions.ts:70](../../src/dim/actions.ts#L70)).

## In the browser (web app)

The web app keeps the rater's "files" in memory and saves them to IndexedDB under `file:<path>` keys, restoring them on the next visit ([web/src/shims/config.ts:22-36](../../web/src/shims/config.ts#L22-L36), [web/src/shims/config.ts:53-68](../../web/src/shims/config.ts#L53-L68)). Report files and CSVs stay in memory only ([web/src/shims/config.ts:24](../../web/src/shims/config.ts#L24)). Lock plans that were never applied (no undo snapshot) are deleted on the next visit instead of loaded ([web/src/shims/config.ts:28-35](../../web/src/shims/config.ts#L28-L35)). Paths start at `/vr` ([web/src/shims/config.ts:9-20](../../web/src/shims/config.ts#L9-L20)).

| Where | Key | Contents | Source |
| --- | --- | --- | --- |
| IndexedDB `vault-rater`, store `kv` | `file:/vr/...` | Settings, sources, applied plans, undo snapshots, saved builds | [web/src/idb.ts:2-3](../../web/src/idb.ts#L2-L3) |
| same | `manifest` | Stripped item database for one game version | [web/src/manifest.ts:10](../../web/src/manifest.ts#L10) |
| same | `build-defs-v2` | Builds tab definitions for one game version | [web/src/builds/defs.ts:14](../../web/src/builds/defs.ts#L14) |
| `localStorage` | `vr-tokens` | Bungie tokens | [web/src/shims/client.ts:12](../../web/src/shims/client.ts#L12) |
| `localStorage` | `vr-app-config` | API key and client id typed into the setup screen | [web/src/appConfig.ts:17](../../web/src/appConfig.ts#L17) |
| `sessionStorage` | `vr-oauth-state`, `vr-return-hash` | Login in progress; the tab to return to | [web/src/shims/oauth.ts:5](../../web/src/shims/oauth.ts#L5), [web/src/shims/oauth.ts:14](../../web/src/shims/oauth.ts#L14) |
| `sessionStorage` | `vr-dim-token` | DIM Sync token | [web/src/shims/sync.ts:15](../../web/src/shims/sync.ts#L15) |

Saved builds are the file `/vr/builds.json` ([web/src/builds/store.ts:5](../../web/src/builds/store.ts#L5)), the Builds tab's sheet ratings are `/vr/sources/build-ratings.json` ([web/src/builds/ratings.ts:6](../../web/src/builds/ratings.ts#L6)), and its Destiny Clarity notes (only for the plugs the tab knows) are `/vr/sources/clarity.json` ([web/src/builds/ratings.ts:42](../../web/src/builds/ratings.ts#L42)).

## Shipped with the web app

| File | Contents | Made by |
| --- | --- | --- |
| `public/data/manifest-<version>.json` | Stripped item database | [web/scripts/snapshot.ts:33-45](../../web/scripts/snapshot.ts#L33-L45) |
| `public/data/builds-<version>.json` | Builds tab definitions | [web/scripts/snapshot.ts:47-60](../../web/scripts/snapshot.ts#L47-L60) |
| `public/data/ratings/<source>.json` | Each rating source's weapons, used when its document can't be read (by the local app too) | [web/scripts/snapshot.ts:64-69](../../web/scripts/snapshot.ts#L64-L69) |
| `public/data/ratings/space-monkey-tiers.csv` | The tiers read from Space Monkey's reviews | [by hand](../how-to/add-a-rating-source.md) |
| `public/data/sources.json` | Armor set tiers, used when the sheets can't be read | [web/scripts/snapshot.ts:71-73](../../web/scripts/snapshot.ts#L71-L73) |
| `app.config.json` | Bungie API key, client id and optional DIM key baked into the build | [web/src/appConfig.ts:1](../../web/src/appConfig.ts#L1) |

The manifest snapshots are git-ignored ([.gitignore](../../.gitignore)); `sources.json` and `ratings/` are checked in.
