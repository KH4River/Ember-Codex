import { describe, expect, it } from 'vitest';

import type { MessageRef } from '../i18n/messages';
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
