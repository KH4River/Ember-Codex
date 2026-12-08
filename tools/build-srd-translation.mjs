// Generates the Spanish edition of the bundled SRD from the community
// conversion of Wizards' official Spanish SRD 5.2.1 PDF.
//
//   git clone --depth 1 https://github.com/alex3rq/dnd-srd-markdown-espanol <path>
//   node tools/build-srd-translation.mjs <path> [out.json]
//   node tools/build-srd-translation.mjs <path> --pack shared/srd/srdPackEs.ts
//
// The conversion's front matter pairs every Spanish file with its English
// counterpart (`related_en`), which is the bilingual index this repository does
// not otherwise have. Only the text is taken from the Spanish files; the keys
// come from shared/srd/srdPack.ts, so the output addresses exactly the rows the
// app imports.
//
// `--pack` writes a full edition: the English pack with every translated field
// replaced, the same source key and the same slugs, and `source.locale: "es"`.
// The app imports that pack in place of the English one, so a language switch
// is one import. The translation file (the default output) is the same data as
// an importable overlay.
//
// Spells and magic items are one file per entry, paired by the front matter.
// Equipment items, classes, species and their features, lineages, backgrounds,
// feats, invocations, resources and effects are read from the grouped documents
// through the name tables below, which pair each Spanish heading with the
// English row. A few option features the conversion does not name are composed
// from translated words (optionTranslation), never by translating an English
// sentence. The spells map 338 of 339; the remaining one has no paired file.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';

import { applySrdAutomation, STRINGS } from './srd-automation.mjs';

const args = process.argv.slice(2);
const packFlag = args.indexOf('--pack');
const packMode = packFlag !== -1;
const repo = args[0];
const outFile = packMode ? args[packFlag + 1] : (args[1] ?? 'srd-es.translation.json');
if (!repo || !outFile) {
  console.error(
    'usage: node tools/build-srd-translation.mjs <spanish-repo> [out.json | --pack out.ts]',
  );
  process.exit(1);
}

/** The app's pack, addressed by the slugs it imports. */
const pack = readPack();

/** Pack collections and the table each one's rows are translated as. */
const TRANSLATABLE_COLLECTIONS = [
  ['species', 'species'],
  ['backgrounds', 'background'],
  ['classes', 'class'],
  ['feats', 'feat'],
  ['spells', 'spell'],
  ['items', 'item'],
  ['effects', 'effect'],
  ['invocations', 'invocation'],
  ['premades', 'premade'],
  ['skills', 'skill'],
  ['tools', 'tool'],
  ['languages', 'language'],
];

/** One Spanish document, keyed by the English name it is paired with. */
const translated = new Map();

/** Entries addressed by the pack key itself, for documents paired by structure
 *  rather than by name (features by level, class and subclass names). */
const direct = {};

/** A second key from the Spanish file's own name, for the handful of entries
 *  the conversion renamed on the English side (Confusion became Befuddlement
 *  in 2024, but the app's row keeps the old name). */
const fallbackNames = new Map();

collectPerFile('ES/Conjuros', 'EN/Spells', 'spell');
collectPerFile('ES/ObjetosMagicos', 'EN/Treasure', 'item');

/** Spanish heading -> the English name the pack uses. Only levels with several
 *  features need this: a level with one feature pairs by position. */
const FEATURE_NAMES = {
  'Defensa sin armadura': 'Unarmored Defense',
  Furia: 'Rage',
  'Maestría con armas': 'Weapon Mastery',
  'Ataque temerario': 'Reckless Attack',
  'Sentir el peligro': 'Danger Sense',
  'Conocimiento primigenio': 'Primal Knowledge',
  'Subclase de bárbaro': 'Barbarian Subclass',
  'Ataque adicional': 'Extra Attack',
  'Movimiento rápido': 'Fast Movement',
  'Instinto salvaje': 'Feral Instinct',
  'Salto instintivo': 'Instinctive Pounce',
  'Inspiración bárdica': 'Bardic Inspiration',
  'Lanzamiento de conjuros': 'Spellcasting',
  'Aprendiz de mucho': 'Jack of All Trades',
  Pericia: 'Expertise',
  'Competencias adicionales': 'Bonus Proficiencies',
  'Palabras cortantes': 'Cutting Words',
  'Invocaciones sobrenaturales': 'Eldritch Invocations',
  'Magia del pacto': 'Pact Magic',
  'Bendición del oscuro': "Dark One's Blessing",
  'Conjuros del infernal': 'Fiend Spells',
  'Orden divina': 'Divine Order',
  'Conjuros del dominio de la vida': 'Life Domain Spells',
  'Discípulo de la vida': 'Disciple of Life',
  'Preservar vida': 'Preserve Life',
  Druídico: 'Druidic',
  'Orden primigenia': 'Primal Order',
  'Compañero salvaje': 'Wild Companion',
  'Forma salvaje': 'Wild Shape',
  'Ayuda de la tierra': "Land's Aid",
  'Conjuros del círculo de la tierra': 'Circle of the Land Spells',
  'Enemigo predilecto': 'Favored Enemy',
  'Estilo de combate': 'Fighting Style',
  'Explorador hábil': 'Deft Explorer',
  'El cazador y la presa': "Hunter's Prey",
  'Sabiduría del cazador': "Hunter's Lore",
  'Tomar aliento': 'Second Wind',
  'Acción súbita': 'Action Surge',
  'Mente táctica': 'Tactical Mind',
  'Desplazamiento táctico': 'Tactical Shift',
  Indómito: 'Indomitable',
  'Maestro táctico': 'Tactical Master',
  'Atleta sobresaliente': 'Remarkable Athlete',
  'Crítico mejorado': 'Improved Critical',
  'Hechicería innata': 'Innate Sorcery',
  'Fuente de magia': 'Font of Magic',
  Metamagia: 'Metamagic',
  'Conjuros dracónicos': 'Draconic Spells',
  'Resistencia dracónica': 'Draconic Resilience',
  'Adepto en rituales': 'Ritual Adept',
  'Recuperación arcana': 'Arcane Recovery',
  'Experto en evocación': 'Evocation Savant',
  'Truco potente': 'Potent Cantrip',
  'Artes marciales': 'Martial Arts',
  'Concentración de monje': "Monk's Focus",
  'Metabolismo asombroso': 'Uncanny Metabolism',
  'Movimiento sin armadura': 'Unarmored Movement',
  'Desviar ataques': 'Deflect Attacks',
  'Subclase de monje': 'Monk Subclass',
  'Caída lenta': 'Slow Fall',
  'Mejora de característica': 'Ability Score Improvement',
  'Golpe aturdidor': 'Stunning Strike',
  Autorrestablecimiento: 'Self-Restoration',
  'Concentración agudizada': 'Heightened Focus',
  'Imponer las manos': 'Lay On Hands',
  'Castigo de paladín': "Paladin's Smite",
  'Canalizar divinidad': 'Channel Divinity',
  'Subclase de paladín': 'Paladin Subclass',
  'Corcel fiel': 'Faithful Steed',
  'Arma sagrada': 'Sacred Weapon',
  'Conjuros del juramento de entrega': 'Oath of Devotion Spells',
  'Ataque furtivo': 'Sneak Attack',
  'Jerga de ladrones': "Thieves' Cant",
  'Puntería certera': 'Steady Aim',
  'Subclase de pícaro': 'Rogue Subclass',
  'Golpe astuto': 'Cunning Strike',
  'Esquiva asombrosa': 'Uncanny Dodge',
  Evasión: 'Evasion',
  'Talentos fiables': 'Reliable Talent',
  'Manos rápidas': 'Fast Hands',
  Balconero: 'Second-Story Work',
};

const SPECIES_NAMES = {
  Dracónido: 'Dragonborn',
  Elfo: 'Elf',
  Enano: 'Dwarf',
  Gnomo: 'Gnome',
  Goliat: 'Goliath',
  Humano: 'Human',
  Mediano: 'Halfling',
  Orco: 'Orc',
  Tiefling: 'Tiefling',
};

