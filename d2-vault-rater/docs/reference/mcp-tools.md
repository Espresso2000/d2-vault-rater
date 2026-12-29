# MCP tools

The MCP server ([src/server.ts](../../src/server.ts)) talks over stdio ([src/server.ts:431](../../src/server.ts#L431)) and registers one prompt and sixteen tools. Every tool returns its result as JSON text, or `Error: <message>` with `isError` set when it throws ([src/server.ts:36-46](../../src/server.ts#L36-L46)).

## Prompt

| Name | Returns |
| --- | --- |
| `vault_review` | The contents of `skill/SKILL.md`, the instructions for running a vault review ([src/server.ts:32](../../src/server.ts#L32), [src/server.ts:120-124](../../src/server.ts#L120-L124)). |

## Tools

"Game" means the tool changes something in Destiny 2 or DIM.

| Tool | Inputs | What it does | Game | Source |
| --- | --- | --- | --- | --- |
| `login` | `redirected_url?` | Without input, returns the bungie.net approval URL; with the URL the browser landed on, finishes the login. | No | [src/server.ts:126-138](../../src/server.ts#L126-L138) |
| `refresh_sources` | `force_manifest?` | Downloads the manifest and re-imports the weapon rating sources, wishlists, armor set tiers and raid loot; reports unmatched names. | No | [src/server.ts:140-161](../../src/server.ts#L140-L161) |
| `get_vault` | none | Reads the vault and characters fresh and summarises counts by slot, type and class. | No | [src/server.ts:163-179](../../src/server.ts#L163-L179) |
| `get_settings` | none | Settings, the resolved strictness and the preset names. | No | [src/server.ts:181-188](../../src/server.ts#L181-L188) |
| `update_settings` | `preset?`, `overrides?`, `weapon_type?`, `clear_weapon_type?`, `focus?`, `tone?`, `protect_add?`, `protect_remove?`, `build_stats?`, `dim_tags?`, `dim_loadouts?`, `dim_protect_tagged?` | Changes and saves settings ([details](settings.md#changing-settings)). | No | [src/server.ts:190-250](../../src/server.ts#L190-L250) |
| `rate_weapons` | `detail?`: `summary` or `full` | Best per slot, element and archetype, duplicates, shard list, S-tier gaps; `full` adds every weapon. | No | [src/server.ts:252-276](../../src/server.ts#L252-L276) |
| `rate_armor` | `detail?` | Best per class and slot, set counts, shard list. | No | [src/server.ts:278-296](../../src/server.ts#L278-L296) |
| `rate_activities` | none | Raids and dungeons ranked for farming. Needs `refresh_sources` first. | No | [src/server.ts:298-319](../../src/server.ts#L298-L319) |
| `plan_encounters` | `activity?` | Per encounter: what it demands, the best three-weapon loadout from the vault, and meta picks you lack. | No | [src/server.ts:321-336](../../src/server.ts#L321-L336) |
| `move_items` | `ids` (1-20), `to`, `equip?` | Moves items to a character (class name or id) or the vault, optionally equipping them. | Yes | [src/server.ts:338-353](../../src/server.ts#L338-L353) |
| `set_dim_tag` | `id`, `tag` (or null), `notes?` | Sets or clears one item's DIM tag through DIM Sync. | Yes (DIM) | [src/server.ts:355-366](../../src/server.ts#L355-L366) |
| `build_report` | `plan_id?` | Markdown report with images, plus the interactive HTML report written to disk. | No | [src/server.ts:368-384](../../src/server.ts#L368-L384) |
| `plan_dim_actions` | none | Dry run: what would be locked, unlocked and tagged, with reasons. Saves the plan and returns its id. | No | [src/server.ts:386-403](../../src/server.ts#L386-L403) |
| `apply_dim_actions` | `plan_id`, `confirm: true` | Applies the plan's locks, saves an undo snapshot and writes the DIM tags CSV. | Yes | [src/server.ts:405-417](../../src/server.ts#L405-L417) |
| `export_dim_csv` | `plan_id` | Writes the DIM tags CSV only. | No | [src/server.ts:419-423](../../src/server.ts#L419-L423) |
| `undo_dim_actions` | `plan_id` | Restores every lock that plan changed. | Yes | [src/server.ts:425-429](../../src/server.ts#L425-L429) |

`move_items` takes at most 20 ids per call ([src/server.ts:342](../../src/server.ts#L342)). `tag` is one of `favorite`, `keep`, `infuse`, `junk`, `archive` ([src/dim/common.ts:9](../../src/dim/common.ts#L9)).

## Shapes

`rate_weapons` and `rate_armor` return shortened items to keep the reply small: [src/server.ts:85-103](../../src/server.ts#L85-L103) for weapons (id, name, type, element, slot, tier, score, roll, verdict, label, category, perks, matched perks, reasons, what each rating source says, icon, screenshot) and [src/server.ts:104-118](../../src/server.ts#L104-L118) for armor (id, name, class, slot, archetype, gear tier, top stats, set, score, verdict, label, reasons, icon). The `verdict` is `keep`, `shard` or `review`; `label` says why it is kept: `best`, `backup`, `protected`, `unrated` (weapons) or `set` (armor), and is `shard` for everything marked shard or review ([src/rating/weapons.ts:56-57](../../src/rating/weapons.ts#L56-L57), [src/rating/armor.ts:32-33](../../src/rating/armor.ts#L32-L33)).

## Server state

The server reads the vault once and reuses it until `get_vault` runs again ([src/vault/fetch.ts:21-24](../../src/vault/fetch.ts#L21-L24)), reuses ratings while nothing changed ([src/server.ts:66-82](../../src/server.ts#L66-L82)), and re-reads DIM data at most every five minutes ([src/server.ts:52-64](../../src/server.ts#L52-L64)); `set_dim_tag` clears that cache ([src/server.ts:353](../../src/server.ts#L353)).
