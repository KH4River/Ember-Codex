import { describe, expect, it } from 'vitest';

import { draftFeats } from './draftFeats';
import type { PdfPage, TextRun } from './types';

const run = (text: string, y: number, height = 10): TextRun => ({ text, x: 60, y, height, width: 100 });
const page: PdfPage = {
  number: 2,
  width: 612,
  height: 792,
  runs: [
    run('Origin Feats', 740, 14),
    run('Lamp Tender', 720, 12),
    run('Origin Feat', 706),
    run('You mind the lamps of the town with great care and patience.', 692),
    run('Repeatable. You can take this feat more than once.', 678),
    run('General Feats', 650, 14),
    run('Deep Delver', 630, 12),
    run('General Feat (Prerequisite: Level 4+, Strength', 616),
    run('or Dexterity 13+)', 602),
    run('You dig further than most would dare, and come back again.', 588),
    run('Steady Hand', 560, 12),
    run('Fighting Style Feat (Prerequisite: Fighting Style Feature)', 546),
    run('Your aim does not waver, whatever the weather does to it.', 532),
  ],
};

describe('draftFeats', () => {
  const [tender, delver, hand] = draftFeats({ pages: [page], outline: [] }, new Set(['lamp', 'tender', 'deep', 'delver', 'steady', 'hand']));

  it('reads the name, category and text of a feat', () => {
    expect(tender).toMatchObject({ status: 'good', page: 2 });
    expect(tender!.entry).toEqual({
      key: 'lamp-tender', name: 'Lamp Tender', category: 'origin', repeatable: true,
      description: 'You mind the lamps of the town with great care and patience. Repeatable. You can take this feat more than once.',
    });
  });

  it('reads a level prerequisite, and keeps one it cannot express as text', () => {
    expect(delver!.entry).toMatchObject({ category: 'general', minLevel: 4, prereqText: 'Strength or Dexterity 13+' });
    expect(delver!.status).toBe('check');
  });

  it('points a fighting style at the features that grant one', () => {
    expect(hand!.entry.featurePrereqs).toEqual([{
      choose: 1,
      from: ['fighter', 'paladin', 'ranger'].map((name) => `srd-5.2.1/${name}-fighting-style`),
    }]);
  });
});
