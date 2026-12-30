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
| `tools` | `key`, `name`, `isArtisan`, optional `ability` (`STR` to `CHA`); a tool with one can be rolled from the sheet |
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
  "multiclass": { "armourTypes": ["light", "medium", "shield"] },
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
| `preparedChange` | When the class changes its prepared spells: `level_up` (one on gaining a level), `long_rest_one` or `long_rest_any`. Omitted means `level_up` |
| `grants` | `{ "level", "kind", "opens" }`; `kind` is a `class_grant_kind` code such as `fighting_style` or `weapon_mastery` |
| `cantripCounts`, `preparedCounts`, `spellSlots` | `{ "level", … }` tables, one row per class level that changes the total |
| `preparedPool` | `{ "level", "classes" }`: other class lists this class prepares from once its class level reaches `level`. The class's own list is implicit; this is the 2024 Bard's Magical Secrets |
| `attackCounts` | `{ "level", "attacks" }`: how many attacks the Attack action grants at that class level. Omitted means 1. Extra attacks do not stack across classes |
| `skills`, `tools` | Fixed grants |
| `skillChoice`, `toolChoice` | `{ "choose", "from" }`, the pool plus the count |
| `masteryRequirements` | A weapon is mastery-eligible when its category matches and it carries one of the listed properties |
| `multiclassPrereqs` | One entry is one group: `choose` of its `from` abilities must reach `minScore` |
| `multiclass` | What the class gives when it is not the character's first: its own `tools`, `skillChoice`, `toolChoice`, `armourTypes` and `weaponCategories`. `{}` means the Hit Die only. Omitted, the class grants everything it starts with |

A subclass declares `key`, `name`, `unlockLevel`, optional `recommendedLevel`, optional `spellcastingAbility`
and `castingProgression` (`none`, `full`, `half`, `third`), its own
`cantripCounts`, `preparedCounts`, `spellSlots`, `spells`, `skills`, `tools`,
`armourTypes`, `grantedSpells` on features, and `features`.

A `third` subclass (Eldritch Knight, Arcane Trickster) adds its levels to the
shared caster table once its class reaches `unlockLevel`.

`recommendedLevel` (1 to 20) is the level the subclass is usually taken from. It
never blocks: creation shows a notice below it. A hero class from a setting book
that normally starts at level 3 names 3.

A subclass feature may take the place of a feature of the subclass's own class
with `replaces`, a feature reference. Once the character has the subclass and
the class level reaches the replacing feature's `level`, the replaced feature is
gone from creation, level up and the sheet, with its pool, actions and effects.
The target must be a class feature of that same class and gained no later than
the replacing feature; the importer refuses the file otherwise, and a class,
species or background feature may not carry `replaces`.

```json
{
  "key": "death-coil",
  "name": "Death Coil",
  "level": 1,
  "replaces": "srd-5.2.1/paladin-lay-on-hands",
  "description": "..."
}
```

A subclass feature may instead add to a class feature and leave it in place with
`expands`, a feature reference to a feature of the subclass's own class. Both
stay on the sheet, and the sheet's row for the expanding feature says which one
it expands. Unlike `replaces`, the target may be gained at any level, and a
class, species or background feature may not carry `expands`.

A feat's `featurePrereqs` are held to: a feat whose group is not met by the
class and subclass features the character has at that level is not offered in a
grant slot, quick build and level up, and creation reports a saved feat whose
group is no longer met. A feat that only a subclass may take, such as an extra
Fighting Style option, names that subclass's feature there.

### Subclasses for a class another pack declares

A pack that adds subclasses to a class it does not own — the 2024 classes the
SRD already installs — writes them at the top level with a `class` reference
instead of duplicating the class row:

```json
"subclasses": [
  {
    "class": "srd-5.2.1/wizard",
    "key": "school-of-the-veil",
    "name": "School of the Veil",
    "unlockLevel": 3,
    "features": []
  }
]
```

