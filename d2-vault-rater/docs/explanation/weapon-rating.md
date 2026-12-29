# How weapons are rated

Every weapon gets a score out of 100 and a verdict: keep, shard, or review. The score answers "how good is this copy?"; the verdict also looks at the rest of your vault and at your strictness settings. All of it happens in `rateWeapons` ([src/rating/weapons.ts:160](../../src/rating/weapons.ts#L160)).

## The score

The score is 60% the weapon and 40% its roll ([src/rating/weapons.ts:17-18](../../src/rating/weapons.ts#L17-L18), applied at [src/rating/weapons.ts:192](../../src/rating/weapons.ts#L192)).

**Weapon score.** It starts from the weapon's rating, which is made from every rating source that is switched on: Aegis's sheet and Space Monkey's guide today ([src/sources/ratings.ts:16](../../src/sources/ratings.ts#L16)). `mergeRatings` ([src/sources/ratings.ts:154](../../src/sources/ratings.ts#L154)) turns each source's tier into points, S 100, A 85, B 70, C 50, D 30, E 20, F 10 ([src/sources/ratings.ts:18-19](../../src/sources/ratings.ts#L18-L19)), and averages them; a weapon only one source covers keeps that source's tier. The tier shown is the one nearest that average, the higher one when it falls halfway ([src/sources/ratings.ts:21-22](../../src/sources/ratings.ts#L21-L22)). A source that ranks weapons within a tier adds up to 5 points for a high place ([src/sources/ratings.ts:143](../../src/sources/ratings.ts#L143)). The page always shows the merged tier, with what each source says under Reviews, and points out when they are two or more tiers apart ([report-template/site.html:1986](../../report-template/site.html#L1986)).

A weapon is matched to its rating by item hash first, then by name without the Adept/Timelost/Harrowed suffix ([src/rating/weapons.ts:87-94](../../src/rating/weapons.ts#L87-L94)). When reissues share a name in a source, the better-tiered row wins ([src/sources/ratings.ts:160-163](../../src/sources/ratings.ts#L160-L163)).

Weapons no source covers fall back to the community wishlist: B tier if your copy fits a known god roll, C otherwise ([src/rating/weapons.ts:173](../../src/rating/weapons.ts#L173)). A roll "fits" when every perk the wishlist entry names is among your copy's selectable perks ([src/rating/weapons.ts:168-171](../../src/rating/weapons.ts#L168-L171)).

**Roll score.** A perk is recommended when any source picks it. The details panel can narrow the list to one source's picks ([report-template/site.html:1959](../../report-template/site.html#L1959)); that only changes what you see, not the score. Each perk column with recommendations counts by weight: both trait columns 35%, barrel and magazine 10% each, origin and masterwork 5% each ([src/rating/weapons.ts:13-20](../../src/rating/weapons.ts#L13-L20)). `scoreRoll` ([src/rating/weapons.ts:121](../../src/rating/weapons.ts#L121)) works through them:

- A column matches when *any* option you can select there is recommended, not just the one slotted in ([src/rating/weapons.ts:141](../../src/rating/weapons.ts#L141)). Tier 3+ weapons with several options per column benefit.
- An enhanced match is worth 10% more ([src/rating/weapons.ts:144-145](../../src/rating/weapons.ts#L144-L145)).
- If nothing is recommended for a column, or the weapon has no such column, it counts in full: nothing to miss ([src/rating/weapons.ts:137-139](../../src/rating/weapons.ts#L137-L139)).
- The masterwork scores half when the weapon has none yet ([src/rating/weapons.ts:127-134](../../src/rating/weapons.ts#L127-L134)).
- Matching both trait columns adds 10 ([src/rating/weapons.ts:148](../../src/rating/weapons.ts#L148)). The result is capped at 100.
- Weapons nobody rates get a neutral roll score: 100 for exotics, 50 otherwise ([src/rating/weapons.ts:123](../../src/rating/weapons.ts#L123)).

## The verdict

Verdicts are decided in a fixed order; the first rule that applies wins ([src/rating/weapons.ts:254-327](../../src/rating/weapons.ts#L254-L327)). Each rule appends a plain-English reason to the weapon's `reasons`.

1. **Extra exotic copies** are marked *review*, never shard: a person should check the roll ([src/rating/weapons.ts:273-278](../../src/rating/weapons.ts#L273-L278)).
2. **Protected** items are kept ([src/rating/weapons.ts:279-283](../../src/rating/weapons.ts#L279-L283)). An item is protected when it is equipped, an Adept/Timelost copy, on your protect list, tagged Favorite or Keep in DIM, or your only weapon for its slot and element ([src/rating/weapons.ts:211-220](../../src/rating/weapons.ts#L211-L220)).
3. **Duplicates.** Copies of the same weapon are compared best first, with protected copies always kept ([src/rating/weapons.ts:226-248](../../src/rating/weapons.ts#L226-L248)). A second copy survives only if your strictness allows another copy, it has a different matched trait pair, and its roll score clears your floor ([src/rating/weapons.ts:240-244](../../src/rating/weapons.ts#L240-L244)). The rest are shard as *duplicate*.
4. **Trash rolls** that match a community trash roll and score under 50 are shard ([src/rating/weapons.ts:288-291](../../src/rating/weapons.ts#L288-L291)).
5. **Unrated** legendaries follow your `unrated` setting: keep, keep and flag, shard unless it is a god roll or the best of its type, frame and element, or shard unless it is a god roll ([src/rating/weapons.ts:293-306](../../src/rating/weapons.ts#L293-L306)).
6. **Below your tier floor** without a strong roll: shard as *d-tier* or *low-tier* ([src/rating/weapons.ts:307-310](../../src/rating/weapons.ts#L307-L310)).
7. **Archetype rank.** Weapons are grouped by type, frame and element ([src/rating/weapons.ts:251](../../src/rating/weapons.ts#L251)). Beyond your copies-per-archetype, or far enough below the group's best, they are shard as *outscored*; otherwise they are a *backup* ([src/rating/weapons.ts:311-324](../../src/rating/weapons.ts#L311-L324)).
8. Anything left is the **best** of its archetype ([src/rating/weapons.ts:325-326](../../src/rating/weapons.ts#L325-L326)).

Which values the rules use comes from your strictness for that weapon type ([src/rating/weapons.ts:255](../../src/rating/weapons.ts#L255)); see [Settings](../reference/settings.md).

## What else the report gets

- Best three keepers per slot and per element, and the best per archetype ([src/rating/weapons.ts:329-351](../../src/rating/weapons.ts#L329-L351)).
- **Gaps**: up to 15 S-tier weapons you don't own, best ranked first ([src/rating/weapons.ts:352-356](../../src/rating/weapons.ts#L352-L356)), for the AI's write-up.
- **Chase Weapons**: every rated weapon in the game, owned or not, with its recommended perks and where it drops ([src/rating/catalogue.ts:30](../../src/rating/catalogue.ts#L30)). The Weapon Report ranks them by category (Arc Combat Bow, Kinetic Hand Cannon; exotics by type) against the best one you own there ([report-template/site.html:2706](../../report-template/site.html#L2706)). A weapon is *better than yours* when its rating beats yours, whatever your roll. *Get these first* orders by the rating plus half of what it gains on yours.
- The count of legendaries no source covers ([src/rating/weapons.ts:355](../../src/rating/weapons.ts#L355)).

Ratings come back sorted by score, then by gear tier ([src/rating/weapons.ts:206](../../src/rating/weapons.ts#L206)).
