# Fix tier list and source import problems

## Force a refresh

Sources refresh by themselves after a day ([src/pipeline.ts:61](../../src/pipeline.ts#L61), [web/src/sources.ts:28](../../web/src/sources.ts#L28)). To refresh now:

- CLI: `npm run vault -- refresh` ([src/cli.ts:238-240](../../src/cli.ts#L238-L240)).
- AI: `refresh_sources`; with `force_manifest: true` it also downloads the manifest again ([src/server.ts:140-161](../../src/server.ts#L140-L161)).

## A weapon in a rating source isn't recognised

Rows are matched to the manifest by the item they link to, then by name, ignoring Adept-style suffixes, case and punctuation ([src/sources/ratings.ts:91](../../src/sources/ratings.ts#L91)). Rows that match nothing are reported: `refresh_sources` returns the first 40 and the count ([src/server.ts:153](../../src/server.ts#L153)); the CLI's `refresh` prints the list ([src/pipeline.ts:48](../../src/pipeline.ts#L48)).

Map a source's name to the game's name in `~/.d2-vault-rater/sources/aliases.json` ([src/sources/ratings.ts:93](../../src/sources/ratings.ts#L93)):

```json
{ "Name On The Sheet": "Name In Game" }
```

Then refresh. Aliases are applied to every source on every import.

## Aegis: no tabs found, or Google changed the sheet page

The importer finds the sheet's tabs on its public page ([src/sources/aegis.ts:172-178](../../src/sources/aegis.ts#L172-L178)). If that stops working, list the tabs yourself in `settings.json`; they are added to whatever was found ([src/sources/aegis.ts:198](../../src/sources/aegis.ts#L198)):

```json
{ "aegisTabs": [{ "name": "SMGs", "gid": "1405969509" }] }
```

The `gid` is the number after `#gid=` in the tab's URL. A tab is used only if it has a header row with Name, Tier and Perk 1 columns ([src/sources/aegis.ts:66-72](../../src/sources/aegis.ts#L66-L72)).

## A source's document can't be read

Each source is read on its own ([src/sources/ratings.ts:113](../../src/sources/ratings.ts#L113)). When one can't be read, or no weapons are found in it, its last import is kept; with no earlier import, the copy shipped with the app is used ([src/sources/ratings.ts:128-135](../../src/sources/ratings.ts#L128-L135)). That goes for the local app and the web app alike. Settings shows which sources are on; see [Add a weapon rating source](add-a-rating-source.md) for how the shipped copies are made.

## Armor sets or raid loot are missing

Both imports are allowed to fail without stopping a report ([src/pipeline.ts:45-47](../../src/pipeline.ts#L45-L47)). Set bonus descriptions come from a second sheet; if it can't be read you get tiers without descriptions and a warning ([src/sources/armorSets.ts:107-111](../../src/sources/armorSets.ts#L107-L111)). Raid loot needs two extra manifest tables, downloaded on first use per game version ([src/sources/activities.ts:87-93](../../src/sources/activities.ts#L87-L93)).

## Use other wishlists

Set `wishlists` to a list of DIM wishlist URLs in `settings.json`; empty means the voltron list ([src/pipeline.ts:43](../../src/pipeline.ts#L43), [src/sources/wishlist.ts:4-6](../../src/sources/wishlist.ts#L4-L6)). Lines must follow DIM's `dimwishlist:item=...&perks=...` format; a negative item id marks a trash roll ([src/sources/wishlist.ts:23-42](../../src/sources/wishlist.ts#L23-L42)).
