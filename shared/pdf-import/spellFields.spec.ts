import { describe, expect, it } from 'vitest';

import { readSpellFields, type SpellFields } from './spellFields';
import type { Line } from './types';

const body = (...texts: string[]): Line[] => texts.map((text) => ({ text, page: 1, indent: false, size: 10 }));
const fields = (casting: string, range: string, components: string, duration: string, ...rest: string[]) =>
  readSpellFields(body(`Casting Time: ${casting}`, `Range: ${range}`, `Components: ${components}`,
    `Duration: ${duration}`, ...rest));
const kinds = (result: SpellFields) => result.notes.map((n) => `${n.field}:${n.kind}`);

describe('readSpellFields', () => {
  it('reads a clean spell with no notes', () => {
    const result = fields('Action or Ritual', '150 feet', 'V, S, M (a pearl worth 1,000+ GP)',
      'Concentration, up to 1 minute', 'Embers gather and strike a suc-', 'cessful blow.');
    expect(result.values).toEqual({
      castingTime: 'Action', ritual: true, spellRange: '150 feet', verbal: true, somatic: true,
      material: true, materialCostCp: 100000, duration: 'up to 1 minute', concentration: true,
      description: 'Embers gather and strike a successful blow.\n\nMaterial: a pearl worth 1,000+ GP',
    });
    expect(result.notes).toEqual([]);
  });

  it('adds up the prices where a spell takes two materials', () => {
    const result = fields('1 hour', 'Touch', 'V, S, M (a gem worth 1,000+ GP and a jar worth 2,000+ GP)', 'Instantaneous', 'Text.');
    expect(result.values.materialCostCp).toBe(300000);
  });

  it('leaves a price for each of several things to be checked', () => {
    const result = fields('1 hour', 'Touch', 'V, S, M (four rods worth 50+ GP each)', 'Instantaneous', 'Text.');
    expect(kinds(result)).toEqual(['materialCostCp:unexpected-value']);
    const perTarget = fields('1 hour', 'Touch', 'V, S, M (one 150+ GP gem for each target)', 'Instantaneous', 'Text.');
    expect(kinds(perTarget)).toEqual(['materialCostCp:unexpected-value']);
  });

  it('keeps a wrapped material and a new paragraph', () => {
    const result = readSpellFields([
      ...body('Casting Time: Action', 'Range: Touch', 'Components: V, M (a coil of', 'copper wire)',
        'Duration: Instantaneous', 'First part.'),
      { text: 'Second part.', page: 1, indent: true, size: 10 },
      ...body('Cantrip Upgrade. Third part.'),
    ]);
    expect(result.values).toMatchObject({ somatic: false, material: true, materialCostCp: 0,
      description: 'First part.\n\nSecond part.\n\nCantrip Upgrade. Third part.\n\nMaterial: a coil of copper wire' });
  });

  it('keeps the material even when no other description was found', () => {
    const result = fields('Action', 'Self', 'V, M (a sprig of yew)', 'Instantaneous');
    expect(result.values.description).toBe('Material: a sprig of yew');
    expect(kinds(result)).toEqual(['description:not-found']);
  });

  it('takes a second line for a duration only when that completes it', () => {
    const wrapped = fields('Action', 'Self', 'V', 'Concentration, up to', '1 hour', 'Text.');
    expect(wrapped.values).toMatchObject({ duration: 'up to 1 hour', description: 'Text.' });
    expect(wrapped.notes).toEqual([]);
  });

  it('flags what it cannot trust', () => {
    expect(kinds(fields('Action', 'Self', 'V', 'lnstaritaneo•;s', 'Text.'))).toContain('duration:unexpected-value');
    const dice = fields('Action', 'Self', 'V', 'Instantaneous', 'It deals ld6 Fire damage.');
    expect(dice.values.description).toBe('It deals 1d6 Fire damage.');
    expect(kinds(dice)).toContain('description:ocr-corrected');
    expect(kinds(readSpellFields(body('Casting Time: Action', 'Text.')))).toContain('duration:not-found');
    expect(kinds(fields('Action', 'Self', 'V', 'Instantaneous', 'Text.', 'Casting Time: Action')))
      .toContain('description:may-hold-another-entry');
  });

  it('repairs a scanned value only into an accepted form, and says so', () => {
    const result = fields('Actio n or Ritual', '120 fee t', 'V', 'Co ncentration , up to l minute', 'Text.');
    expect(result.values).toMatchObject({ castingTime: 'Action', ritual: true, spellRange: '120 feet',
      duration: 'up to 1 minute', concentration: true });
    expect(kinds(result)).toEqual(['castingTime:ocr-corrected', 'spellRange:ocr-corrected', 'duration:ocr-corrected']);
    expect(fields('Bonus Action , which you take after a hit', 'l mile', 'V', 'Instantaneous', 'Text.').values)
      .toMatchObject({ castingTime: 'Bonus Action, which you take after a hit', spellRange: '1 mile' });
  });

  it('leaves a value it cannot repair as written', () => {
    const result = fields('Action', 'l SO feet', 'V', 'Instantaneous', 'Text.');
    expect(result.values.spellRange).toBe('l SO feet');
    expect(kinds(result)).toEqual(['spellRange:unexpected-value']);
  });

  it('knows the components label as a scan writes it', () => {
    for (const label of ['Component:', 'components:']) {
      const result = readSpellFields(body('Casting Time: Action', 'Range: Self', `${label} V, S`,
        'Duration: Instantaneous', 'Text.'));
      expect(result.values).toMatchObject({ spellRange: 'Self', verbal: true, somatic: true });
      expect(result.notes).toEqual([]);
    }
  });

  it('knows every label however the scan spaced it', () => {
    const result = readSpellFields(body('casting Time: Action', 'R ange: Self', 'Compo nents: V',
      'DURATION : Instantaneous', 'Text.'));
    expect(result.values).toMatchObject({ castingTime: 'Action', spellRange: 'Self', verbal: true,
      duration: 'Instantaneous', description: 'Text.' });
    expect(result.notes).toEqual([]);
    expect(readSpellFields(body('CastingTime: Action')).values.castingTime).toBe('Action');
    expect(kinds(fields('Action', 'Self', 'V', 'Instantaneous', 'Text.', 'Casti ng Time: Action')))
      .toContain('description:may-hold-another-entry');
  });

  it('notes a swallowed stat block, odd components and text above the fields', () => {
    expect(kinds(fields('Action', 'Self', 'V', 'Instantaneous', 'AC 13', 'HP 22')))
      .toContain('description:may-hold-another-entry');
    expect(fields('Action', 'Self', 'V, 5', 'Instantaneous', 'Text.').notes)
      .toEqual([{ kind: 'unexpected-value', field: 'components', detail: 'V, 5' }]);
    expect(readSpellFields(body('A stray line', 'Casting Time: Action')).notes[0])
      .toEqual({ kind: 'unread-text', field: 'description', detail: 'A stray line' });
  });

  it('accepts a duration that ends on an event, and drops a closing period', () => {
    const result = fields('Action.', '60 feet.', 'V, S.', 'Until cured.', 'Text.');
    expect(result.values).toMatchObject({ castingTime: 'Action', spellRange: '60 feet', somatic: true,
      duration: 'Until cured' });
    expect(result.notes).toEqual([]);
    expect(fields('Action', 'Self', 'V', 'Until dispe lled', 'Text.').values.duration).toBe('Until dispelled');
  });
});
