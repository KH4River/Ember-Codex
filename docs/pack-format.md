# Pack format

A content pack is one JSON file with the `ember-codex.pack` envelope. Import it
through **Packs → Import pack**; it lands in the local database and the
creation steps read it like the built-in SRD. The importer runs the whole file
before it writes anything, so a refused pack leaves the database untouched.

`docs/permissive-pack.json` is a complete small pack: a class with a resource,
an attack, a manual action, two concentration effects, a one-minute buff, an open
tool choice and an unknown choice kind. Import it to see every mechanism.

## The envelope

```json
{
  "format": "ember-codex.pack",
  "formatVersion": 1,
  "source": {
    "key": "my-pack",
    "name": "My Pack",
    "version": "1.0.0",
    "license": "CC-BY-4.0",
    "attribution": "Who wrote it, and where it came from"
  }
}
```

| Field | Rule |
|---|---|
| `format` | Always `ember-codex.pack` |
| `formatVersion` | `1`. New collections join version 1 until the format breaks; another number imports with a warning |
| `source.key` | The prefix every row in this file is stored under. Two packs cannot share it |
| `source.locale` | The edition the pack declares: `en` (the default) or `es`. A translated pack keeps the key and slugs of the one it replaces |
| `license` | Omitted means original content. Set it and `attribution` becomes required |
| `attribution` | Recorded and shown; nothing verifies the claim |

Every collection is optional. An absent collection adds nothing.

## References

`Ref` values name another row:

- `skyriding` — a row this pack declares, or a seeded global row when the pack
  declares none (abilities, damage types, armour types, weapon categories,
  weapon properties, damage relations, and so on).
- `srd-5.2.1/fireball` — a row in another installed pack.

A pack may add a skill, tool, language or condition, but may not redefine a
global slug: that would split every lookup by two. The importer refuses the
file and names the row.

Codes, not refs, are used where the schema keeps a closed vocabulary:
`ability` (`STR`…`CHA`), `armourType`, `weaponCategory`, `weaponProperty`,
`masteryProperty`, `school`, `feat.category`, `rollModifier.scope`,
`grant.kind`, `damageRelation`, `species.size`, `variantKind` and choice kinds.

## Prose

A description keeps the author's blank lines. The sheet and the creation lists
split it into blocks on those blank lines; a block whose leading sentence is
short and ends in `.`, `!`, `?` or `:` becomes a muted label with the rest as
its paragraph (`Cantrip Upgrade.`, `At Higher Levels.`, `Material:`). Any other
block stays a plain paragraph, so an unknown pack is never rewritten or
dropped. Do not bake structure into the spell name to get a label.

## Origin content

| Collection | Required fields |
|---|---|
| `skills` | `key`, `name`, `ability` |
| `tools` | `key`, `name`, `isArtisan` |
| `languages` | `key`, `name` |
| `conditions` | `key`, `name`, optional `description` |
| `species` | `key`, `name`, `size`, `speed`, optional `variants`, `features` |
| `species[].variants` | `key`, `name`, `variantKind`, optional `features` |
| `backgrounds` | `key`, `name`, three `abilities`, optional `originFeats`, `skills`, `tools`, `toolChoice`, `startingEquipment`, `features` |
| `premades` | `key`, `name`, `description`, `class`, `species`, `background` (a level-1 recipe Quick Build fills) |

A background's `toolChoice` is `{ "choose": 1, "from": ["tool-key"] }`; the
Soldier's one Gaming Set is exactly this shape.

## Classes

```json
{
  "key": "oracle",
  "name": "Oracle",
  "hitDie": 8,
  "spellcastingAbility": null,
  "castingProgression": "none",
  "slotRecovery": null,
  "savingThrows": ["WIS"],
  "skills": [{ "skill": "insight" }],
  "skillChoice": { "choose": 2, "from": ["history", "religion"] },
  "toolChoice": { "choose": 1, "from": ["smiths-tools"] },
  "armourTypes": ["light"],
  "weaponCategories": ["simple_melee"],
  "multiclassPrereqs": [{ "choose": 1, "minScore": 13, "from": ["WIS"] }],
  "resources": [],
  "features": [],
  "subclasses": [],
  "startingEquipment": []
}
```

| Field | Meaning |
|---|---|
| `hitDie` | `6`, `8`, `10` or `12` |
| `castingProgression` | `none`, `full`, `half`, `pact` |
| `slotRecovery` | `short_rest`, `long_rest` or `null` |
| `grants` | `{ "level", "kind", "opens" }`; `kind` is a `class_grant_kind` code such as `fighting_style` or `weapon_mastery` |
| `cantripCounts`, `preparedCounts`, `spellSlots` | `{ "level", … }` tables, one row per class level that changes the total |
| `attackCounts` | `{ "level", "attacks" }`: how many attacks the Attack action grants at that class level. Omitted means 1. Extra attacks do not stack across classes |
| `skills`, `tools` | Fixed grants |
| `skillChoice`, `toolChoice` | `{ "choose", "from" }`, the pool plus the count |
| `masteryRequirements` | A weapon is mastery-eligible when its category matches and it carries one of the listed properties |
| `multiclassPrereqs` | One entry is one group: `choose` of its `from` abilities must reach `minScore` |