const BACKGROUND_NAMES = {
  Acólito: 'Acolyte',
  Criminal: 'Criminal',
  Erudito: 'Sage',
  Soldado: 'Soldier',
};

const FEAT_NAMES = {
  Alerta: 'Alert',
  'Atacante salvaje': 'Savage Attacker',
  Habilidoso: 'Skilled',
  'Iniciado en la magia': 'Magic Initiate',
  Apresador: 'Grappler',
  'Mejora de característica': 'Ability Score Improvement',
  'Combate con armas a dos manos': 'Great Weapon Fighting',
  'Combate con dos armas': 'Two-Weapon Fighting',
  Defensa: 'Defense',
  'Tiro con arco': 'Archery',
  'Don de la pericia en combate': 'Boon of Combat Prowess',
  'Don de la visión verdadera': 'Boon of Truesight',
  'Don del ataque imparable': 'Boon of Irresistible Offense',
  'Don del destino': 'Boon of Fate',
  'Don del espíritu de la noche': 'Boon of the Night Spirit',
  'Don del recuerdo de conjuros': 'Boon of Spell Recall',
  'Don del viaje dimensional': 'Boon of Dimensional Travel',
};

const INVOCATION_NAMES = {
  'Armadura de sombras': 'Armor of Shadows',
  'Castigo arcano': 'Eldritch Smite',
  'Descarga agónica': 'Agonizing Blast',
  'Descarga ahuyentadora': 'Repelling Blast',
  'Devorador de vida': 'Lifedrinker',
  'Don de las profundidades': 'Gift of the Depths',
  'Don de los protectores': 'Gift of the Protectors',
  'Filo sediento': 'Thirsting Blade',
  'Hoja devoradora': 'Devouring Blade',
  'Inversión del amo de las cadenas': 'Investment of the Chain Master',
  'Lanza sobrenatural': 'Eldritch Spear',
  'Lecciones de los primeros': 'Lessons of the First Ones',
  'Maestro de las formas innumerables': 'Master of Myriad Forms',
  'Máscara de los mil rostros': 'Mask of Many Faces',
  'Mente sobrenatural': 'Eldritch Mind',
  'Mirada de las dos mentes': 'Gaze of Two Minds',
  'Pacto de la cadena': 'Pact of the Chain',
  'Pacto del filo': 'Pact of the Blade',
  'Pacto del grimorio': 'Pact of the Tome',
  'Paso ascendente': 'Ascendant Step',
  'Salto sobrenatural': 'Otherworldly Leap',
  'Susurros del sepulcro': 'Whispers of the Grave',
  'Uno con las sombras': 'One with Shadows',
  'Vigor infernal': 'Fiendish Vigor',
  'Visión bruja': 'Witch Sight',
  'Visiones brumosas': 'Misty Visions',
  'Visiones de reinos remotos': 'Visions of Distant Realms',
  'Vista del diablo': "Devil's Sight",
};

collectClasses();
collectNamedSections(
  'ES/OrigenesDePersonaje/EspeciesDePersonaje.md',
  '## Descripciones de las especies',
  'species',
  SPECIES_NAMES,
);
collectNamedSections(
  'ES/OrigenesDePersonaje/TrasfondosDePersonaje.md',
  '## Descripciones de trasfondos',
  'background',
  BACKGROUND_NAMES,
);
for (const file of [
  'ES/Dotes/DotesDeOrigen.md',
  'ES/Dotes/DotesGenerales.md',
  'ES/Dotes/DotesDeEstiloDeCombate.md',
  'ES/Dotes/DotesDeDonEpico.md',
]) {
  collectNamedSections(file, null, 'feat', FEAT_NAMES);
}
collectInvocations();
collectSpeciesFeatures();
collectVariantOptions();
collectItems();
collectResources();
collectEffects();

const entries = {};
for (const [table, rows] of packEntries()) {
  for (const row of rows) {
    const key = `${table}|${normalise(row.name)}`;
    const match = translated.get(key) ?? fallbackNames.get(key);
    if (match === undefined) continue;
    entries[`${table}/${row.key}`] = match;
  }
}
Object.assign(entries, direct);
const counts = new Map();
for (const entryKey of Object.keys(entries)) {
  const table = entryKey.slice(0, entryKey.indexOf('/'));
  counts.set(table, (counts.get(table) ?? 0) + 1);
}

if (packMode) {
  const translatedPack = applyTranslations(pack, entries);
  const packEs = copySpellMechanics(applySrdAutomation(translatedPack, 'es'), pack);
  writeFileSync(outFile, renderPack(outFile, packEs), 'utf8');
} else {
  const file = {
    format: 'ember-codex.translation',
    formatVersion: 1,
    source: 'srd-5.2.1',
    locale: 'es',
    // Required by CC-BY-4.0: the Spanish text is Wizards of the Coast's official
    // Spanish SRD 5.2.1. The Markdown conversion is by the dnd-srd-markdown-espanol
    // project; it supplied the bilingual index, not a different translation.
    attribution:
      'Spanish text: System Reference Document 5.2.1, (c) Wizards of the Coast LLC, ' +
      'CC-BY-4.0, official Spanish translation. Markdown conversion by ' +
      'github.com/alex3rq/dnd-srd-markdown-espanol (CC-BY-4.0).',
    entries: overlayEntries(entries),
  };
  writeFileSync(outFile, render(outFile, file), 'utf8');
}
console.log(`wrote ${outFile}`);
for (const [table, count] of counts) {
  console.log(`  ${table}: ${count} translated`);
}
for (const [table, total] of Object.entries(totals())) {
  console.log(`  ${table}: ${counts.get(table) ?? 0}/${total}`);
}
const missingSpells = (pack.spells ?? [])
  .filter((row) => {
    const key = `spell|${normalise(row.name)}`;
    return !translated.has(key) && !fallbackNames.has(key);
  })
  .map((row) => `${row.key} (${row.name})`);
if (missingSpells.length > 0) {
  console.log(`  unmatched spells: ${missingSpells.join(', ')}`);
}
const missingSpellStats = (pack.spells ?? [])
  .filter((spell) => {
    const entry = entries[`spell/${spell.key}`];
    return (
      entry !== undefined &&
      (entry.castingTime === undefined ||
        entry.spellRange === undefined ||
        entry.duration === undefined)
    );
  })
  .map((spell) => `${spell.key} (${spell.name})`);
if (missingSpellStats.length > 0) {
  console.log(`  spells missing a stat line: ${missingSpellStats.join(', ')}`);
}
const missingFeatures = [...allFeatures()]
  .filter((feature) => entries[`feature/${feature.key}`] === undefined)
  .map((feature) => `${feature.key} (${feature.name})`);
if (missingFeatures.length > 0) {
  console.log(`  unmatched features: ${missingFeatures.join(', ')}`);
}
const missingItems = (pack.items ?? [])
  .filter((item) => entries[`item/${item.key}`] === undefined)
  .map((item) => `${item.key} (${item.name})`);
if (missingItems.length > 0) {
  console.log(`  unmatched items: ${missingItems.join(', ')}`);
}
const missingItemDescriptions = (pack.items ?? [])
  .filter(
    (item) =>
      item.description &&
      item.description.trim() !== '' &&
      entries[`item/${item.key}`]?.description === undefined,
  )
  .map((item) => `${item.key} (${item.name})`);
if (missingItemDescriptions.length > 0) {
  console.log(`  unmatched item descriptions: ${missingItemDescriptions.join(', ')}`);
}

