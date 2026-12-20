// The limited uses of the SRD class and subclass features, as pack content.
// Each entry names the uses a feature's text limits: the pool, how it comes
// back, and what restores it early. Names are per locale; keys are shared.

/** Regains a whole pool: the sheet never goes below no spent uses. */
const ALL = 99;

const once = (key, name) => ({
  key,
  name,
  max: [{ kind: 'constant', amount: 1 }],
  recovery: [{ event: 'long_rest' }],
});

const byAbility = (key, name, ability) => ({
  key,
  name,
  max: [{ kind: 'ability_modifier', ability }],
  minimum: 1,
  recovery: [{ event: 'long_rest' }],
});

/** A spell the feature casts without a slot, once until a Long Rest. */
const freeCast = (spell, resource) => [{ spell, interval: 'long_rest', resource }];

/** A spell the feature says the character always has prepared. */
const alwaysPrepared = (spell, grantLevel) => [{ spell, grantLevel, replaceable: false }];

const alwaysPreparedAt = (grantLevel, spells) =>
  spells.flatMap((spell) => alwaysPrepared(spell, grantLevel));

const restore = (key, name, costs, resource) => ({
  key,
  name,
  activation: 'free',
  costs,
  steps: [{ kind: 'regain', resource, amount: 1 }],
});

const STRINGS = {
  en: {
    persistentRage: 'Persistent Rage',
    naturalRecoverySpell: 'Natural Recovery (spell)',
    naturalRecovery: 'Natural Recovery',
    dragonCompanion: 'Dragon Companion',
    dragonWings: 'Dragon Wings',
    dragonWingsRestore: 'Restore Dragon Wings',
    wildResurgenceSlot: 'Wild Resurgence (spell slot)',
    wildResurgenceUse: 'Wild Resurgence (Wild Shape)',
    gainSlot: 'Gain a level 1 spell slot.',
    darkOnesOwnLuck: "Dark One's Own Luck",
    hurlThroughHell: 'Hurl Through Hell',
    hurlThroughHellRestore: 'Restore Hurl Through Hell',
    payPactSlot: 'Expend a Pact Magic spell slot yourself.',
    uncannyMetabolism: 'Uncanny Metabolism',
    rollMartialArts: 'Roll your Martial Arts die and regain that many Hit Points plus your Monk level.',
    holyNimbus: 'Holy Nimbus',
    holyNimbusRestore: 'Restore Holy Nimbus',
    channelDivinity: 'Channel Divinity',
    faithfulSteed: 'Faithful Steed',
    intimidatingPresence: 'Intimidating Presence',
    intimidatingPresenceRestore: 'Restore Intimidating Presence',
    favoredEnemy: 'Favored Enemy',
    naturesVeil: "Nature's Veil",
    tireless: 'Tireless',
    strokeOfLuck: 'Stroke of Luck',
    contactPatron: 'Contact Patron',
    magicalCunning: 'Magical Cunning',
    wholenessOfBody: 'Wholeness of Body',
    greaterDivineIntervention: 'Greater Divine Intervention',
    wishWait: 'Divine Intervention waits for the rolled long rests; this pool counts them.',
  },
  es: {
    persistentRage: 'Furia persistente',
    naturalRecoverySpell: 'Recuperación natural (conjuro)',
    naturalRecovery: 'Recuperación natural',
    dragonCompanion: 'Compañero dragón',
    dragonWings: 'Alas de dragón',
    dragonWingsRestore: 'Restaurar Alas de dragón',
    wildResurgenceSlot: 'Resurgimiento salvaje (espacio de conjuro)',
    wildResurgenceUse: 'Resurgimiento salvaje (Forma salvaje)',
    gainSlot: 'Obtén un espacio de conjuro de nivel 1.',
    darkOnesOwnLuck: 'Suerte del Oscuro',
    hurlThroughHell: 'Arrojar por el infierno',
    hurlThroughHellRestore: 'Restaurar Arrojar por el infierno',
    payPactSlot: 'Gasta tú mismo un espacio de conjuro de Magia de pacto.',
    uncannyMetabolism: 'Metabolismo extraordinario',
    rollMartialArts: 'Tira tu dado de Artes marciales y recupera esos puntos de golpe más tu nivel de monje.',
    holyNimbus: 'Nimbo sagrado',
    holyNimbusRestore: 'Restaurar Nimbo sagrado',
    channelDivinity: 'Canalizar divinidad',
    faithfulSteed: 'Corcel fiel',
    intimidatingPresence: 'Presencia intimidante',
    intimidatingPresenceRestore: 'Restaurar Presencia intimidante',
    favoredEnemy: 'Enemigo predilecto',
    naturesVeil: 'Velo de la naturaleza',
    tireless: 'Incansable',
    strokeOfLuck: 'Golpe de suerte',
    contactPatron: 'Contactar con el patrón',
    magicalCunning: 'Astucia mágica',
    wholenessOfBody: 'Integridad corporal',
    greaterDivineIntervention: 'Intervención divina mayor',
    wishWait: 'La Intervención divina espera los descansos largos tirados; esta reserva los cuenta.',
  },
};