`class` is a normal reference: a bare key resolves inside the pack first, and
`srd-5.2.1/wizard` names another installed pack. The subclass belongs to the
importing pack (its `source_id` is the pack's), while `class_id` points at the
existing class, so the app shows it under that class and the class list stays
free of duplicates. The subclass is validated and imported exactly like a
nested one.

### Features for a subclass another pack declares

A pack can give features to a subclass it does not own, such as a class
specialization for a subclass of the base book. The features sit at the top
level beside the reference to the subclass:

```json
"subclassFeatures": [
  {
    "subclass": "base-pack/beast-master",
    "features": [
      { "key": "pet-specialization", "name": "Pet Specialization", "description": "...",
        "level": 6, "replaces": "base-pack/roving" }
    ]
  }
]
```

`subclass` names an installed subclass; the import refuses a pack whose
subclass is not installed. The features belong to the importing pack and are
removed with it, and the subclass stays. They follow the rules of a feature the
subclass declares itself: `replaces` and `expands` may name a feature of the
subclass's own class.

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
| `freeSpells` | `{ "spell", "interval", "resource" }`: a fixed spell the feature casts without a slot, at `short_rest` or `long_rest`. Optional `resource` names the one-use pool |
| `spells` | The feature's spell list entry |
| `damageModifiers` | `{ "damageType", "relation", "conditionsNote" }` |
| `armourTypes`, `weaponCategories` | Training a child feature grants without changing the class |

## Feats

A feat is `key`, `name`, `description`, `category`, optional `minLevel`,
`repeatable`, `prereqText`, `abilityPrereqs`, `featurePrereqs` and `effects`.
It may also declare `choices` with the shape a feature uses. A feat's pick is
not a feature pick: the import stores it in `feat_choice`, and the character's
answer in `character_feat_choice`, so a feat can carry a choice without a
feature to own it.

| Field | What it declares |
|---|---|
| `choices` | The picks the feat opens: an ability increase, a ritual list, a skill |
| `abilityBonus`, `abilityMax` | An `ability` pick raises the score by this much and stops at this cap |
| `countBasis` | `level` for the `counts` table (default), or `proficiency` |
| `ritualOnly` | A `spell` choice offers ritual spells only |
| `resources` | Pools of limited uses the feat grants, with the shape a feature's resource has. The pool shows on the sheet of a character who holds the feat, and its table reads the character level |
| `freeSpells` | `{ "spell", "interval", "resource" }`, as on a feature: a fixed spell the feat casts without a slot. Only a character who holds the feat sees it |
| `grantedSpells` | Spell references the character always has prepared while holding the feat; they do not count against the prepared total |

```json
{
  "key": "ritual-caster",
  "name": "Ritual Caster",
  "category": "general",
  "minLevel": 4,
  "choices": [
    {
      "key": "ability",
      "kind": "ability",
      "choose": 1,
      "abilityBonus": 1,
      "options": [{ "ability": "INT" }, { "ability": "WIS" }, { "ability": "CHA" }]
    },
    {
      "key": "rituals",
      "kind": "spell",
      "countBasis": "proficiency",
      "ritualOnly": true,
      "minSpellLevel": 1,
      "maxSpellLevel": 1,
      "pool": "any_class"
    }
  ]
}
```

The ability increase is applied where the score is derived, so a pick of INT
moves the character's INT by one. A `countBasis` of `proficiency` uses the
character's proficiency bonus instead of a `counts` row.

## Effects

An effect may hang off a feature, a feat, an invocation, an item or a spell.
The sheet applies the effects the character actually owns: a feature the class
or origin reaches, a feat the character picked, an invocation it chose, an item
it has equipped, and the character's own effect-use rows. An unpicked
invocation or an unequipped item contributes nothing.

The effect's rows are flattened into one shape whatever the owner was:

| Row | What the sheet does |
|---|---|
| `speeds` | One entry per movement mode; `walk` adds to the species base Speed, and `fly`, `climb`, `swim` and `hover` add to that result. `speed` is the older single walk row |
| `senses` | A sense and its range in feet; `darkvision` is the older single-sense row |
| `armourClass` | A base AC formula, a flat AC bonus or a minimum AC; see below |
| `modifiers` | `amount` is added to that ability's modifier, so it moves the score by twice as many points; `maxScore` caps the score first |
| `rollModifiers` | `flat` and `dice` add when the roll's scope matches; `advantage` and `disadvantage` roll two d20 and the log keeps both |
| `crit` | The lowest threshold wins; a natural roll at or above it is logged as critical |
| `weaponProperties`, `conditionModifiers` | Shown in the Effects list |
| `damageModifiers`, `saveProficiencies` | A timed resistance and a granted saving throw |
| `traits` | A rule that changes a roll in a way no modifier states; see below |
| `whileActive` | Another effect: this one applies only while that one is open. Mindless Rage names Rage |
| `actionOverrides` | A standard action the effect moves to another activation |
| `extraActions` | Extra actions the effect's window grants |
| `hpMaxPerLevel` | Hit point maximum added for each level the owner has: the character level for a species or background feature, the class level for a class or subclass feature |
| `recharge` | Shown with the effect; the existing uses card reads the effect's own recharge row |

A roll modifier may be a fraction of a value rather than a flat number:

```json
{ "scope": "ability_check", "kind": "proficiency",
  "multiplier": { "numerator": 1, "denominator": 2 },
  "when": { "kind": "not_proficient" } }
```

`kind` is `advantage`, `disadvantage`, `flat`, `dice`, `reroll_higher`,
`reroll_lower`, `proficiency`, `ability` or `level`. The three bases add a
fraction of the proficiency bonus, an ability modifier (`basis`) or the
character's total level, and must not carry `amount`. `ability` is the roll's
own filter, so two rows that differ only there are how "advantage on DEX saves"
and "on STR saves" coexist. `when` is `proficient`, `not_proficient` or
`{ "kind": "ability_at_least", "ability": "WIS", "score": 13 }`; a conditional
row is skipped when the roll has no context to judge it. The example above is
Jack of All Trades: half the proficiency bonus on a check that does not already
add it.

An effect may set Armor Class in one of three ways:

```json
{ "kind": "formula", "base": 10, "abilities": ["DEX", "WIS"], "requiresNoShield": true }
{ "kind": "bonus", "base": 5 }
{ "kind": "minimum", "base": 17 }
```

A `minimum` raises a final AC that would be lower than `base`, which is how
Barkskin is written. A `formula` replaces the unarmored base with `base` plus the named ability
modifiers, and is ignored while body armour is worn; it is how Unarmored Defense
and Mage Armor are written. A `bonus` adds `base` plus the modifiers of any
abilities it names to the final AC — `{ "kind": "bonus", "base": 0,
"abilities": ["INT"] }` is Bladesong — and
is how Shield is written. `requiresNoArmour` defaults to true for a formula and
false for a bonus; `requiresNoShield` defaults to false. `requiresNoHeavyArmour`
skips medium and heavy armour but still allows light armour, which is how
Bladesong is written. A shield still adds
its own value. A spell's effect is attached to the spell
(`spells[].effects`) and starts from the spell's cast button, so it does not
apply merely because the spell is prepared.

A spell's effect rows are not applied merely because the spell is held; a spell
that is cast and starts a tracked effect uses `apply_effect`, which the sheet
keeps as active state.

A movement mode is a delta from the creature's Speed, so Roving's Climb and Swim
are 0:

```json
{ "speeds": [{ "kind": "climb", "speedDelta": 0 }, { "kind": "swim", "speedDelta": 0 }] }
```

A mode with a number of its own writes `fixed`, and the walk speed may be
multiplied after every delta is added:

```json
{ "speeds": [{ "kind": "fly", "speedDelta": 0, "fixed": 60 }] }
{ "speeds": [{ "kind": "walk", "speedDelta": 0, "multiplier": 2 }] }
```

`kind` is `walk`, `fly`, `climb`, `swim` or `hover`; omitted means `walk`.
`byLevel` belongs to the walk row only. A sense is one row per kind:

```json
{ "senses": [{ "kind": "blindsight", "rangeFeet": 30 }] }
```

`kind` is `darkvision`, `blindsight`, `tremorsense`, `truesight` or
`magical_darkness` (sight in Darkness, magical Darkness included). The older
`darkvision` field imports as a darkvision sense; export writes `senses`.

A trait is one rule the sheet applies by itself:

```json
{ "traits": [{ "kind": "score_floor", "ability": "STR" }] }
```

| `kind` | Rule | Fields |
|---|---|---|
| `reroll_ones` | A 1 on the d20 of a check, attack or save is rolled again | |
| `proficient_check_minimum` | A lower d20 counts as `amount` on a check with a proficient skill or tool | `amount` |
| `score_floor` | A check or save of `ability` is never under its score | `ability` |
| `concentration_advantage` | Advantage on the save that keeps Concentration | |
| `death_save_twenty` | A death save of `amount` or higher counts as a 20 | `amount` |
| `heal_slot_bonus` | A spell cast with a slot heals `amount` plus the slot level more | `amount` |
| `heal_caster_bonus` | Healing someone else with a slot heals the caster `amount` plus its level | `amount` |
| `heal_maximum` | Healing dice of a spell, or of an action that spends `resource`, count as their highest number | `resource` |
| `long_rest_inspiration` | Heroic Inspiration after a long rest | |
| `spell_recall` | A slot of level 1 to 4 is kept when a d4 rolls its level | |
| `spell_die` | `spell` rolls dice of `amount` sides | `spell`, `amount` |
| `pact_weapon` | One carried melee weapon can be bound and use Charisma | |
| `pact_weapon_attacks` | The Attack action makes `amount` attacks with the pact weapon | `amount` |

An effect can also change the action economy:

```json
{ "actionOverrides": [{ "action": "dash", "activation": "bonus_action" }] }
{ "extraActions": 1 }
```

`actionOverrides.action` is a core key (`dash`, `disengage`, `dodge`, `hide`,
`help`, `ready`, `search`, `study`, `utilize`, `influence`, `opportunity`) and
`activation` is `action`, `bonus_action`, `reaction` or `free`. A passive effect
moves the standard action in the Actions table (Cunning Action); an extra action
is opened by an `apply_effect` step (Action Surge) and leaves when the window
closes. The sheet logs the use and leaves the budget to the pool's own pips.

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
| `known_cantrip` | `{ "spell": "eldritch-blast" }` | The cantrips the character has as this class's |

A `spell` pick is granted: it enters the character's cantrips or spells by the
spell's own level and does not count against the class's cap. A `spellbook`
pick becomes an unprepared row in the character's book, so the Spells card can
show it before the player prepares it.
| `feature_option` | `{ "feature": "child-key" }` | — |
| `invocation` | `{ "invocation": "agonizing-blast" }` | The Warlock's installed invocations |
| `metamagic` | `{ "metamagic": "quickened-spell" }` | A Metamagic option |
| anything else | `{ "text": "…" }` | Kept read-only; the import warns |

An absent `options` list means "any legal choice for this kind", and the picker
fills it from the installed content. An unknown `kind` is stored, shown as its
text, and warned about on import.

A `spell` or `spellbook` choice can name its list and level band:

```json
{ "key": "mastery-1", "kind": "spell", "choose": 1,
  "pool": "spellbook", "minSpellLevel": 1, "maxSpellLevel": 1,
  "counts": [{ "level": 18, "count": 1 }] }
```

`pool` is `class_spell` (the owning class's list, the default), `spellbook`
(the character's own book) or `any_class` (every installed class).
`spellClass` names a class whose list the choice reads: a Demon Hunter's two
Warlock cantrips are `{ "kind": "spell", "choose": 2, "spellClass":
"srd-5.2.1/warlock", "minSpellLevel": 0, "maxSpellLevel": 0 }`. A spell any
installed pack adds to that class's list, such as a cantrip a setting book
lists for the Warlock, is offered with no change to the choice.
`minSpellLevel` and `maxSpellLevel` are inclusive; 0 is a cantrip. Mystic
Arcanum uses `class_spell` with one exact level; Spell Mastery and Signature
Spells use `spellbook`.

An invocation that asks for a pick of its own states it as a choice on the
feature that offers the invocations. `invocation` names the one that opens it,
and the choice opens once for each time that invocation is taken:

```json
{ "key": "agonizing-blast", "kind": "known_cantrip", "choose": 1,
  "invocation": { "ref": "agonizing-blast", "cantripNeeds": "damage" } }
```

| Field of `invocation` | What it declares |
|---|---|
| `ref` | The invocation that opens the choice |
| `cantripNeeds` | What a `known_cantrip` pick must do: `damage`, `ranged_damage` (a range of 10 feet or more) or `attack_damage` (an attack roll) |
| `unpreparedOnly` | Only spells the character does not have prepared already |
| `everyRest` | Every pick may be made again after a short or a long rest |

An effect of that invocation reaches the picked cantrips with `"picked": true`,
in the `spell` filter of a roll modifier or in a `cantripRange`. `perLevel` on a
`cantripRange` multiplies `bonusRange` by the level in the class.

A feature may also declare `freeCast` (`at_will`, `short_rest` or `long_rest`):
the spells its choice picks cost no slot. `freeCastResource` names the one-use
pool the sheet spends when the spell is cast; the rest card restores it. The
sheet tracks the use and still lets the player cast at zero, so the table can be
faithful or not. `at_will` names no pool.

## Metamagics

A `metamagics` entry is a Sorcerer option with a point cost and the pool it
spends. A feature choice of kind `metamagic` names the options it offers:

```json
{
  "metamagics": [
    {
      "key": "quickened-spell",
      "name": "Quickened Spell",
      "description": "…",
      "cost": 2,
      "resource": "sorcery-points",
      "effect": { "activation": "bonus_action" }
    }
  ]
}
```

`resource` is optional. With it, the sheet spends the pool when the player
picks the option at cast time; without it, the action prints the cost only.
Only one option is applied to a cast, as the Sorcerer rule says.

`effect` is the one thing the option changes. The sheet applies what it can:
`activation` (`bonus_action`), `attackMode` (`advantage`), `damageTypes` (the
player picks one), `rangeMultiplier`, `durationMultiplier` and `components`
(`none`). `saveMode`, `targets` and `note` are printed in the cast log, because
the sheet does not roll the target's save or hold a target list.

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
`half_level`, `ability_modifier` (`ability`), `proficiency_bonus`.
`multiplier` scales a term. A resource needs at least one term or a
`maxByLevel` row; a pack without either is refused.

`maxByLevel` replaces the term sum when present; it exists because the SRD's
breakpoints (Second Wind 2 at Fighter 1, 3 at 4, 4 at 10) are not a formula.
`minimum` floors either result. The owner level is the class level for a class
feature and the character level for a species or background feature.

`recovery.event` is `short_rest`, `long_rest`, `turn_start`, `initiative` or
`manual`; omit `amount` for "all". `fromLevel` (1 to 20, default 1) makes a recovery
apply only from that owner level: Bardic Inspiration lists a `long_rest`
recovery and a `short_rest` one with `fromLevel: 5`, because Font of
Inspiration adds the Short Rest at level 5. A `long_rest` recovery may add `restDice` (`1d4`, `2d4`) for a use that
returns only after that many Long Rests: the first Long Rest after the use is
spent rolls the number and counts as one of them. The roll is written in the
roll log. A long rest refreshes only the resources
that list `long_rest`.

An `initiative` recovery runs when Initiative is rolled on the sheet, and
`upTo` stops it at that many uses left: Superior Inspiration is
`{ "event": "initiative", "fromLevel": 18, "upTo": 2 }`.

`useDice` (`1d10`) is what one use rolls, for a number the player adds or
subtracts at the table.

A resource belongs to a character through its class or the feature, feat or
invocation that grants it. A resource with none is nobody's and never reaches
the sheet.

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

Dice can grow with the owner's level: `byLevel` on a `damage`, `heal` or `note`
step lists `{ "level", "dice" }` rows, and the highest at or below the level
wins. A `damage` step with `types` asks the player for one of them on each roll;
without `type` or `types` it deals the type of the weapon that hit, and
`diceAbility` rolls its die once per point of that modifier (at least once). A
`note` step with `dice` rolls a number for the player to use. A `heal` step asks
who receives it unless `target` is `self` or `other`; its `dice` may be `HIT_DIE`, which
spends the largest Hit Point Die left. `bonus.plusAbility` adds an ability
modifier to a bonus that is already a level or the proficiency bonus.

When an action can be used:

| Field | Meaning |
|---|---|
| `minLevel`, `maxLevel` | The owner levels between which the action is listed |
| `invocation` | Only a character with this invocation has the action |
| `whileActive` | Only while this effect is open |
| `whenDown` | Only at 0 Hit Points, while a use is left |
| `spendOnSuccess` | The sheet asks how the roll went and pays the costs only on a success |
| `ownSave` | `{ "ability", "dc", "dcPerUse" }`: the character saves first; the costs are paid either way, and a success gives what the first step says |

A `spell_slot` cost with `"pool": "pact"` spends a Pact Magic slot, whatever
level the Warlock has reached.

An `attack` step may carry `proficiency`: `weapon` (add the proficiency bonus
when the character is trained with the weapon's category), `spell` (always add
it) or `none`. When it is omitted, the older `proficient` boolean decides:
`true` reads as `weapon`, `false` as `none`.

`apply_effect` is the only step that starts a tracked effect:

```json
{
  "kind": "apply_effect",
  "name": "Ember Veil",
  "effect": "ember-veil",
  "concentration": true,
  "duration": { "kind": "minutes", "amount": 1, "expiresOn": "turn_end" },
  "condition": "frightened",
  "note": "Attack rolls against you have disadvantage."
}
```

`name` is what the sheet calls it; without one it goes by the action's name.
`effect` names the content effect whose modifiers apply while the window is
open. The effect is written at the pack's top level, not attached to the
feature, so it stays off the sheet until an activation starts it.

`duration.kind`: `rounds`, `minutes`, `hours`, `until_rest`, `until_save`,
`until_dispelled`, `permanent` or `manual`. Minutes and hours become the round
count the End turn button ticks. `expiresOn` is `turn_start` or `turn_end`.
`amountByLevel` scales the amount with the owner's level; the highest breakpoint
at or below it wins, so Rage is 1 minute and `[{ "level": 15, "amount": 10 }]`
makes it 10 minutes from Barbarian 15.

`concentration` belongs on the step, not inside `duration`. Starting a second
concentration asks before it replaces the first, and a failed concentration
save ends the effect with the concentration.

A reaction that only reduces damage or rerolls a save has no step:

```json
{ "activation": "reaction",
  "mitigation": { "trigger": "hit", "operation": "half" } }
```

`mitigation.trigger` is `hit`, `damage` or `fall`; `operation` is `half` or
`reduce`. A `reduce` row subtracts its `dice` plus `ability`'s modifier plus
`class`'s level times `multiplier` (omitted means 1). Deflect Attacks is
`1d10 + DEX + the Monk level`; Slow Fall is `5 × the Monk level`. The sheet
shows a Use button, rolls the reduction and logs it; it never decides whether
the attack hit.

```json
{ "activation": "reaction", "oncePer": "long_rest",
  "reroll": { "trigger": "save_failed", "bonusKind": "class_level",
              "class": "fighter" } }
```

`reroll.bonusKind` mirrors a resource term: `constant` (`amount`),
`class_level` (`class`), `character_level`, `half_level` (`class`),
`ability_modifier` (`ability`) or `proficiency_bonus`. `trigger` is always
`save_failed`. The action's own `costs` pay for the reroll (Disciplined
Survivor spends 1 Focus), and `oncePer` limits it when the feature prints a
rest count.

## Spells and items

A spell has `key`, `name`, `spellLevel` (0 for a cantrip), `school`,
`castingTime`, `spellRange`, `duration`, `concentration`, `ritual`, `verbal`,
`somatic`, `material`, `materialCostCp`, and optional `description`, `classes`,
`damageTypes`, `effects`, `damageModifiers` and `actions`.

`classes` names the classes whose list includes the spell. It is for classes the
pack does not declare, such as the SRD ones: `["srd-5.2.1/warlock"]`. A class
the pack declares lists its spells on its own row instead.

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

`dice` ending in `+ MOD`, as in `1d8 + MOD`, adds the caster's spellcasting
ability modifier to the damage. `heal` reads it the same way. `heal` may also be
a flat amount such as `70`, end in `TEMP` for temporary hit points, as in
`2d4 + 4 TEMP`, or be `HALF` for a spell that returns half the damage it deals.

A damage entry with `"separate": true` is left out of the cast and gets its own
button on the sheet, which spends no slot: the damage a wall deals to whoever
passes through it. A scaling row repeats the flag on its own entry. `"save":
"CON"` on a base damage entry names a saving throw that differs from the spell's.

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
- a `reduce` mitigation that names neither dice nor a class, or a multiplier
  below 1;
- a reroll whose kind is missing its amount, ability or class;
- an action override whose `action` is not a standard action;
- an `extraActions` or `hpMaxPerLevel` value below 1;
- an unknown movement mode or sense kind, a `byLevel` row on a non-walk speed,
  or a sense range below 1;
- an unknown top-level key.

Everything else that fails — a missing reference, a bad `CHECK`, a slug that
redefines a global row — is a blocker listing every problem it found.
