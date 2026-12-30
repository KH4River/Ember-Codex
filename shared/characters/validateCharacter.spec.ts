import { describe, expect, it } from 'vitest';

import type { MessageRef } from '../i18n/messages';
import { characterFixture } from '../testing/character-fixture';
import { validateCharacterStructure } from './validateCharacter';

/** The reader's sentences come from the catalogue, not from the file. A
 *  translator that echoes the key proves every structural problem passes
 *  through it; the English default is covered by the import tests. */
describe('character structure messages', () => {
  it('renders a structural problem through the supplied translator', () => {
    const translator = (message: MessageRef): string => `[${message.key}]`;

    expect(() =>
      validateCharacterStructure(
        { format: 'ember-codex.character', formatVersion: 1, character: { uuid: 1 } },
        translator,
      ),
    ).toThrow('[problem.validation.string]');
  });
});

describe('character shortcuts in a file', () => {
  const read = (shortcuts: unknown) =>
    validateCharacterStructure({
      format: 'ember-codex.character',
      formatVersion: 1,
      character: { ...characterFixture, rules: { ...characterFixture.rules, shortcuts } },
    }).character.rules.shortcuts;

  it('keeps a pair', () => {
    expect(read(['spells', 'inventory'])).toEqual(['spells', 'inventory']);
  });

  it('reads anything else as none', () => {
    for (const value of [undefined, ['spells'], ['spells', 'notes'], 'spells']) {
      expect(read(value)).toBeUndefined();
    }
  });
});