/** Per feature key, the fields to add when the feature has none of its own. */
function usesTable(s) {
  return {
    'barbarian-persistent-rage': {
      actions: [{
        key: 'persistent-rage',
        name: s.persistentRage,
        activation: 'free',
        oncePer: 'long_rest',
        steps: [{ kind: 'regain', resource: 'rage', amount: ALL }],
      }],
    },
    'circle-of-the-land-natural-recovery': {
      resources: [once('natural-recovery-spell', s.naturalRecoverySpell)],
      actions: [{
        key: 'natural-recovery',
        name: s.naturalRecovery,
        activation: 'manual',
        trigger: 'short_rest',
        oncePer: 'long_rest',
        slotRestore: {
          pool: 'spellcasting',
          budgetKind: 'half_level',
          class: 'druid',
          rounding: 'up',
          maxSlotLevel: 5,
        },
      }],
    },
    'cleric-greater-divine-intervention': {
      resources: [{
        key: 'greater-divine-intervention',
        name: s.greaterDivineIntervention,
        max: [{ kind: 'constant', amount: 1 }],
        recovery: [{ event: 'long_rest', restDice: '2d4' }],
      }],
      actions: [{
        key: 'greater-divine-intervention',
        name: s.greaterDivineIntervention,
        activation: 'manual',
        costs: [
          { kind: 'resource', resource: 'divine-intervention', amount: 1 },
          { kind: 'resource', resource: 'greater-divine-intervention', amount: 1 },
        ],
        steps: [{ kind: 'note', text: s.wishWait }],
      }],
    },
    'draconic-sorcery-dragon-companion': {
      resources: [once('dragon-companion', s.dragonCompanion)],
      freeSpells: freeCast('summon-dragon', 'dragon-companion'),
    },
    'draconic-sorcery-dragon-wings': {
      resources: [once('dragon-wings', s.dragonWings)],
      actions: [restore(
        'dragon-wings-restore',
        s.dragonWingsRestore,
        [{ kind: 'resource', resource: 'sorcery-points', amount: 3 }],
        'dragon-wings',
      )],
    },
    'druid-wild-resurgence': {
      resources: [once('wild-resurgence-slot', s.wildResurgenceSlot)],
      actions: [
        {
          key: 'wild-resurgence-slot',
          name: s.wildResurgenceSlot,
          activation: 'free',
          costs: [
            { kind: 'resource', resource: 'wild-resurgence-slot', amount: 1 },
            { kind: 'resource', resource: 'wild-shape', amount: 1 },
          ],
          steps: [{ kind: 'note', text: s.gainSlot }],
        },
        restore(
          'wild-resurgence-use',
          s.wildResurgenceUse,
          [{ kind: 'spell_slot', level: 1 }],
          'wild-shape',
        ),
      ],
    },
    'fiend-patron-dark-one-s-own-luck': {
      resources: [byAbility('dark-ones-own-luck', s.darkOnesOwnLuck, 'CHA')],
    },
    'fiend-patron-hurl-through-hell': {
      resources: [once('hurl-through-hell', s.hurlThroughHell)],
      actions: [{
        key: 'hurl-through-hell-restore',
        name: s.hurlThroughHellRestore,
        activation: 'free',
        steps: [
          { kind: 'note', text: s.payPactSlot },
          { kind: 'regain', resource: 'hurl-through-hell', amount: 1 },
        ],
      }],
    },
    'monk-uncanny-metabolism': {
      actions: [{
        key: 'uncanny-metabolism',
        name: s.uncannyMetabolism,
        activation: 'free',
        oncePer: 'long_rest',
        steps: [
          { kind: 'regain', resource: 'focus-points', amount: ALL },
          { kind: 'note', text: s.rollMartialArts },
        ],
      }],
    },
    'oath-of-devotion-holy-nimbus': {
      resources: [once('holy-nimbus', s.holyNimbus)],
      actions: [restore(
        'holy-nimbus-restore',
        s.holyNimbusRestore,
        [{ kind: 'spell_slot', level: 5 }],
        'holy-nimbus',
      )],
    },
    'paladin-channel-divinity': {
      resources: [{
        key: 'paladin-channel-divinity',
        name: s.channelDivinity,
        max: [],
        maxByLevel: [{ level: 3, max: 2 }, { level: 11, max: 3 }],
        recovery: [{ event: 'short_rest', amount: 1 }, { event: 'long_rest' }],
      }],
    },
    'draconic-sorcery-draconic-spells': {
      grantedSpells: [
        ...alwaysPreparedAt(3, ['alter-self', 'chromatic-orb', 'command', 'dragons-breath']),
        ...alwaysPreparedAt(5, ['fear', 'fly']),
        ...alwaysPreparedAt(7, ['arcane-eye', 'charm-monster']),
        ...alwaysPreparedAt(9, ['legend-lore', 'summon-dragon']),
      ],
    },
    'paladin-paladins-smite': {
      grantedSpells: alwaysPrepared('divine-smite', 2),
    },
    'paladin-faithful-steed': {
      resources: [once('faithful-steed', s.faithfulSteed)],
      freeSpells: freeCast('find-steed', 'faithful-steed'),
      grantedSpells: alwaysPrepared('find-steed', 5),
    },
    'path-of-the-berserker-intimidating-presence': {
      resources: [once('intimidating-presence', s.intimidatingPresence)],
      actions: [restore(
        'intimidating-presence-restore',
        s.intimidatingPresenceRestore,
        [{ kind: 'resource', resource: 'rage', amount: 1 }],
        'intimidating-presence',
      )],
    },
    'ranger-favored-enemy': {
      resources: [{
        key: 'favored-enemy',
        name: s.favoredEnemy,
        max: [],
        maxByLevel: [
          { level: 1, max: 2 },
          { level: 5, max: 3 },
          { level: 9, max: 4 },
          { level: 13, max: 5 },
          { level: 17, max: 6 },
        ],
        recovery: [{ event: 'long_rest' }],
      }],
      freeSpells: freeCast('hunters-mark', 'favored-enemy'),
      grantedSpells: alwaysPrepared('hunters-mark', 1),
    },
    'ranger-natures-veil': {
      resources: [byAbility('natures-veil', s.naturesVeil, 'WIS')],
    },
    'ranger-tireless': {
      resources: [byAbility('tireless', s.tireless, 'WIS')],
    },
    'rogue-stroke-of-luck': {
      resources: [{
        key: 'stroke-of-luck',
        name: s.strokeOfLuck,
        max: [{ kind: 'constant', amount: 1 }],
        recovery: [{ event: 'short_rest' }, { event: 'long_rest' }],
      }],
    },
    'warlock-contact-patron': {
      resources: [once('contact-patron', s.contactPatron)],
      freeSpells: freeCast('contact-other-plane', 'contact-patron'),
      grantedSpells: alwaysPrepared('contact-other-plane', 9),
    },
    'warlock-magical-cunning': {
      actions: [{
        key: 'magical-cunning',
        name: s.magicalCunning,
        activation: 'manual',
        oncePer: 'long_rest',
        slotRestore: { pool: 'pact', budgetKind: 'half_max', rounding: 'up' },
      }],
    },
    'warrior-of-the-open-hand-wholeness-of-body': {
      resources: [byAbility('wholeness-of-body', s.wholenessOfBody, 'WIS')],
    },
  };
}