function* allFeatures() {
  function* walk(features) {
    for (const feature of features ?? []) {
      yield feature;
      yield* walk(feature.options);
    }
  }
  for (const species of pack.species ?? []) {
    for (const variant of species.variants ?? []) yield* walk(variant.features);
    yield* walk(species.features);
  }
  for (const background of pack.backgrounds ?? []) yield* walk(background.features);
  for (const cls of pack.classes ?? []) {
    yield* walk(cls.features);
    for (const subclass of cls.subclasses ?? []) yield* walk(subclass.features);
  }
  for (const feat of pack.feats ?? []) yield* walk(feat.features);
}

/** A `.ts` target becomes the bundled module; anything else is plain JSON. */
function render(path, file) {
  const json = JSON.stringify(file);
  if (!path.endsWith('.ts')) return `${JSON.stringify(file, null, 2)}\n`;
  return [
    '// AUTO-GENERATED by tools/build-srd-translation.mjs. Do not edit by hand.',
    '// Spanish SRD text: Wizards of the Coast LLC, CC-BY-4.0, official Spanish',
    '// translation. Bilingual index: github.com/alex3rq/dnd-srd-markdown-espanol',
    '// (CC-BY-4.0). Regenerate from a checkout of that repository.',
    '',
    `export const SRD_ES_TRANSLATION_JSON: string = ${JSON.stringify(json)};`,
    '',
  ].join('\n');
}

/** The overlay is table-shaped: a spell's stat columns are `casting_time` and
 *  `spell_range`, while the pack model calls them `castingTime`/`spellRange`. */
function overlayEntries(entries) {
  const overlay = {};
  for (const [key, entry] of Object.entries(entries)) {
    if (!key.startsWith('spell/')) {
      overlay[key] = entry;
      continue;
    }
    const mapped = { ...entry };
    if (mapped.castingTime !== undefined) {
      mapped.casting_time = mapped.castingTime;
      delete mapped.castingTime;
    }
    if (mapped.spellRange !== undefined) {
      mapped.spell_range = mapped.spellRange;
      delete mapped.spellRange;
    }
    overlay[key] = mapped;
  }
  return overlay;
}

/** The full Spanish edition: the English pack with the translated fields
 *  replaced, the same source key and slugs, and the edition recorded. */
function applyTranslations(source, entries) {
  const copy = JSON.parse(JSON.stringify(source));
  for (const [collection, table] of TRANSLATABLE_COLLECTIONS) {
    for (const row of copy[collection] ?? []) {
      applyRow(row, table, entries);
    }
  }
  for (const owner of [...(copy.classes ?? []), ...(copy.backgrounds ?? [])]) {
    for (const pack of owner.startingEquipment ?? []) {
      if (pack.name.startsWith('Package ')) {
        pack.name = `Paquete ${pack.name.slice('Package '.length)}`;
      }
    }
  }
  copy.source.name = 'Documento de referencia del sistema 5.2.1';
  copy.source.locale = 'es';
  copy.source.attribution =
    `${source.source.attribution ?? ''} Spanish translation: System Reference ` +
    'Document 5.2.1, (c) Wizards of the Coast LLC, CC-BY-4.0, official Spanish ' +
    'translation. Bilingual index: github.com/alex3rq/dnd-srd-markdown-espanol ' +
    '(CC-BY-4.0).';
  localizeMechanics(copy, source);
  return copy;
}

/** The mechanics travel from the English pack unchanged, so any name the model
 *  stores next to a mechanic is still English. Rename those from the Spanish
 *  feature that owns them, and translate the Metamagic options, whose names are
 *  data rather than prose in a document. */
function localizeMechanics(copy, source) {
  for (const metamagic of copy.metamagics ?? []) {
    const text = STRINGS.es.metamagics[metamagic.key];
    if (text === undefined) continue;
    metamagic.name = text[0];
    if (metamagic.effect !== undefined) metamagic.effect.note = text[1];
  }

  const collections = ['species', 'backgrounds', 'classes', 'feats'];
  for (const collection of collections) {
    pairRows(source[collection], copy[collection]);
  }

  const featureNames = new Map();
  collectFeatureNames(copy, featureNames);
  const owners = {
    rage: 'barbarian-rage',
    'action-surge': 'fighter-action-surge',
    'innate-sorcery': 'sorcerer-innate-sorcery',
  };
  for (const effect of copy.effects ?? []) {
    const owner = featureNames.get(owners[effect.key]);
    if (owner !== undefined) effect.name = owner;
  }
}

function pairRows(englishRows, translatedRows) {
  for (let i = 0; i < (englishRows ?? []).length; i++) {
    const english = englishRows[i];
    const translated = translatedRows?.[i];
    if (translated === undefined) continue;
    pairFeatureRows(english.features, translated.features);
    pairRows(english.variants, translated.variants);
    pairRows(english.subclasses, translated.subclasses);
  }
}

function pairFeatureRows(englishFeatures, translatedFeatures) {
  for (let i = 0; i < (englishFeatures ?? []).length; i++) {
    const english = englishFeatures[i];
    const translated = translatedFeatures?.[i];
    if (translated === undefined) continue;
    renameOwnedMechanics(translated, english);
    pairFeatureRows(english.options, translated.options);
  }
}

/** An effect or action is named after the feature that opens it, so when the two
 *  names still agree the Spanish feature name replaces both. A resource is the
 *  same: a feature that pools its uses prints the pool under its own name, but
 *  a pool with its own name (Font of Magic's Sorcery Points) keeps it. The
 *  action's step is the activation itself, so it follows the same rule. */
function renameOwnedMechanics(translated, english) {
  for (const field of ['effects', 'actions', 'resources']) {
    const translatedRows = translated[field] ?? [];
    const englishRows = english[field] ?? [];
    for (let i = 0; i < translatedRows.length; i++) {
      const row = translatedRows[i];
      if (englishRows[i] !== undefined && row.name === englishRows[i].name) {
        row.name = translated.name;
      }
    }
  }
  renameOwnedSteps(translated, english);
}

function renameOwnedSteps(translated, english) {
  for (let i = 0; i < (translated.actions ?? []).length; i++) {
    const translatedSteps = translated.actions[i].steps ?? [];
    const englishSteps = (english.actions ?? [])[i]?.steps ?? [];
    for (let j = 0; j < translatedSteps.length; j++) {
      const step = translatedSteps[j];
      const englishStep = englishSteps[j];
      if (
        englishStep !== undefined &&
        englishStep.name === english.name &&
        step.name === englishStep.name
      ) {
        step.name = translated.name;
      }
    }
  }
}

function collectFeatureNames(pack, names) {
  const walk = (features) => {
    for (const feature of features ?? []) {
      names.set(feature.key, feature.name);
      walk(feature.options);
    }
  };
  for (const cls of pack.classes ?? []) {
    walk(cls.features);
    for (const subclass of cls.subclasses ?? []) walk(subclass.features);
  }
  for (const species of pack.species ?? []) {
    walk(species.features);
    for (const variant of species.variants ?? []) walk(variant.features);
  }
  for (const background of pack.backgrounds ?? []) walk(background.features);
  for (const feat of pack.feats ?? []) walk(feat.features);
}

/** A spell's save, damage and damage-type rows are language-independent. The
 *  English pack is the parse of record; the Spanish edition keeps its own prose
 *  and takes those columns from it, so the two editions cannot drift apart. */
function copySpellMechanics(target, source) {
  const byKey = new Map((source.spells ?? []).map((spell) => [spell.key, spell]));
  for (const spell of target.spells ?? []) {
    const english = byKey.get(spell.key);
    if (english === undefined) continue;
    for (const field of ['save', 'damage', 'damageTypes']) {
      if (english[field] === undefined) delete spell[field];
      else spell[field] = JSON.parse(JSON.stringify(english[field]));
    }
  }
  return target;
}

function applyRow(row, table, entries) {
  const englishName = row.name;
  applyText(row, table, entries);
  for (const feature of row.features ?? []) applyFeature(feature, entries);
  for (const effect of row.effects ?? []) applyText(effect, 'effect', entries);
  if (table === 'spell') renameSpellEffects(row, englishName);
  if (table === 'species') {
    for (const variant of row.variants ?? []) applyRow(variant, 'species_variant', entries);
  }
  if (table === 'class') {
    for (const subclass of row.subclasses ?? []) applyRow(subclass, 'subclass', entries);
  }
}