A subclass declares `key`, `name`, `unlockLevel`, optional `spellcastingAbility`
and `castingProgression` (`none`, `full`, `half`, `third`), its own
`cantripCounts`, `preparedCounts`, `spellSlots`, `spells`, `skills`, `tools`,
`armourTypes`, `grantedSpells` on features, and `features`.

A `third` subclass (Eldritch Knight, Arcane Trickster) adds its levels to the
shared caster table once its class reaches `unlockLevel`.

## Features

A feature belongs to whichever collection it is nested in: a class, a subclass,
a species, a variant or a background. It has `key`, `name`, `description` and
`level` (`null` for a trait that is always on). The rest is optional:

| Field | What it declares |
|---|---|
| `choices` | Pickers; see below |
| `options` | Child features a `feature_option` choice can name. A child keeps the parent's owner |
| `resources` | Limited-use pools |
| `actions` | Buttons on the sheet |
| `effects` | Passive numbers: speed, darkvision, critical threshold, size, languages, condition immunity, ability modifiers, roll modifiers |
| `grantedSpells` | `{ "spell", "grantLevel", "replaceable" }`. `grantLevel` null means from level 1 |
| `spells` | The feature's spell list entry |
| `damageModifiers` | `{ "damageType", "relation", "conditionsNote" }` |
| `armourTypes`, `weaponCategories` | Training a child feature grants without changing the class |

## Effects

An effect may hang off a feature, a feat, an invocation, an item or a spell.
The sheet applies the effects the character actually owns: a feature the class
or origin reaches, a feat the character picked, an invocation it chose, an item
it has equipped, and the character's own effect-use rows. An unpicked
invocation or an unequipped item contributes nothing.

The effect's rows are flattened into one shape whatever the owner was:

| Row | What the sheet does |
|---|---|
| `speed.speedDelta` | Adds to the species base Speed; a manual Speed override still wins |
| `darkvision.rangeFeet` | Shown in the Effects list |
| `modifiers` | `amount` is added to that ability's modifier, so it moves the score by twice as many points; `maxScore` caps the score first |
| `rollModifiers` | `flat` and `dice` add when the roll's scope matches; `advantage` and `disadvantage` roll two d20 and the log keeps both |
| `crit` | The lowest threshold wins; a natural roll at or above it is logged as critical |
| `weaponProperties`, `conditionModifiers` | Shown in the Effects list |
| `recharge` | Shown with the effect; the existing uses card reads the effect's own recharge row |

A spell's effect rows are not applied merely because the spell is held; a spell
that is cast and starts a tracked effect uses `apply_effect`, which the sheet
keeps as active state.

## Choices

```json
{
  "key": "order",
  "kind": "feature_option",
  "choose": 1,
  "counts": [{ "level": 1, "count": 1 }],
  "options": [{ "feature": "oracle-protector" }]
}
```

`counts` is the **total** at that level, not an increment; the highest row at or
below the owner's level wins. `choose` is the fallback when no row applies.

| `kind` | Option form | Open pool |
|---|---|---|
| `skill` | `{ "skill": "stealth" }` | Every installed skill |
| `skill_expertise` | `{ "skill": "stealth" }` | Every skill the character is proficient in |
| `tool` | `{ "tool": "smiths-tools" }` | Every installed tool |
| `language` | `{ "language": "elvish" }` | Every installed language |
| `origin_feat` | `{ "feat": "alert" }` | Every installed Origin feat |
| `ability` | `{ "ability": "WIS" }` | The six abilities |
| `spell`, `spellbook` | `{ "spell": "fireball" }` | The class's spell list at this level; `spellbook` offers leveled spells only |

A `spell` pick is granted: it enters the character's cantrips or spells by the
spell's own level and does not count against the class's cap. A `spellbook`
pick becomes an unprepared row in the character's book, so the Spells card can
show it before the player prepares it.
| `feature_option` | `{ "feature": "child-key" }` | — |
| `invocation` | `{ "invocation": "agonizing-blast" }` | The Warlock's installed invocations |
| anything else | `{ "text": "…" }` | Kept read-only; the import warns |

An absent `options` list means "any legal choice for this kind", and the picker
fills it from the installed content. An unknown `kind` is stored, shown as its
text, and warned about on import.

## Resources

```json
{
  "key": "focus-points",
  "name": "Focus Points",
  "max": [{ "kind": "class_level", "class": "monk" }],
  "maxByLevel": [{ "level": 2, "max": 2 }, { "level": 6, "max": 6 }],
  "minimum": 1,
  "recovery": [{ "event": "short_rest" }, { "event": "long_rest" }]
}
```

`max` terms: `constant` (`amount`), `class_level` (`class`), `character_level`,
`half_level`, `ability_modifier` (`ability`), `proficiency_bonus`, `manual`.
`multiplier` scales a term. A `manual` term means the player types the maximum.