/** Adds each feature's uses where the feature has none of that kind yet. */
export function addFeatureUses(pack, locale = 'en') {
  const table = usesTable(STRINGS[locale] ?? STRINGS.en);
  const fill = (feature) => {
    const uses = table[feature.key];
    if (uses === undefined) return;
    for (const [field, value] of Object.entries(uses)) {
      if ((feature[field] ?? []).length === 0) feature[field] = value;
    }
  };
  for (const entry of pack.classes ?? []) {
    (entry.features ?? []).forEach(fill);
    for (const subclass of entry.subclasses ?? []) (subclass.features ?? []).forEach(fill);
  }
}

const PROFICIENCY = [{ kind: 'proficiency_bonus' }];
const ONE = [{ kind: 'constant', amount: 1 }];

/** The species features that limit uses, with how many and when they return. */
const SPECIES_POOLS = {
  'dragonborn-draconic-flight': { max: ONE, recovery: [{ event: 'long_rest' }] },
  'dwarf-stonecunning': { max: PROFICIENCY, recovery: [{ event: 'long_rest' }] },
  'goliath-giant-ancestry': { max: PROFICIENCY, recovery: [{ event: 'long_rest' }] },
  'goliath-large-form': { max: ONE, recovery: [{ event: 'long_rest' }] },
  'orc-adrenaline-rush': {
    max: PROFICIENCY,
    recovery: [{ event: 'short_rest' }, { event: 'long_rest' }],
  },
  'orc-relentless-endurance': { max: ONE, recovery: [{ event: 'long_rest' }] },
};

