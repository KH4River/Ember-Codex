import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { EN } from '../i18n/en';
import { translate, type MessageRef } from '../i18n/messages';
import type { Character } from '../models/Character';
import { openSrd, srd } from '../testing/srdCharacters';
import { setBackground } from './creationChanges';
import { toggleTool } from './creationDetails';
import type { CreationContext } from './creationSources';
import { finishedSteps } from './creationSteps';
import type { CreationSheet } from './creationSummary';
import { stepProficiencies } from './stepProficiencies';

const t = (message: MessageRef) => translate(EN, message);

describe('proficiency picks split between the class and origin steps', () => {
  let world: Awaited<ReturnType<typeof openSrd>>;
  let context: CreationContext;
  /** A Fighter with Perception and Survival picked and no background yet. */
  let fighter: Character;

  beforeAll(async () => {
    world = await openSrd();
    context = {
      ...world.sources,
      isNew: true,
      rules: { strictRules: false, obeyMulticlassRequirements: true, abilityMethod: 'manual' },
      origins: { species: [], backgrounds: [] },
    } as unknown as CreationContext;
    const built = await world.built('fighter');
    fighter = {
      ...built,
      background: '',
      backgroundAsi: [],
      originFeats: [],
      skills: skills('perception', 'survival'),
      tools: [],
    };
  });

  afterAll(async () => {
    await world.port.close();
  });

  const skills = (...slugs: string[]) =>
    slugs.map((slug) => ({ skill: srd(slug), proficient: true, expertise: false }));
  const sheet = (character: Character) => ({ ...context, character }) as unknown as CreationSheet;
  const pick = (character: Character, background: string) =>
    setBackground(srd(background))(character, context);
  const held = (character: Character) => character.skills.map((entry) => entry.skill).sort();

  it('asks for a background tool choice on the origin step only', () => {
    const soldier = pick(fighter, 'soldier');

    expect(finishedSteps(sheet(soldier), t).has('class')).toBe(true);
    const origin = stepProficiencies(sheet(soldier), 'origin', t);
    expect(origin.tools.choice).toMatchObject({ choose: 1, actual: 0 });
    expect(stepProficiencies(sheet(soldier), 'class', t).tools.choice).toBeNull();

    const tool = origin.tools.choice!.rows[0].ref;
    const tools = toggleTool(origin.plan, soldier.tools, tool, true)!;
    const chosen = stepProficiencies(sheet({ ...soldier, tools }), 'origin', t);
    expect(chosen.tools.choice).toMatchObject({ choose: 1, actual: 1 });
    expect(stepProficiencies(sheet({ ...soldier, tools }), 'class', t).tools.other).toEqual([]);
  });

  it('asks on the origin step to replace a class skill the background gives', () => {
    const doubled = { ...fighter, skills: skills('athletics', 'perception') };
    const soldier = pick(doubled, 'soldier');

    expect(finishedSteps(sheet(soldier), t).has('class')).toBe(true);
    expect(stepProficiencies(sheet(soldier), 'class', t).skills.choice).toMatchObject({
      choose: 2,
      actual: 2,
    });
    expect(stepProficiencies(sheet(soldier), 'origin', t).skills.choice).toMatchObject({
      choose: 2,
      actual: 1,
    });
  });

  it('drops what the old background gave when it changes', () => {
    const acolyte = pick(fighter, 'acolyte');
    const criminal = pick(acolyte, 'criminal');

    expect(held(criminal)).toEqual(
      ['perception', 'sleight-of-hand', 'stealth', 'survival'].map(srd).sort(),
    );
    expect(finishedSteps(sheet(criminal), t).has('class')).toBe(true);
  });

  it('keeps a class pick the old background also gave', () => {
    const doubled = { ...fighter, skills: skills('athletics', 'perception') };
    const acolyte = pick(pick(doubled, 'soldier'), 'acolyte');

    expect(held(acolyte)).toContain(srd('athletics'));
    expect(finishedSteps(sheet(acolyte), t).has('class')).toBe(true);
  });
});