`maxByLevel` replaces the term sum when present; it exists because the SRD's
breakpoints (Second Wind 2 at Fighter 1, 3 at 4, 4 at 10) are not a formula.
`minimum` floors either result. The owner level is the class level for a class
feature and the character level for a species or background feature.

`recovery.event` is `short_rest`, `long_rest`, `turn_start`, `initiative` or
`manual`; omit `amount` for "all". A long rest refreshes only the resources
that list `long_rest`.

A resource belongs to a character through its class or the feature that grants
it. A resource with neither is nobody's and never reaches the sheet.

## Actions

```json
{
  "key": "fate-bolt",
  "name": "Fate Bolt",
  "activation": "action",
  "costs": [{ "kind": "resource", "resource": "fate-cards", "amount": 1 }],
  "steps": [
    { "kind": "attack", "ability": "CHA", "proficient": true,
      "damage": [{ "dice": "1d8", "type": "force" }] }
  ],
  "note": "Optional prose under the button"
}
```

`activation`: `action`, `bonus_action`, `reaction`, `free` or `manual`. A
manual action renders its note and rolls nothing.

Steps: `attack`, `damage`, `heal`, `save`, `check`, `apply_effect`, `spend`,
`regain`, `note`.

An `attack` step may carry `proficiency`: `weapon` (add the proficiency bonus
when the character is trained with the weapon's category), `spell` (always add
it) or `none`. When it is omitted, the older `proficient` boolean decides:
`true` reads as `weapon`, `false` as `none`.

`apply_effect` is the only step that starts a tracked effect:

```json
{
  "kind": "apply_effect",
  "name": "Ember Veil",
  "concentration": true,
  "duration": { "kind": "minutes", "amount": 1, "expiresOn": "turn_end" },
  "condition": "frightened",
  "note": "Attack rolls against you have disadvantage."
}
```

`duration.kind`: `rounds`, `minutes`, `hours`, `until_rest`, `until_save`,
`until_dispelled`, `permanent` or `manual`. Minutes and hours become the round
count the End turn button ticks. `expiresOn` is `turn_start` or `turn_end`.

`concentration` belongs on the step, not inside `duration`. Starting a second
concentration asks before it replaces the first, and a failed concentration
save ends the effect with the concentration.

## Spells and items

A spell has `key`, `name`, `spellLevel` (0 for a cantrip), `school`,
`castingTime`, `spellRange`, `duration`, `concentration`, `ritual`, `verbal`,
`somatic`, `material`, `materialCostCp`, and optional `description`,
`damageTypes`, `effects`, `damageModifiers` and `actions`.

It may also carry the rows the sheet rolls without an `actions` entry:

```json
{
  "attack": { "ability": "WIS", "bonus": 0 },
  "save": { "ability": "DEX" },
  "damage": [{ "dice": "4d6", "type": "radiant" }],
  "heal": "2d8",
  "scaling": [
    { "level": 5, "damage": [{ "dice": "2d10", "type": "fire" }], "note": "Cantrip upgrade" }
  ]
}
```

`attack.ability` defaults to the class's spellcasting ability. `scaling.level`
is the slot level for a leveled spell and the character level for a cantrip. A
spell with none of these is still listed and castable: the Cast button logs the
spell and spends the slot. An explicit `actions` entry still wins for the mode
it names; the derived cast adds the rest.

An item has `key`, `name`, `weight` (pounds), `costCp`,
`requiresAttunement`, and optional `description`, `isMagicalItem`, `ammunition`,
`weapon`, `armour`, `effects`, `damageModifiers` and `actions`. A weapon declares
`category`, `damageDice`, optional `damageType`, `masteryProperty`,
`versatileDice`, `attackBonus`, `damageBonus`, `thrownRange`, `range`,
`ammunition` and `properties`. `range` is `{ "normal": 20, "long": 60 }` in feet:
`normal` is a melee weapon's reach or a ranged weapon's first number, and `long`
is the second number only a ranged weapon has. `thrownRange` has the same
shape for the thrown use, and a bare number is read as its normal range so a
pack written before the pair still imports. The action table prints the range
as written, notes the thrown pair beside it, and a weapon without one shows a
dash rather than a guess. Armour declares `armourType`, `baseAc`, optional
`maxDexBonus` and `stealthDisadvantage`.

`isMagicalItem` is what the inventory sorts on. Omitted means mundane; an
attunement requirement does not imply it, because a magic rope asks for no
attunement and a silvered blade asks for none either.

## Warnings the import may raise

These are reported after a successful import; they never refuse the file:

- an unknown choice kind, or an option that does not match its kind;
- a repeated level in `maxByLevel`, `preparedCounts` or `attackCounts` (the
  highest is kept);
- an out-of-range `attackCounts` level, or an `attacks` value below 1;
- an out-of-range `maxByLevel` level or a negative maximum, minimum or count;
- an unknown subclass `castingProgression`;
- a background `toolChoice` with no pool, or a count larger than the pool;
- an unknown top-level key.

Everything else that fails — a missing reference, a bad `CHECK`, a slug that
redefines a global row — is a blocker listing every problem it found.
