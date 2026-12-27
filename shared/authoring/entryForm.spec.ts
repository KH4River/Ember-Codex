import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createDatabaseApi } from '../api/createDatabaseApi';
import type { DatabaseApi } from '../api/DatabaseApi';
import { runMigrations } from '../db/migrate';
import { MIGRATIONS } from '../db/migrations.generated';
import { ES } from '../i18n/es';
import { translate, type MessageRef } from '../i18n/messages';
import type { ContentKind } from '../models/Authoring';
import type { PackClass, PackFeat, PackItem, PackSpell } from '../models/ContentPack';
import { defaultTranslate as t } from '../packs/diagnostics';
import { importPack } from '../packs/importPack';
import { NodeSqlitePort } from '../testing/node-sqlite.port';
import { packFixture, SRD_SQL } from '../testing/pack-fixture';
import {
  contentGroups,
  createContentStore,
  emptyText,
  isEditable,
  openedPreview,
} from './contentStore';
import { contextMaker } from './context';
import {
  canStartFrom,
  createEntryForm,
  entryBody,
  fixedPack,
  formTitle,
  hasUnsaved,
  packOptions,
  type EntryForm,
  type EntryStart,
} from './entryForm';
import { entryPreview } from './preview';
import {
  menuGroups,
  narrowText,
  openedRows,
  pathAround,
  searchOptions,
  type FormBody,
  type FormRow,
} from './form';

const locale = () => 'en' as const;

