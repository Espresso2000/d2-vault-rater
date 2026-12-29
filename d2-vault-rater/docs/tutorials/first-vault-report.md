# Your first vault report

In this tutorial you set up a Bungie app, run Vault Rater on your PC, and read the report it makes for your vault. You need Node.js 20.12 or newer ([package.json](../../package.json)) and a Destiny 2 account. It takes about ten minutes, most of it the first download of the game's item database.

Nothing in game changes during this tutorial: the rater only reads your vault and writes a plan ([src/pipeline.ts:58-93](../../src/pipeline.ts#L58-L93)).

## 1. Create a Bungie app

Go to <https://www.bungie.net/en/Application> and create an application:

- **OAuth client type**: Confidential
- **Redirect URL**: `https://localhost:7777/callback`. The page never has to load; you only copy its address.
- **Scopes**: Read your Destiny 2 information, and Move or equip your gear
- **Origin header**: `*`

Keep the page open: you need its API key, OAuth client_id and OAuth client_secret next.

## 2. Add the keys

In the `d2-vault-rater` folder, copy [.env.example](../../.env.example) to `.env` and fill in the three values:

```
BUNGIE_API_KEY=your api key
BUNGIE_CLIENT_ID=your client id
BUNGIE_CLIENT_SECRET=your client secret
```

The CLI reads this file on start ([src/cli.ts:29-34](../../src/cli.ts#L29-L34)).

## 3. Install and build

```bash
npm install
npm run build
```

## 4. Rate your vault

```bash
npm run vault:serve
```

On Windows you can double-click `Vault Rater.cmd` instead, in the folder above `d2-vault-rater`. It installs and builds the first time, then runs this step. It only builds when `dist/` is missing, so after updating the code run `npm run build` yourself.

1. A browser window opens on bungie.net. Approve the app.
2. The browser then goes to `https://localhost:7777/callback?code=...` and shows an error. That is expected. Copy the whole address from the address bar and paste it into the terminal ([src/cli.ts:56-65](../../src/cli.ts#L56-L65)).
3. The terminal lists what it is doing: downloading the manifest, importing the weapon ratings, the wishlist, armor set tiers and raid loot ([src/pipeline.ts:36-49](../../src/pipeline.ts#L36-L49)), then reading and rating your vault ([src/pipeline.ts:69-85](../../src/pipeline.ts#L69-L85)). The first run takes a few minutes; later runs reuse the downloads ([caching](../explanation/caching.md)).
4. Your report opens at <http://localhost:7780>. Keep the terminal open while you use it ([src/cli.ts:206-211](../../src/cli.ts#L206-L211)).

The terminal ends with a summary like:

```
Done. 412 weapons (57 to shard) and 233 armor pieces (41 to shard).
Report: C:\Users\you\.d2-vault-rater\reports\vault-report-2026-10-08.html
Dry-run lock plan: 2026-10-08T16-40-12-118Z-a3f9c1 (lock 180, unlock 12). Nothing was changed in game.
To apply it: npm run vault -- apply 2026-10-08T16-40-12-118Z-a3f9c1
```

## 5. Read the report

- **Overview**: how many weapons and armor pieces to keep and shard, how full your vault is (its size comes from Bungie, [src/vault/fetch.ts:14](../../src/vault/fetch.ts#L14)) and how many slots the shard list frees, and your best picks per slot.
- **Reports** (a menu that opens on hover, click or keyboard) holds the two reports:
  - **Weapon Report**, with a switch at the top between *Weapon Report* and *Chase Weapons*. The report shows your best three of every weapon type, with the top one's traits; the buttons above it narrow it to Primary, Special or Heavy, or to your best exotics. Open any weapon to see its score, its tier and what each reviewer says, which perks matched, and the reasons behind its verdict. The reasons are the same sentences the rater writes while deciding ([src/rating/weapons.ts:263-326](../../src/rating/weapons.ts#L263-L326)).
    **Chase Weapons** ranks the weapons you don't have. *Get these first* names six; below that, every category (Arc Combat Bow, Kinetic Hand Cannon...) has a card with the weapon to chase, one line saying where to get it (raid, dungeon, vendor or activity, with a warning when the source looks retired, seasonal or yearly), its recommended perks, and the next best ones folded away. *Better than yours* shows only weapons rated above your best in their category, *Everything* ranks yours too, so searching `stasis machine gun` there answers what the best one is and whether it is any good. Filter by element, type, frame, slot, ammo, tier, source, rarity or champion, and sort or group the list by most of those. The crossed-out eye hides a weapon when you are happy with the next best; it stays hidden in this browser until you press Unhide under *Hidden*.
  - **Armor Report**: best piece per class and slot (each card folds out its three runners-up), your exotics (one row per exotic with its best roll and how many copies you hold), and the armor sets with their bonuses. The class buttons list your most recently played class first.
- **Shard**: everything marked for sharding, grouped by reason.
- **Vault**: two modes, switched at the top. *Vault* shows each character's weapons beside your vault, by slot, like DIM: characters in the order you last played them, the equipped weapon big and the rest in a 3 × 3 grid as in the game; in the app you drag a weapon to another character or the vault to move it, or onto the big slot to equip it, and a message in the corner says when it is done. Vault mode splits the vault by weapon type, each group in its own box (a tick box turns that off), and uses the same filters and sort as the full list. Below it, an Armor section shows every armor piece by slot, then by set (exotics first), ordered by class, tier and archetype, with the border coloured by class: blue Hunter, red Titan, yellow Warlock (bright yellow #fbdf00 for Warlock exotics). *Full list* is every item, with filters, sorting and grouping. The filter bar stays pinned while you scroll. It has the search box, a sort button and a settings button (Shard last, Dim filtered) on top, and below them one drop-down per group of filters, **Roles** and **Shortcuts**; hover or click to open one. What is on shows as chips you can remove one at a time, and **Save as shortcut** keeps the current search, filters and sort under Shortcuts, in this browser. **Advanced sort**, inside the drop-downs, sets tie-break rules. The button at the end of the bar makes it compact. **Search all** beside the box searches everything (weapons, armor, and in the web app abilities and mods). On other tabs, typing in the search box in the top bar (or pressing `/`) opens the full list filtered.
- **R&Ds**: raids and dungeons ranked by what they would add to your vault, with your clears and a loadout from your vault for every encounter.

Click any item to open its details: the art, the score, verdict, tier, roll and light level, perks, stats, where it drops and links to light.gg and D2 Foundry. The ‹ › buttons at the top of the panel (or the left and right arrow keys) step through the list you opened it from. The panel can sit at the side, pop up in the middle or run along the bottom; switch with the buttons beside its close button.

If something you want to keep is on the shard list, [protect it](../how-to/protect-items.md); if the list is too long or too short, [change the strictness](../how-to/tune-strictness.md). Press **Re-rate** in the top bar to see the change ([src/cli.ts:184-198](../../src/cli.ts#L184-L198)).

## Next

- [Lock keepers and unlock junk](../how-to/apply-and-undo-locks.md) with the plan you just made.
- [Run the web app on your PC](web-app-on-your-pc.md).
- [How weapons are rated](../explanation/weapon-rating.md).