/** A spell's effect is named after the spell, so it follows its translation. */
function renameSpellEffects(spell, englishName) {
  for (const effect of spell.effects ?? []) {
    if (effect.name === englishName) effect.name = spell.name;
  }
}

function applyFeature(feature, entries) {
  applyText(feature, 'feature', entries);
  for (const resource of feature.resources ?? []) {
    const translated = entries[`resource/${resource.key}`];
    if (translated?.name !== undefined) resource.name = translated.name;
  }
  for (const effect of feature.effects ?? []) applyText(effect, 'effect', entries);
  for (const option of feature.options ?? []) applyFeature(option, entries);
}

function applyText(row, table, entries) {
  const translated = entries[`${table}/${row.key}`];
  if (translated === undefined) return;
  if (translated.name !== undefined) row.name = translated.name;
  if (translated.description !== undefined) row.description = translated.description;
  if (translated.castingTime !== undefined) row.castingTime = translated.castingTime;
  if (translated.spellRange !== undefined) row.spellRange = translated.spellRange;
  if (translated.duration !== undefined) row.duration = translated.duration;
}

function renderPack(path, packEs) {
  const json = JSON.stringify(packEs);
  const header = [
    '// AUTO-GENERATED by tools/build-srd-translation.mjs --pack. Do not edit.',
    '// Spanish SRD text: Wizards of the Coast LLC, CC-BY-4.0, official Spanish',
    '// translation. Bilingual index: github.com/alex3rq/dnd-srd-markdown-espanol',
    '// (CC-BY-4.0). Same source key and slugs as srdPack.ts.',
    '',
  ].join('\n');
  if (!path.endsWith('.ts')) return `${JSON.stringify(packEs, null, 2)}\n`;
  return `${header}export const SRD_PACK_ES_JSON: string = ${JSON.stringify(json)};\n`;
}

function readPack() {
  const source = readFileSync(new URL('../shared/srd/srdPack.ts', import.meta.url), 'utf8');
  const quoted = /SRD_PACK_JSON[^=]*=\s*("(?:[^"\\]|\\.)*")/.exec(source);
  if (!quoted) throw new Error('SRD_PACK_JSON not found');
  return JSON.parse(JSON.parse(quoted[1]));
}

/** Every collection the pack stores as rows, with the key a translation uses. */
function* packEntries() {
  yield ['spell', pack.spells ?? []];
  yield ['item', pack.items ?? []];
}

function collectPerFile(esDir, enDir, table) {
  const dir = join(repo, esDir);
  let names;
  try {
    names = readdirSync(dir).filter((name) => name.endsWith('.md'));
  } catch {
    console.warn(`missing ${esDir}`);
    return;
  }
  for (const name of names) {
    const file = readFileSync(join(dir, name), 'utf8');
    const front = frontMatter(file);
    if (front === null) continue;
    const related = /related_en:\s*"\[\[([^\]|]+)/.exec(front.related);
    const esName = heading(file);
    if (related === null || esName === null) continue;

    const enPath = join(repo, 'EN', `${related[1]}.md`);
    let english;
    try {
      english = heading(readFileSync(enPath, 'utf8'));
    } catch {
      continue;
    }
    if (english === null) continue;

    const entry = { name: esName, description: description(file) };
    if (table === 'spell') {
      entry.castingTime = statLine(file, 'Tiempo de lanzamiento');
      entry.spellRange = statLine(file, 'Alcance');
      entry.duration = statLine(file, 'Duración');
    }
    translated.set(`${table}|${normalise(english)}`, entry);

    // The conversion paired "Confusión" with the 2024 name "Befuddlement"; the
    // app's row is still `confusion`. Its own file name is the old English name.
    const ownName = basename(name, '.md').replaceAll('_', ' ');
    const fallback = `${table}|${normalise(ownName)}`;
    if (!fallbackNames.has(fallback)) fallbackNames.set(fallback, entry);
  }
}

/** A spell's one-line stat, e.g. `**Alcance:** 45 m`. */
function statLine(file, label) {
  const match = new RegExp(`\\*\\*${label}:\\*\\*\\s*(.+)`).exec(file);
  return match === null ? undefined : match[1].trim();
}

/** How many rows each table holds, for the coverage report. */
function totals() {
  const featureCount = (features) => {
    let n = 0;
    for (const feature of features ?? []) {
      n++;
      n += featureCount(feature.options);
    }
    return n;
  };
  let features = 0;
  for (const species of pack.species ?? []) {
    features += featureCount(species.features);
    for (const variant of species.variants ?? []) features += featureCount(variant.features);
  }
  for (const background of pack.backgrounds ?? []) features += featureCount(background.features);
  for (const cls of pack.classes ?? []) {
    features += featureCount(cls.features);
    for (const subclass of cls.subclasses ?? []) features += featureCount(subclass.features);
  }
  for (const feat of pack.feats ?? []) features += featureCount(feat.features);
  let subclasses = 0;
  for (const cls of pack.classes ?? []) subclasses += cls.subclasses?.length ?? 0;
  return {
    spell: pack.spells?.length ?? 0,
    item: pack.items?.length ?? 0,
    species: pack.species?.length ?? 0,
    background: pack.backgrounds?.length ?? 0,
    feat: pack.feats?.length ?? 0,
    invocation: pack.invocations?.length ?? 0,
    class: pack.classes?.length ?? 0,
    subclass: subclasses,
    feature: features,
  };
}

function record(table, key, entry) {
  if (key === undefined || key === '') return;
  direct[`${table}/${key}`] = entry;
}

/** Class and subclass names come from each file's heading; features pair by
 *  level, because every Spanish class file has the same number of features per
 *  level as the pack. A level with several features is disambiguated by the
 *  Spanish name -> English name table below. */