describe('writing an entry', () => {
  let port: NodeSqlitePort;
  let api: DatabaseApi;

  beforeEach(async () => {
    port = new NodeSqlitePort();
    await port.open();
    await runMigrations(port, MIGRATIONS);
    await port.exec(SRD_SQL);
    await importPack(port, packFixture);
    api = createDatabaseApi(() => Promise.resolve(port));
  });

  afterEach(() => port.close());

  async function openForm(kind: ContentKind, start: EntryStart = { mode: 'new' }) {
    const form = createEntryForm(api, kind, start, locale, t);
    await form.open();
    return form;
  }

  function bodyOf(form: EntryForm): FormBody {
    const { kind, draft, options } = form.state();
    return entryBody(kind, draft, contextMaker(options!, t)(kind, draft));
  }

  function type(form: EntryForm, key: string, value: string): void {
    const field = bodyOf(form).fields.find((each) => each.key === key)!;
    if (field.kind !== 'text' && field.kind !== 'number' && field.kind !== 'choice') throw key;
    form.edit(field.change(value));
  }

  function add(form: EntryForm, label: string): void {
    form.edit(bodyOf(form).adds.find((each) => each.label === label)!.edit);
  }

  it('saves a spell into a pack named in the same form', async () => {
    const form = await openForm('spell');
    form.choosePack('');
    form.nameNewPack({ name: 'Mi campaña' });
    type(form, 'name', 'Ember Bolt');

    const saved = await form.save();

    expect(form.state().problems).toEqual([]);
    expect(saved?.ref).toMatch(/^mi-campana\//);
    expect(form.state()).toMatchObject({ mode: 'edit', changed: false, savedIn: 'Mi campaña' });
    expect(fixedPack(form.state(), t)).toBe('Mi campaña');
    const spell = (await api.loadPackEntry('spell', saved!.ref, false)) as PackSpell;
    expect(spell).toMatchObject({ name: 'Ember Bolt', castingTime: 'Action' });
  });

  it('offers the last pack used, and a new one last', async () => {
    const first = await openForm('item');
    first.choosePack('');
    first.nameNewPack({ name: 'Second' });
    type(first, 'name', 'Lamp');
    await first.save();

    const next = await openForm('feat');

    expect(next.state().pack).toBe('second');
    expect(packOptions(next.state(), t).at(-1)).toEqual({ value: '', label: 'New pack…' });
  });

  it('makes no pack when the entry is refused', async () => {
    const form = await openForm('spell');
    form.choosePack('');
    form.nameNewPack({ name: 'Nothing' });

    expect(await form.save()).toBeNull();

    expect(form.state().problems).toEqual(['Name is empty.']);
    expect((await api.listPacks()).map(({ slug }) => slug)).not.toContain('nothing');
  });

  it('counts what was typed as unsaved, a pack name included', async () => {
    const form = await openForm('spell');
    expect(hasUnsaved(form.state())).toBe(false);

    form.choosePack('');
    expect(hasUnsaved(form.state())).toBe(false);
    form.nameNewPack({ name: 'Mine' });
    expect(hasUnsaved(form.state())).toBe(true);
  });

  it('names skills, tools, languages and conditions in the language shown', async () => {
    const options = await api.listAuthoringOptions();
    const named = [{ ref: 'skill/arcana', name: 'Arcana', detail: null }];
    const spanish = (message: MessageRef) => translate(ES, message);
    const makeContext = contextMaker(
      { ...options, rows: { ...options.rows, skill: named } },
      spanish,
    );

    const { rows } = makeContext('feat', { key: 'x', name: 'X' } as PackFeat);

    expect(rows('skill')).toEqual([{ value: 'skill/arcana', label: 'Arcanos' }]);
  });

  it('names an empty field by the records around it', async () => {
    const form = await openForm('item');
    type(form, 'name', 'Ring');
    add(form, 'Effects');
    const [row] = effectRows(form);
    const [name] = row!.body().fields;
    if (name?.kind === 'text') form.edit(name.change('Guarded'));
    form.edit(
      effectRows(form)[0]!
        .body()
        .adds.find(({ key }) => key === 'damageModifiers')!.edit,
    );

    await form.save();

    expect(form.state().problems).toEqual([
      'Guarded › Resistances and weaknesses › Damage type is empty.',
    ]);
  });

  function effectRows(form: EntryForm) {
    const part = bodyOf(form).parts.find(({ key }) => key === 'effects');
    if (part?.kind !== 'list') return [];
    return part.rows;
  }

  it('says where a refused value is by its names', async () => {
    const form = await openForm('item');
    type(form, 'name', 'Ring');
    add(form, 'Weapon');
    form.edit((draft) => ({
      ...draft,
      weapon: { ...(draft as PackItem).weapon!, damageDice: '1d6', damageType: 'candy' },
    }));

    await form.save();

    expect(form.state().problems.join()).toContain('Ring › Weapon');
    expect(form.state().problems.join()).not.toContain('items[0]');
  });

  it('asks for the maximum of limited uses', async () => {
    const form = await openForm('feat');
    type(form, 'name', 'Ember Gift');
    form.edit((draft) => ({
      ...draft,
      resources: [{ key: 'embers', name: 'Embers', max: [], recovery: [{ event: 'long_rest' }] }],
    }));

    expect(await form.save()).toBeNull();

    expect(form.state().problems).toEqual([
      'Ember Gift › Embers needs a maximum number of uses',
    ]);
  });

  it('asks for dice that can be rolled', async () => {
    const form = await openForm('spell');
    type(form, 'name', 'Ember Bolt');
    add(form, 'Damage');
    form.edit((draft) => ({ ...draft, damage: [{ dice: 'many', type: 'fire' }] }));

    await form.save();

    expect(form.state().problems).toEqual(['Damage › Dice needs dice, like 2d6 or 1d8+2.']);
  });

  it('starts an untouched form from an installed entry', async () => {
    const form = await openForm('item');
    const { value, label } = form.state().starts[0]!;
    expect(canStartFrom(form.state())).toBe(true);

    await form.startFrom(value);
    expect(form.state().draft.name).toBe(label);

    type(form, 'name', 'Mine');
    expect(canStartFrom(form.state())).toBe(false);
    await form.startFrom('');
    expect(form.state().draft.name).toBe('Mine');
  });

  it('opens the record an added part makes', async () => {
    const form = await openForm('class');
    const added = bodyOf(form).adds.find(({ key }) => key === 'features')!;
    form.edit(added.edit);

    const [row] = openedRows(bodyOf(form), [added.opens!]);

    expect(row).toMatchObject({ title: 'Unnamed', group: 'Level 1', asks: false });
  });

  it('puts headings on a long menu only', async () => {
    const form = await openForm('class');
    expect(menuGroups(bodyOf(form).adds).map(({ heading }) => heading)).toEqual([
      'Levels',
      'Training and equipment',
      'Multiclass and changes',
    ]);

    const item = await openForm('item');
    expect(menuGroups(bodyOf(item).adds).map(({ heading }) => heading)).toEqual([null]);
  });

  it('carries cantrips on from the level above, and slots not', async () => {
    const form = await openForm('class');
    type(form, 'castingProgression', 'full');
    add(form, 'Spells by level');
    const cell = (level: number, at: number) => {
      const table = bodyOf(form).parts.find(({ key }) => key === 'levels');
      if (table?.kind !== 'levels') throw new Error('no table');
      return table.rows[level - 1]!.cells[at]!;
    };
    form.edit(cell(1, 0).change('3'));
    form.edit(cell(1, 2).change('2'));

    expect(cell(2, 0)).toMatchObject({ value: '', placeholder: '3' });
    expect(cell(2, 2)).toMatchObject({ value: '', placeholder: '' });
    expect(form.state().draft as PackClass).toMatchObject({
      cantripCounts: [{ level: 1, cantrips: 3 }],
      spellSlots: [{ level: 1, slotLevel: 1, slotCount: 2 }],
    });
  });

  it('titles the form by how it was opened', async () => {
    const [entry] = (await api.listPackEntries()).filter(({ kind }) => kind === 'item');
    const copy = await openForm('item', { mode: 'copy', ref: entry!.ref });

    expect(formTitle((await openForm('item')).state(), t)).toBe('New item');
    expect(formTitle(copy.state(), t)).toBe(`Copy of ${entry!.name}`);
  });

  it('previews what is filled and leaves the rest out', async () => {
    const form = await openForm('spell');
    type(form, 'name', 'Ember Bolt');
    add(form, 'Damage');

    const preview = entryPreview(form.state().draft, bodyOf(form));

    expect(preview).toMatchObject({ name: 'Ember Bolt', tags: 'Verbal · Somatic', text: '' });
    expect(preview.rows).toContainEqual({ label: 'Range', value: '60 feet' });
    expect(preview.parts).toEqual([{ title: 'Damage', lines: [] }]);
  });

  it('goes back from a record to the titled one around it', () => {
    const row = (title: string | null) => ({ title }) as FormRow;
    const path = ['a', 'b', 'c'].map((part) => ({ part, row: '0' }));

    expect(pathAround([row('A'), row(null), row('C')], path)).toEqual(path.slice(0, 1));
    expect(pathAround([row(null), row('B')], path.slice(0, 2))).toEqual([]);
    expect(pathAround([row('A')], path.slice(0, 1))).toEqual([]);
  });

  it('says what a search of a long list leaves out', () => {
    const options = Array.from({ length: 60 }, (_each, at) => ({
      value: `${at}`,
      label: `Orc ${at}`,
    }));

    expect(narrowText(searchOptions(options, ''), '', t)).toContain('50 of 60 shown');
    expect(narrowText(searchOptions(options, 'orc 1'), 'orc 1', t)).toBeNull();
    expect(narrowText(searchOptions(options, 'elf'), 'elf', t)).toBe('Nothing matches “elf”.');
  });

  describe('the list of content', () => {
    it('shows what the player made, and deletes it', async () => {
      const form = await openForm('item');
      form.choosePack('ember-custom');
      type(form, 'name', 'Lamp');
      const saved = (await form.save())!;
      const store = createContentStore(api, locale);
      await store.read();

      await store.saved(saved.ref, 'item');
      expect(contentGroups(store.state(), t)).toMatchObject([
        {
          kind: 'item',
          title: 'Items 1',
          open: true,
          sections: [{ title: 'Other items', rows: [{ name: 'Lamp', selected: true }] }],
        },
      ]);
      expect(isEditable(store.state(), store.state().opened!.summary)).toBe(true);

      expect(openedPreview(store.state().opened!, t).name).toBe('Lamp');
      store.show(packFixture.source.key);
      await store.listed(saved, 'Custom items');
      expect(store.state().shown).toBe('');
      expect(store.state().notice).toEqual({
        key: 'authoring.saved',
        values: { pack: 'Custom items' },
      });

      store.askDelete();
      expect(await store.remove()).toBe(true);
      expect(contentGroups(store.state(), t)).toEqual([]);
      expect(emptyText(store.state(), t)).toContain('Nothing of yours yet');
    });

    it('opens the entries of an installed pack to be read only', async () => {
      const store = createContentStore(api, locale);
      await store.read();
      store.show(packFixture.source.key);
      store.search('zzz');
      expect(emptyText(store.state(), t)).toBe('Nothing matches “zzz”.');
      store.search('');

      const [group] = contentGroups(store.state(), t);
      const [row] = group!.sections[0]!.rows;
      await store.open(row!.ref, row!.kind);

      expect(isEditable(store.state(), store.state().opened!.summary)).toBe(false);
    });
  });
});
