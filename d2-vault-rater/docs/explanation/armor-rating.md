# How armor is rated

Armor 3.0 pieces have an archetype (which fixes the primary and secondary stat), a tertiary stat, a gear tier and often a set bonus. `rateArmor` ([src/rating/armor.ts:100](../../src/rating/armor.ts#L100)) scores each piece out of 100 and then decides what to keep.

## The score

Four parts, weighted 40 / 25 / 25 / 10 ([src/rating/armor.ts:48-49](../../src/rating/armor.ts#L48-L49)), computed at [src/rating/armor.ts:130-167](../../src/rating/armor.ts#L130-L167):

- **Stats (40).** The piece's three highest stats against the best possible Tier 5 roll, 30 + 25 + 20 = 75 ([src/rating/armor.ts:8-9](../../src/rating/armor.ts#L8-L9), [src/rating/armor.ts:134](../../src/rating/armor.ts#L134)).
- **Build fit (25).** How well those top three stats match the stats your builds want, weighting the primary most (0.5 / 0.3 / 0.2) ([src/rating/armor.ts:135-139](../../src/rating/armor.ts#L135-L139)). With no wanted stats known, every piece gets half.
- **Set bonus (25).** How strong the piece's set is for you ([src/rating/armor.ts:141](../../src/rating/armor.ts#L141)). Exotics have no set and get a neutral 60% of this part ([src/rating/armor.ts:50-51](../../src/rating/armor.ts#L50-L51)).
- **Extras (10).** 10 for exotics and Tier 5, 5 for Tier 4 ([src/rating/armor.ts:142](../../src/rating/armor.ts#L142)).

**Wanted stats** come from your settings when you set them; otherwise they are the two highest stat totals across the armor each class has equipped ([src/rating/armor.ts:80-98](../../src/rating/armor.ts#L80-L98)).

**Set value.** Aegis rates each set's 2-piece and 4-piece bonus by tier (S 100 down to F 10, [src/sources/armorSets.ts:13](../../src/sources/armorSets.ts#L13)); unrated bonuses count 40 ([src/rating/armor.ts:52](../../src/rating/armor.ts#L52)). How much of that counts depends on how many distinct slots of the set you own for that class ([src/rating/armor.ts:108-113](../../src/rating/armor.ts#L108-L113)), in `setValue` ([src/rating/armor.ts:58-63](../../src/rating/armor.ts#L58-L63)):

- 4+ slots: both bonuses are active; the better counts 80%, the other 20%.
- 2-3 slots: mostly the 2-piece (85%), a little of the 4-piece (15%).
- 1 slot: only potential, 40% of the better bonus.

## The verdict

Pieces are grouped by class, slot, archetype and tertiary stat; each exotic forms its own group ([src/rating/armor.ts:169-172](../../src/rating/armor.ts#L169-L172)). Legacy armor (no archetype, from before Armor 3.0, [src/vault/decode.ts:341](../../src/vault/decode.ts#L341)) is judged separately. In order ([src/rating/armor.ts:180-229](../../src/rating/armor.ts#L180-L229)):

1. **Protected**: equipped, on your protect list, or tagged Favorite or Keep in DIM ([src/rating/armor.ts:195-199](../../src/rating/armor.ts#L195-L199)).
2. **Exotics**: the best copy is kept; extra copies are marked *review* ([src/rating/armor.ts:200-208](../../src/rating/armor.ts#L200-L208)).
3. **Legacy armor** follows your `legacyArmor` setting, compared with the best new piece for that class and slot ([src/rating/armor.ts:209-216](../../src/rating/armor.ts#L209-L216)).
4. **Best of its group** is kept ([src/rating/armor.ts:221](../../src/rating/armor.ts#L221)).
5. **Set pieces**: the best piece per slot of a set worth running (2+ slots owned and a set value of 50 or more) is kept even when it isn't the best of its group ([src/rating/armor.ts:219-224](../../src/rating/armor.ts#L219-L224)).
6. **Beyond your copies per archetype**: shard ([src/rating/armor.ts:226-227](../../src/rating/armor.ts#L226-L227)). Anything else is a *backup*.

Armor uses the global strictness, not per-weapon-type overrides ([src/rating/armor.ts:101](../../src/rating/armor.ts#L101)).

The report also gets the best keeper per class and slot, overall and per archetype ([src/rating/armor.ts:234-239](../../src/rating/armor.ts#L234-L239)), and how many pieces of each set each class owns ([src/rating/armor.ts:105-106](../../src/rating/armor.ts#L105-L106)).
