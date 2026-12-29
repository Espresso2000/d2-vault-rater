# Keep an item from ever being marked for sharding

There are three ways; any one is enough. Protected items are kept with the label `protected`, and a lock plan never unlocks them ([src/dim/actions.ts:148](../../src/dim/actions.ts#L148)).

## Add it to the protect list

The protect list takes weapon or armor names, or instance ids. Names are compared after normalising case, accents and punctuation ([src/rating/weapons.ts:158](../../src/rating/weapons.ts#L158), [src/rating/weapons.ts:216](../../src/rating/weapons.ts#L216), [src/bungie/defs.ts:68-81](../../src/bungie/defs.ts#L68-L81)), so `fatebringer` matches `Fatebringer`. A name protects every copy of that weapon.

- AI: `update_settings` with `protect_add: ["Fatebringer"]`; remove with `protect_remove` ([src/server.ts:241-242](../../src/server.ts#L241-L242)).
- Report page: Settings → Protect list ([src/rating/settings.ts:145](../../src/rating/settings.ts#L145)).
- `settings.json`: `"protect": ["Fatebringer", "6917529..."]`.

Armor checks the protect list the same way ([src/rating/armor.ts:195](../../src/rating/armor.ts#L195)).

## Tag it Favorite or Keep in DIM

With DIM tags on and `dim.protectTagged` on (both are on by default, [src/rating/settings.ts:105-112](../../src/rating/settings.ts#L105-L112)), every item tagged Favorite or Keep in DIM is protected on the next rating ([src/dim/common.ts:48-52](../../src/dim/common.ts#L48-L52), [src/rating/weapons.ts:217](../../src/rating/weapons.ts#L217)).

To turn it off: `npm run vault -- dim protect off` ([src/cli.ts:233](../../src/cli.ts#L233)), `update_settings` with `dim_protect_tagged: false`, or the switch in the report's Settings panel.

If DIM can't be reached, the rating goes ahead without DIM data, and nothing is protected by tags that run ([src/pipeline.ts:71-76](../../src/pipeline.ts#L71-L76)).

## Equip it

Equipped weapons and armor are always protected ([src/rating/weapons.ts:214](../../src/rating/weapons.ts#L214), [src/rating/armor.ts:193](../../src/rating/armor.ts#L193)).

## Already protected without asking

- Adept, Timelost and Harrowed copies ([src/rating/weapons.ts:215](../../src/rating/weapons.ts#L215), detected from the name at [src/vault/decode.ts:309](../../src/vault/decode.ts#L309)).
- Your only weapon for a slot and element, e.g. your only Strand power weapon ([src/rating/weapons.ts:209-210](../../src/rating/weapons.ts#L209-L210), [src/rating/weapons.ts:218](../../src/rating/weapons.ts#L218)).
- Extra exotic copies aren't protected, but they are only ever marked *review*, never shard ([src/rating/weapons.ts:273-278](../../src/rating/weapons.ts#L273-L278), [src/rating/armor.ts:198-204](../../src/rating/armor.ts#L198-L204)).
