# Make the rating stricter or more lenient

Pick a preset first, then adjust single values or single weapon types. What each value does is in [Settings](../reference/settings.md#strictness).

## With an AI client

Ask in plain words; the skill maps requests to `update_settings` ([skill/SKILL.md:24-31](../../skill/SKILL.md#L24-L31)). The calls behind them:

```json
{ "preset": "strict" }
{ "overrides": { "copiesPerArchetype": 3 } }
{ "weapon_type": "Submachine Gun", "preset": "ruthless" }
{ "weapon_type": "Submachine Gun", "clear_weapon_type": true }
```

- A global `preset` resets the global overrides, so set the preset before the overrides ([src/server.ts:233-237](../../src/server.ts#L233-L237)).
- With `weapon_type`, `preset` and `overrides` apply to that type only ([src/server.ts:225-226](../../src/server.ts#L225-L226)). A type with its own preset ignores the global overrides ([src/rating/settings.ts:151-155](../../src/rating/settings.ts#L151-L155)).
- The reply includes the resolved values for that type, so you can check the result ([src/server.ts:248](../../src/server.ts#L248)).

Then run `rate_weapons` or `rate_armor` again; the new settings make the server rate afresh ([src/server.ts:80-81](../../src/server.ts#L80-L81)).

## In the report page

Open **Settings** (the gear button). Preset, focus, per-type presets and the protect list are saved by the page's `/api/settings` call ([src/rating/settings.ts:129-146](../../src/rating/settings.ts#L129-L146)). **Save and re-rate** saves them and rates your vault again; the web app re-rates when the page reloads ([web/src/main.ts:211-213](../../web/src/main.ts#L211-L213)).

## By editing settings.json

Edit `~/.d2-vault-rater/settings.json` ([src/config.ts:11](../../src/config.ts#L11)) and run `npm run vault` again:

```json
{
  "preset": "balanced",
  "overrides": { "minRollKept": 75, "unlock": ["duplicate", "d-tier"] },
  "byWeaponType": { "Rocket Launcher": { "overrides": { "copiesPerArchetype": 3 } } }
}
```

Values are checked when settings load ([src/rating/settings.ts:121-123](../../src/rating/settings.ts#L121-L123)): ranges are in [the reference](../reference/settings.md#strictness).

## Armor

Armor reads the global preset and overrides only (`armorCopies`, `legacyArmor`, and whether `armor` is in `unlock`) ([src/rating/armor.ts:101](../../src/rating/armor.ts#L101), [src/dim/actions.ts:60-65](../../src/dim/actions.ts#L60-L65)). To change which stats armor is judged against, set `buildStats`, e.g. `{ "Hunter": ["Grenade", "Weapons"] }` ([src/rating/armor.ts:80-82](../../src/rating/armor.ts#L80-L82)).