const BREATH_WEAPON = /-draconic-breath-weapon-/;
const FOREST_GNOME = /-forest-gnome-gnomish-lineage-forest-gnome$/;
const LINEAGE_SPELL = /-lineage-spell-(.+)$/;

/** A pool named for the feature that owns it, so each variant has its own. */
function featurePool(feature, pool) {
  return { key: feature.key, name: feature.name, ...pool };
}

function speciesPool(feature) {
  const own = SPECIES_POOLS[feature.key];
  if (own !== undefined) return own;
  if (BREATH_WEAPON.test(feature.key) || FOREST_GNOME.test(feature.key)) {
    return { max: PROFICIENCY, recovery: [{ event: 'long_rest' }] };
  }
  if (LINEAGE_SPELL.test(feature.key) && (feature.level ?? 1) > 1) {
    return { max: ONE, recovery: [{ event: 'long_rest' }] };
  }
  return undefined;
}

/** The spell a lineage feature casts without a slot, once it limits uses. */
function freeCastOf(feature) {
  const lineage = LINEAGE_SPELL.exec(feature.key);
  if (lineage !== null) return lineage[1];
  if (FOREST_GNOME.test(feature.key)) return 'speak-with-animals';
  return undefined;
}

/** Adds each species feature's pool, and the free cast of a lineage spell. */
export function addSpeciesUses(pack) {
  const fill = (feature) => {
    const pool = speciesPool(feature);
    if (pool === undefined || (feature.resources ?? []).length > 0) return;
    feature.resources = [featurePool(feature, pool)];
    const spell = freeCastOf(feature);
    if (spell === undefined) return;
    feature.freeSpells = [{ spell, interval: 'long_rest', resource: feature.key }];
  };
  for (const species of pack.species ?? []) {
    (species.features ?? []).forEach(fill);
    for (const variant of species.variants ?? []) (variant.features ?? []).forEach(fill);
  }
}