function collectClasses() {
  const dir = join(repo, 'ES/Clases');
  for (const name of readdirSync(dir).filter((n) => n.endsWith('.md') && !n.includes('Index'))) {
    const file = readFileSync(join(dir, name), 'utf8');
    const aliases = aliasesOf(file);
    const cls = pack.classes.find((candidate) => aliases.includes(candidate.name));
    if (!cls) {
      console.warn(`unpaired class file: ${name}`);
      continue;
    }
    const lines = file.split(/\r?\n/);
    const title = lines.find((line) => /^#\s+/.test(line));
    record('class', cls.key, {
      name: title === undefined ? cls.name : title.replace(/^#\s+/, '').trim(),
    });

    const classStart = lines.findIndex((line) => /^##\s+Rasgos de clase/i.test(line));
    const subStart = lines.findIndex((line) => /^##\s+Subclase/i.test(line));
    if (classStart !== -1) {
      const end = subStart > classStart ? subStart : lines.length;
      pairFeatures(cls, lines, classStart, end);
    }
    const subclass = cls.subclasses?.[0];
    if (subStart !== -1 && subclass !== undefined) {
      const heading = lines[subStart].replace(/^##\s+/, '');
      const colon = heading.lastIndexOf(':');
      const subName = colon === -1 ? heading : heading.slice(colon + 1).trim();
      record('subclass', subclass.key, { name: subName });
      let end = lines.length;
      for (let i = subStart + 1; i < lines.length; i++) {
        if (/^##\s+/.test(lines[i])) {
          end = i;
          break;
        }
      }
      pairFeatures(subclass, lines, subStart, end);
    }
  }
}

function pairFeatures(owner, lines, from, to) {
  for (const section of sectionsOf(lines, from, to)) {
    const match = /^Nivel (\d+):\s*(.+)$/.exec(section.text);
    if (!match) continue;
    const level = Number(match[1]);
    const esName = match[2].trim();
    const candidates = (owner.features ?? []).filter((feature) => feature.level === level);
    let feature;
    if (candidates.length === 1) {
      feature = candidates[0];
    } else {
      const english = FEATURE_NAMES[esName];
      feature = candidates.find(
        (candidate) => english !== undefined && normalise(candidate.name) === normalise(english),
      );
    }
    if (feature === undefined) {
      console.warn(`unpaired feature: ${owner.key ?? owner.name} level ${level}: ${esName}`);
      continue;
    }
    record('feature', feature.key, { name: esName, description: section.body });
  }
}

/** Depth-3 headings between two line indexes, with the body of each. */
function sectionsOf(lines, from, to) {
  const sections = [];
  for (let i = from; i < to; i++) {
    const heading = /^###\s+(.+)$/.exec(lines[i]);
    if (heading === null) continue;
    let end = i + 1;
    while (end < to && !/^#{1,3}\s/.test(lines[end])) end++;
    sections.push({
      text: heading[1].trim(),
      body: plainText(lines.slice(i + 1, end).join('\n')),
    });
    i = end - 1;
  }
  return sections;
}

/** A document whose `## Name` headings are the entries, paired by name. */
function collectNamedSections(relPath, startHeading, table, names) {
  let lines;
  try {
    lines = readFileSync(join(repo, relPath), 'utf8').split(/\r?\n/);
  } catch {
    console.warn(`missing ${relPath}`);
    return;
  }
  const rows = collectionFor(table);
  const start = startHeading === null ? -1 : lines.findIndex((line) => line.startsWith(startHeading));
  for (let i = start + 1; i < lines.length; i++) {
    const heading = /^##\s+(.+)$/.exec(lines[i]);
    if (heading === null) continue;
    let end = i + 1;
    while (end < lines.length && !/^##\s/.test(lines[end])) end++;
    const esName = heading[1].trim();
    const english = names[esName];
    const row =
      english === undefined
        ? undefined
        : rows.find((entry) => normalise(entry.name) === normalise(english));
    if (row !== undefined) {
      record(table, row.key, {
        name: esName,
        description: plainText(lines.slice(i + 1, end).join('\n')),
      });
    }
    i = end - 1;
  }
}

function collectionFor(table) {
  if (table === 'species') return pack.species ?? [];
  if (table === 'background') return pack.backgrounds ?? [];
  if (table === 'feat') return pack.feats ?? [];
  return [];
}

/** The invocation list lives in the Warlock file; the conversion's heading
 *  depths there are unreliable, so every heading in the section is one. */
function collectInvocations() {
  let lines;
  try {
    lines = readFileSync(join(repo, 'ES/Clases/Brujo.md'), 'utf8').split(/\r?\n/);
  } catch {
    return;
  }
  const start = lines.findIndex((line) => /^##\s+Opciones de invocación sobrenatural/i.test(line));
  if (start === -1) return;
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    if (/^##\s+/.test(lines[i])) {
      end = i;
      break;
    }
  }
  for (let i = start + 1; i < end; i++) {
    const heading = /^#{3,6}\s+(.+)$/.exec(lines[i]);
    if (heading === null) continue;
    let stop = i + 1;
    while (stop < end && !/^#{3,6}\s+/.test(lines[stop])) stop++;
    const esName = heading[1].trim();
    const english = INVOCATION_NAMES[esName];
    const invocation =
      english === undefined
        ? undefined
        : (pack.invocations ?? []).find(
            (entry) => normalise(entry.name) === normalise(english),
          );
    if (invocation !== undefined) {
      record('invocation', invocation.key, {
        name: esName,
        description: plainText(lines.slice(i + 1, stop).join('\n')),
      });
    } else {
      console.warn(`unpaired invocation: ${esName}`);
    }
    i = stop - 1;
  }
}

/** Species trait labels -> the pack feature they are. The traits are plain
 *  paragraphs in the conversion, not headings, so the label is the key. */
function speciesTraits() {
  return {
  dragonborn: {
    'Linaje dracónico': 'Draconic Ancestry',
    'Visión en la oscuridad': 'Darkvision',
    'Vuelo dracónico': 'Draconic Flight',
  },
  elf: {
    'Linaje élfico': 'Elven Lineage',
    'Linaje feérico': 'Fey Ancestry',
    'Sentidos agudos': 'Keen Senses',
    Trance: 'Trance',
    'Visión en la oscuridad': 'Darkvision',
  },
  dwarf: {
    'Afinidad con la piedra': 'Stonecunning',
    'Aguante enano': 'Dwarven Toughness',
    'Resistencia enana': 'Dwarven Resilience',
    'Visión en la oscuridad': 'Darkvision',
  },
  gnome: {
    'Astucia gnoma': 'Gnomish Cunning',
    'Linaje gnomo': 'Gnomish Lineage',
    'Visión en la oscuridad': 'Darkvision',
  },
  goliath: {
    'Constitución poderosa': 'Powerful Build',
    'Forma grande': 'Large Form',
    'Linaje gigante': 'Giant Ancestry',
  },
  human: {
    Diestro: 'Skillful',
    Ingenioso: 'Resourceful',
    Versátil: 'Versatile',
  },
  halfling: {
    'Agilidad de mediano': 'Halfling Nimbleness',
    Fortuna: 'Luck',
    'Sigiloso por naturaleza': 'Naturally Stealthy',
    Valiente: 'Brave',
  },
  orc: {
    'Aguante incansable': 'Relentless Endurance',
    'Descarga de adrenalina': 'Adrenaline Rush',
    'Visión en la oscuridad': 'Darkvision',
  },
  tiefling: {
    'Legado infernal': 'Fiendish Legacy',
    'Presencia sobrenatural': 'Otherworldly Presence',
    'Visión en la oscuridad': 'Darkvision',
  },
  };
}

/** Species variant names, built from the Spanish tables. */
function variantNames() {
  return {
  'draconic-ancestor-black': 'Ancestro dracónico: negro',
  'draconic-ancestor-blue': 'Ancestro dracónico: azul',
  'draconic-ancestor-brass': 'Ancestro dracónico: oropel',
  'draconic-ancestor-bronze': 'Ancestro dracónico: bronce',
  'draconic-ancestor-copper': 'Ancestro dracónico: cobre',
  'draconic-ancestor-gold': 'Ancestro dracónico: oro',
  'draconic-ancestor-green': 'Ancestro dracónico: verde',
  'draconic-ancestor-red': 'Ancestro dracónico: rojo',
  'draconic-ancestor-silver': 'Ancestro dracónico: plata',
  'draconic-ancestor-white': 'Ancestro dracónico: blanco',
  'elven-lineage-drow': 'Linaje élfico: drow',
  'elven-lineage-high-elf': 'Linaje élfico: alto elfo',
  'elven-lineage-wood-elf': 'Linaje élfico: elfo de los bosques',
  'gnomish-lineage-forest-gnome': 'Linaje gnomo: gnomo de los bosques',
  'gnomish-lineage-rock-gnome': 'Linaje gnomo: gnomo de las rocas',
  'giant-ancestry-clouds-jaunt': 'Linaje gigante: excursión de las nubes',
  'giant-ancestry-fires-burn': 'Linaje gigante: abrasión del fuego',
  'giant-ancestry-frosts-chill': 'Linaje gigante: frío de la escarcha',
  'giant-ancestry-hills-tumble': 'Linaje gigante: caída de las colinas',
  'giant-ancestry-stones-endurance': 'Linaje gigante: resistencia de la piedra',
  'giant-ancestry-storms-thunder': 'Linaje gigante: trueno de la tormenta',
  'fiendish-legacy-abyssal': 'Legado infernal: abisal',
  'fiendish-legacy-chthonic': 'Legado infernal: ctónico',
  'fiendish-legacy-infernal': 'Legado infernal: infernal',
  };
}

function damageNames() {
  return {
  Acid: 'ácido',
  Cold: 'frío',
  Fire: 'fuego',
  Lightning: 'relámpago',
  Poison: 'veneno',
  Necrotic: 'necrótico',
  };
}

function spellNames() {
  return {
  'Dancing Lights': 'luces danzantes',
  'Faerie Fire': 'fuego feérico',
  Darkness: 'oscuridad',
  'Detect Magic': 'detectar magia',
  'Misty Step': 'paso brumoso',
  Druidcraft: 'saber druídico',
  Longstrider: 'zancada prodigiosa',
  'Pass without Trace': 'pasar sin rastro',
  'Minor Illusion': 'ilusión menor',
  Mending: 'reparar',
  'Poison Spray': 'rociada venenosa',
  'Ray of Sickness': 'rayo nauseabundo',
  'Hold Person': 'inmovilizar persona',
  'Chill Touch': 'toque helado',
  'False Life': 'falsa vida',
  'Ray of Enfeeblement': 'rayo debilitador',
  'Fire Bolt': 'descarga de fuego',
  'Hellish Rebuke': 'reprensión infernal',
  };
}

function breathText() {
  return (
  'Cuando lleves a cabo la acción de atacar en tu turno, puedes sustituir uno de tus ' +
  'ataques por una exhalación de energía mágica en un cono de 4,5 m o en una línea de 9 m ' +
  'de largo y 1,5 m de ancho (elige la forma cada vez). Todas las criaturas situadas en ' +
  'esa zona deberán hacer una tirada de salvación de Destreza (CD 8 más tu modificador por ' +
  'Constitución y tu bonificador por competencia). Si la fallan, sufrirán 1d10 de daño del ' +
  'tipo determinado por tu linaje dracónico. Si la superan, sufrirán la mitad de ese daño. ' +
  'El daño aumenta en 1d10 cuando alcanzas los niveles 5 (2d10), 11 (3d10) y 17 (4d10). ' +
  'Puedes utilizar este ataque de aliento una cantidad de veces igual a tu bonificador por ' +
  'competencia y recuperas todos los usos tras finalizar un descanso largo.'
  );
}

/** The variant-level options: lineage spells, ancestries, orders. Their text is
 *  formulaic or sits in the species table, so it is generated from the key. */
function collectVariantOptions() {
  for (const species of pack.species ?? []) {
    for (const variant of species.variants ?? []) {
      const name = variantNames()[variant.key];
      if (name !== undefined) record('species_variant', variant.key, { name });
      for (const feature of variant.features ?? []) recordOption(feature);
    }
    for (const feature of species.features ?? []) {
      for (const option of feature.options ?? []) recordOption(option);
    }
  }
  for (const cls of pack.classes ?? []) {
    for (const feature of cls.features ?? []) {
      for (const option of feature.options ?? []) recordOption(option);
    }
  }
  for (const cls of pack.classes ?? []) {
    for (const subclass of cls.subclasses ?? []) {
      for (const feature of subclass.features ?? []) {
        for (const option of feature.options ?? []) recordOption(option);
      }
    }
  }
}

/** Equipment names from the Spanish tables and the official Spanish PDF's
 *  tool, instrument and focus entries. The pack key is stable, so a renamed
 *  English row cannot move a translation to the wrong item. */
function itemNames() {
  return {
    acid: 'Ácido',
    'alchemists-fire': 'Fuego de alquimista',
    'alchemists-supplies': 'Suministros de alquimista',
    amulet: 'Amuleto',
    antitoxin: 'Antitoxina',
    arrows: 'Flechas',
    backpack: 'Mochila',
    bagpipes: 'Gaita',
    'ball-bearings': 'Bolas de metal',
    barrel: 'Barril',
    basket: 'Cesta',
    battleaxe: 'Hacha de guerra',
    bedroll: 'Petate',
    bell: 'Campana',
    blanket: 'Manta',
    'block-and-tackle': 'Polipasto',
    blowgun: 'Cerbatana',
    bolts: 'Virotes',
    book: 'Libro',
    'bottle-glass': 'Botella de cristal',
    breastplate: 'Coraza',
    'brewers-supplies': 'Suministros de cervecero',
    bucket: 'Cubo',
    'bullets-firearm': 'Balas de arma de fuego',
    'bullets-sling': 'Proyectiles de honda',
    'burglars-pack': 'Paquete de ladrón',
    'calligraphers-supplies': 'Suministros de calígrafo',
    caltrops: 'Abrojos',
    candle: 'Vela',
    'carpenters-tools': 'Herramientas de carpintero',
    'cartographer-tools': 'Herramientas de cartógrafo',
    'case-crossbow-bolt': 'Estuche para virotes de ballesta',
    'case-map-or-scroll': 'Estuche para mapas o pergaminos',
    chain: 'Cadena',
    'chain-mail': 'Cota de malla',
    'chain-shirt': 'Camisa de malla',
    chest: 'Cofre',
    'climbers-kit': 'Útiles de escalada',
    'clothes-fine': 'Ropas de calidad',
    'clothes-travelers': 'Ropas de viaje',
    club: 'Garrote',
    'cobblers-tools': 'Herramientas de zapatero',
    'component-pouch': 'Saquito de componentes',
    'cooks-utensils': 'Útiles de cocinero',
    costume: 'Disfraz',
    crowbar: 'Palanqueta',
    crystal: 'Cristal',
    dagger: 'Daga',
    dart: 'Dardo',
    dice: 'Dados',
    'diplomat-pack': 'Paquete de diplomático',
    'disguise-kit': 'Útiles para disfrazarse',
    dragonchess: 'Ajedrez dragón',
    drum: 'Tambor',
    dulcimer: 'Dulcémele',
    'dungeoneer-pack': 'Paquete de explorador de mazmorras',
    emblem: 'Emblema',
    'entertainers-pack': 'Paquete de artista',
    'explorers-pack': 'Paquete de explorador',
    flail: 'Mangual',
    flask: 'Frasco',
    flute: 'Flauta',
    'forgery-kit': 'Útiles para falsificar',
    glaive: 'Guja',
    'glassblowers-tools': 'Herramientas de soplador de vidrio',
    'grappling-hook': 'Garfio de escalada',
    greataxe: 'Hacha a dos manos',
    greatclub: 'Garrote grande',
    greatsword: 'Espadón',
    halberd: 'Alabarda',
    'half-plate-armor': 'Media armadura',
    'hand-crossbow': 'Ballesta de mano',
    handaxe: 'Hacha de mano',
    'healers-kit': 'Útiles de sanador',
    'heavy-crossbow': 'Ballesta pesada',
    'herbalism-kit': 'Útiles de herborista',
    'hide-armor': 'Armadura de pieles',
    'holy-water': 'Agua bendita',
    horn: 'Cuerno',
    'hunting-trap': 'Trampa para cazar',
    ink: 'Tinta',
    'ink-pen': 'Pluma',
    javelin: 'Jabalina',
    'jewelers-tools': 'Herramientas de joyero',
    jug: 'Jarro',
    ladder: 'Escalera',
    lamp: 'Lámpara',
    lance: 'Lanza de caballería',
    'lantern-bullseye': 'Linterna de ojo de buey',
    'lantern-hooded': 'Linterna sorda',
    'leather-armor': 'Armadura de cuero',
    'leatherworkers-tools': 'Herramientas de curtidor',
    'light-crossbow': 'Ballesta ligera',
    'light-hammer': 'Martillo ligero',
    lock: 'Cerradura',
    longbow: 'Arco largo',
    longsword: 'Espada larga',
    lute: 'Laúd',
    lyre: 'Lira',
    mace: 'Maza',
    'magnifying-glass': 'Lupa',
    manacles: 'Esposas',
    map: 'Mapa',
    'masons-tools': 'Herramientas de albañil',
    maul: 'Maza a dos manos',
    mirror: 'Espejo',
    morningstar: 'Lucero del alba',
    musket: 'Mosquete',
    'navigators-tools': 'Herramientas de navegante',
    needles: 'Agujas',
    net: 'Red',
    oil: 'Aceite',
    orb: 'Orbe',
    'padded-armor': 'Armadura acolchada',
    'painters-supplies': 'Suministros de pintor',
    'pan-flute': 'Flauta de pan',
    paper: 'Papel',
    parchment: 'Pergamino',
    perfume: 'Perfume',
    pike: 'Pica',
    pistol: 'Pistola',
    'plate-armor': 'Armadura de placas',
    'playing-cards': 'Naipes',
    'poison-basic': 'Veneno básico',
    'poisoners-kit': 'Útiles de envenenador',
    pole: 'Vara',
    'pot-iron': 'Olla de hierro',
    'potion-of-healing': 'Poción de curación',
    'potters-tools': 'Herramientas de alfarero',
    pouch: 'Bolsa',
    'priests-pack': 'Paquete de sacerdote',
    quarterstaff: 'Bastón',
    quiver: 'Aljaba',
    'ram-portable': 'Ariete portátil',
    rapier: 'Estoque',
    rations: 'Raciones',
    reliquary: 'Relicario',
    'ring-mail': 'Cota guarnecida',
    robe: 'Túnica',
    rod: 'Vara',
    rope: 'Cuerda',
    sack: 'Saco',
    'scale-mail': 'Cota de escamas',
    'scholars-pack': 'Paquete de erudito',
    scimitar: 'Cimitarra',
    shawm: 'Chirimía',
    shield: 'Escudo',
    shortbow: 'Arco corto',
    shortsword: 'Espada corta',
    shovel: 'Pala',
    sickle: 'Hoz',
    'signal-whistle': 'Silbato de supervivencia',
    sling: 'Honda',
    'smiths-tools': 'Herramientas de herrero',
    spear: 'Lanza',
    'spell-scroll-cantrip': 'Pergamino de conjuro (truco)',
    'spell-scroll-level-1': 'Pergamino de conjuro (nivel 1)',
    spellbook: 'Libro de conjuros',
    'spikes-iron': 'Puntas de hierro',
    'splint-armor': 'Armadura de bandas',
    'sprig-of-mistletoe': 'Rama de muérdago',
    spyglass: 'Catalejo',
    staff: 'Bastón',
    string: 'Cordel',
    'studded-leather-armor': 'Armadura de cuero tachonado',
    tent: 'Tienda',
    'thieves-tools': 'Herramientas de ladrón',
    'three-dragon-ante': 'Apuesta de los tres dragones',
    tinderbox: 'Yesquero',
    'tinkers-tools': 'Herramientas de manitas',
    torch: 'Antorcha',
    trident: 'Tridente',
    vial: 'Vial',
    viol: 'Viola',
    wand: 'Varita',
    'war-pick': 'Pico de guerra',
    warhammer: 'Martillo de guerra',
    waterskin: 'Cantimplora',
    'weavers-tools': 'Herramientas de tejedor',
    whip: 'Látigo',
    'woodcarvers-tools': 'Herramientas de ebanista',
    'yew-wand': 'Varita de tejo',
  };
}

/** The gear chapter is the one place the conversion keeps the descriptions:
 *  one `## Nombre (precio)` section per item. It sits around one table, which is
 *  skipped so the first item's body is its prose, not the table. */
function collectItems() {
  const sections = gearSections();
  for (const item of pack.items ?? []) {
    const name = itemNames()[item.key];
    if (name === undefined) continue;
    const entry = { name };
    if (item.description && item.description.trim() !== '') {
      const description = itemDescription(item.key, name, sections);
      if (description !== undefined) entry.description = description;
    }
    record('item', item.key, entry);
  }
}

function itemDescription(key, name, sections) {
  if (key === 'spellbook') {
    return officialSpellbookText();
  }
  if (key === 'amulet' || key === 'emblem' || key === 'reliquary') {
    return sections.get('Símbolo sagrado');
  }
  const exact = sections.get(name);
  if (exact !== undefined) return exact;
  return sections.get(name.replace(/\s*\([^)]*\)\s*$/, ''));
}

function gearSections() {
  const file = readFileSync(join(repo, 'ES/Equipo/EquipoDeAventureros.md'), 'utf8');
  const sections = new Map();
  let current = null;
  let body = [];
  for (const line of file.split(/\r?\n/)) {
    const heading = /^##\s+(.+)$/.exec(line);
    if (heading !== null) {
      if (current !== null) sections.set(current, plainText(body.join('\n')));
      current = heading[1].replace(/\s*\([^)]*\)\s*$/, '').trim();
      body = [];
      continue;
    }
    if (current === null) continue;
    if (line.trim() === 'Equipo de aventureros') continue;
    if (line.trim().startsWith('|')) continue;
    body.push(line);
  }
  if (current !== null) sections.set(current, plainText(body.join('\n')));
  return sections;
}

/** The wizard's own official text, used because the equipment chapter has no
 *  spellbook entry and the pack's sentence has no Spanish counterpart. */
function officialSpellbookText() {
  const file = readFileSync(join(repo, 'ES/Clases/Mago.md'), 'utf8');
  const match = /^Libro de conjuros\.\s+(.+)$/m.exec(file);
  return match === null ? undefined : plainText(match[1]);
}

/** Resource names are not the same as the feature that opens them: the Monk's
 *  Focus Points pool hangs off "Monk's Focus", and the Sorcerer's points off
 *  "Font of Magic". */
function collectResources() {
  for (const feature of allFeatures()) {
    for (const resource of feature.resources ?? []) {
      const name = resourceNames()[resource.key];
      if (name !== undefined) record('resource', resource.key, { name });
    }
  }
}

function resourceNames() {
  return {
    rage: 'Furia',
    'bardic-inspiration': 'Inspiración bárdica',
    'channel-divinity': 'Canalizar divinidad',
    'wild-shape': 'Forma salvaje',
    'second-wind': 'Tomar aliento',
    'action-surge': 'Acción súbita',
    'focus-points': 'Puntos de concentración',
    'lay-on-hands': 'Imponer las manos',
    'sorcery-points': 'Puntos de hechicería',
  };
}

/** The one effect the bundled pack carries: the Wood Elf speed increase. */
function collectEffects() {
  for (const feature of allFeatures()) {
    for (const effect of feature.effects ?? []) {
      if (effect.key === 'elven-lineage-wood-elf-wood-elf-speed-increase-speed') {
        record('effect', effect.key, {
          name: 'Elfo de los bosques: aumento de velocidad (Velocidad)',
        });
      }
    }
  }
}

function recordOption(feature) {
  const entry = optionTranslation(feature);
  if (entry !== undefined) record('feature', feature.key, entry);
}

function optionTranslation(feature) {
  const named = /^(Breath Weapon|Damage Resistance): (.+)$/.exec(feature.name);
  if (named !== null && damageNames()[named[2]] !== undefined) {
    const type = damageNames()[named[2]];
    if (named[1] === 'Breath Weapon') {
      return { name: `Ataque de aliento: ${type}`, description: breathText() };
    }
    return { name: `Resistencia al daño: ${type}`, description: `Tienes resistencia al daño de ${type}.` };
  }
  if (feature.name.startsWith('Darkvision')) {
    const feet = Number(/\((\d+) ft\.\)/.exec(feature.name)?.[1] ?? 60);
    const metres = Math.round(feet * 0.3);
    return {
      name: `Visión en la oscuridad (${metres} m)`,
      description: `Tienes visión en la oscuridad hasta ${metres} m.`,
    };
  }
  const spell = spellNames()[feature.name];
  if (spell !== undefined) {
    const cantrip = /cantrip/i.test(feature.description ?? '');
    return {
      name: spell.charAt(0).toUpperCase() + spell.slice(1),
      description: cantrip ? `Conoces el truco ${spell}.` : `Conoces el conjuro ${spell}.`,
    };
  }
  if (feature.key.endsWith('high-elf-cantrip-versatility')) {
    return {
      name: 'Alto elfo: versatilidad de trucos',
      description:
        'Conoces el truco prestidigitación. Tras finalizar un descanso largo, puedes ' +
        'sustituir ese truco por otro truco diferente de la lista de conjuros de mago.',
    };
  }
  if (feature.key.endsWith('wood-elf-speed-increase')) {
    return { name: 'Elfo de los bosques: aumento de velocidad', description: 'Tu velocidad aumenta a 10,5 m.' };
  }
  if (feature.name.startsWith('Gnomish Lineage')) {
    if (feature.name.includes('Forest')) {
      return {
        name: 'Linaje gnomo: gnomo de los bosques',
        description:
          'Conoces el truco ilusión menor. Además, siempre tienes el conjuro hablar con los ' +
          'animales preparado.',
      };
    }
    return {
      name: 'Linaje gnomo: gnomo de las rocas',
      description:
        'Conoces los trucos prestidigitación y reparar. Además, puedes pasar 10 minutos ' +
        'lanzando prestidigitación para crear un dispositivo mecánico Diminuto.',
    };
  }
  if (feature.name.startsWith('Giant Ancestry')) {
    const ancestry = feature.name.slice('Giant Ancestry: '.length);
    const texts = {
      "Cloud's Jaunt":
        'Como acción adicional, te teletransportas mágicamente hasta 9 m a un espacio sin ocupar que puedas ver.',
      "Fire's Burn": 'Cuando aciertes a un objetivo y le causes daño, también puedes causarle 1d10 de daño de fuego.',
      "Frost's Chill":
        'Cuando aciertes a un objetivo y le causes daño, también puedes causarle 1d6 de daño de frío y reducir su velocidad en 3 m.',
      "Hill's Tumble":
        'Cuando aciertes a una criatura Grande o más pequeña y le causes daño, también puedes infligirle el estado de derribada.',
      "Stone's Endurance":
        'Cuando recibas daño, puedes usar una reacción para tirar 1d12 y reducir el daño en ese total más tu modificador por Constitución.',
      "Storm's Thunder":
        'Cuando una criatura a 18 m o menos te cause daño, puedes usar una reacción para infligirle 1d8 de daño de trueno.',
    };
    const description = texts[ancestry];
    return description === undefined ? undefined : { name: `Linaje gigante: ${ancestry.toLowerCase()}`, description };
  }
  if (feature.name === 'Protector') {
    return {
      name: 'Protector',
      description:
        'Te has entrenado para el combate y ganas competencia con armas marciales y entrenamiento con armaduras pesadas.',
    };
  }
  if (feature.name === 'Thaumaturge') {
    return {
      name: 'Taumaturgo',
      description:
        'Conoces un truco adicional de la lista de conjuros de clérigo. Además, tu conexión ' +
        'mística con lo divino te proporciona un bonificador a tus pruebas de Inteligencia ' +
        '(Conocimiento arcano y Religión).',
    };
  }
  if (feature.name === 'Warden') {
    return {
      name: 'Guardián',
      description:
        'Te has entrenado para el combate y ganas competencia con armas marciales y entrenamiento con armaduras medias.',
    };
  }
  if (feature.name === 'Magician') {
    return {
      name: 'Mago de la naturaleza',
      description:
        'Puedes convertir los usos de Forma salvaje en un espacio de conjuro (no requiere acción). Cada uso aporta 2 niveles de conjuro.',
    };
  }
  return undefined;
}

/** Species traits are plain labelled paragraphs inside the species description. */
function collectSpeciesFeatures() {
  let lines;
  try {
    lines = readFileSync(
      join(repo, 'ES/OrigenesDePersonaje/EspeciesDePersonaje.md'),
      'utf8',
    ).split(/\r?\n/);
  } catch {
    console.warn('missing species file');
    return;
  }
  const start = lines.findIndex((line) => /^##\s+Descripciones de las especies/i.test(line));
  const sections = [];
  let current = null;
  for (let i = start + 1; i < lines.length; i++) {
    const heading = /^##\s+(.+)$/.exec(lines[i]);
    if (heading !== null) {
      current = { name: heading[1].trim(), lines: [] };
      sections.push(current);
      continue;
    }
    if (current !== null) current.lines.push(lines[i]);
  }
  for (const section of sections) {
    const english = SPECIES_NAMES[section.name];
    const species =
      english === undefined
        ? undefined
        : (pack.species ?? []).find((entry) => normalise(entry.name) === normalise(english));
    if (species === undefined) continue;
    const traits = speciesTraits()[species.key];
    if (traits === undefined) continue;
    const labels = Object.keys(traits);
    for (let i = 0; i < section.lines.length; i++) {
      const label = labels.find((key) => section.lines[i].startsWith(`${key}.`));
      if (label === undefined) continue;
      const body = [section.lines[i].slice(label.length + 1).trim()];
      let stop = i + 1;
      while (stop < section.lines.length) {
        if (/^#{2,3}\s/.test(section.lines[stop])) break;
        if (labels.some((key) => section.lines[stop].startsWith(`${key}.`))) break;
        body.push(section.lines[stop]);
        stop++;
      }
      const target = traits[label];
      const feature = (species.features ?? []).find(
        (candidate) =>
          normalise(candidate.name) === normalise(target) ||
          (target === 'Darkvision' && candidate.name.startsWith('Darkvision')),
      );
      if (feature === undefined) {
        console.warn(`species ${species.key}: no feature for trait ${label}`);
      } else {
        record('feature', feature.key, {
          name: label,
          description: plainText(body.join('\n')),
        });
      }
      i = stop - 1;
    }
  }
}

function aliasesOf(file) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(file);
  if (match === null) return [];
  const aliases = /aliases:\s*\[([^\]]*)\]/.exec(match[1]);
  if (aliases === null) return [];
  return aliases[1]
    .split(',')
    .map((value) => value.trim().replace(/^"|"$/g, ''));
}

function frontMatter(file) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(file);
  if (!match) return null;
  return { all: match[1], related: match[1] };
}

function heading(file) {
  const match = /^#{1,3}\s+(.+)$/m.exec(file);
  return match === null ? null : match[1].trim();
}

/** The prose after the stat block, with markdown reduced to the plain text the
 *  app stores. The stat block fields are already separate pack columns. */
function description(file) {
  const body = file.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '');
  const lines = body.split(/\r?\n/);
  const kept = [];
  let started = false;
  for (const line of lines) {
    const text = line.trim();
    if (!started) {
      if (/^#{1,3}\s/.test(text)) started = true;
      continue;
    }
    if (text === '') {
      kept.push('');
      continue;
    }
    if (/^\*\*[^*]+:\*\*/.test(text)) continue;
    if (/^[*-]\s+.*nivel \d+/.test(text)) continue;
    if (/^\*[^*]+\*$/.test(text) && /nivel \d+/.test(text)) continue;
    kept.push(text);
  }
  return plainText(kept.join('\n'));
}

function plainText(text) {
  const cleaned = text
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2')
    .replace(/\[\[([^\]]+)\]\]/g, (_all, target) => basename(String(target)))
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/(^|\s)[*_]([^*_]+)[*_](\s|$)/g, '$1$2$3')
    // A separator row goes with its own line break. Matching the row alone
    // leaves a blank line inside the table, and letting the trailing whitespace
    // run into the next line glues the header onto the first data row.
    .replace(/^[ \t]*\|(?:[ \t]*:?-+:?[ \t]*\|)+[ \t]*\n?/gm, '')
    // The rows keep their pipes, the way the English edition prints its tables.
    // The app renders the block as prose, so `a | b` reads and `a: b` did not.
    .replace(/^[ \t]*\|(.+)\|[ \t]*$/gm, (_all, row) => String(row).trim())
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return cleaned;
}

function normalise(value) {
  return value
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}
