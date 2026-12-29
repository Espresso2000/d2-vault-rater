# Add a weapon rating source, or change a Space Monkey tier

Weapon ratings come from a list of sources that are merged into one rating (see [How weapons are rated](../explanation/weapon-rating.md)). Nothing else in the app names a source: the import, the fallback copy, the switch in Settings and the reviews on the page all follow the list.

## Switch a source on or off

Open Settings on the page and tick the sources that count under the weapon rating heading, or set `"sources": { "space-monkey": false }` in `settings.json` ([src/rating/settings.ts:104](../../src/rating/settings.ts#L104)). Any mix works. With every one off, all of them count ([src/sources/ratings.ts:76](../../src/sources/ratings.ts#L76)).

## Change a Space Monkey tier

Space Monkey's guide gives no tiers. They were read from its reviews by hand and are kept in [web/public/data/ratings/space-monkey-tiers.csv](../../web/public/data/ratings/space-monkey-tiers.csv): one row per weapon, with the season and section of the review it was read from and a short reason. Only a weapon's newest review counts, and only weapons in the guide's current sections are listed.

1. Edit the Tier (S to D) or Reason of a row, or add a row.
2. Import again: `npm run vault -- refresh`.

The perks and the text of the review still come from the live guide. A review without a row in the CSV isn't rated; the import warns how many there are ([src/sources/spaceMonkey.ts:111](../../src/sources/spaceMonkey.ts#L111)).

Every weapon in the guide's *My Favorites* list is S tier, whatever its row says ([src/sources/spaceMonkey.ts:100](../../src/sources/spaceMonkey.ts#L100)). The list is read from the live guide at each import, exotics included. Names the guide has cut short there match no weapon and are skipped.

## Add a source

1. Write `src/sources/<name>.ts` that exports a `RatingSource` ([src/sources/ratingSource.ts:64](../../src/sources/ratingSource.ts#L64)): an `id`, a `label` for the page, the document's `url`, a `version` and a `fetch` that downloads the document and returns one row per weapon ([src/sources/ratingSource.ts:16](../../src/sources/ratingSource.ts#L16)). Only the name, tier and tab have to say something. [src/sources/spaceMonkey.ts](../../src/sources/spaceMonkey.ts) is the shorter example.
2. Add it to `RATING_SOURCES` ([src/sources/ratings.ts:16](../../src/sources/ratings.ts#L16)).
3. Refresh, then make its fallback copy: `npm run snapshot` in `web/` writes `web/public/data/ratings/<id>.json` ([web/scripts/snapshot.ts:64-69](../../web/scripts/snapshot.ts#L64-L69)). Check that file in.

Raise `version` whenever the parser changes, so saved imports from the older parser are read again. In the browser version the document must allow being read from other sites; Google's document and sheet exports do.
