import { describe, expect, it } from 'vitest';

import { SRD_PACK_JSON } from './srdPack';
import { SRD_PACK_ES_JSON } from './srdPackEs';

/** Word for word from the Legal Information page of SRD 5.2.1. */
const REQUIRED =
  'This work includes material from the System Reference Document 5.2.1 (“SRD 5.2.1”) by ' +
  'Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is ' +
  'licensed under the Creative Commons Attribution 4.0 International License, available at ' +
  'https://creativecommons.org/licenses/by/4.0/legalcode.';

const attributionOf = (json: string): string => JSON.parse(json).source.attribution;

describe('the credit of the bundled rules', () => {
  it('is the statement the SRD asks for, and says the material was adapted', () => {
    expect(attributionOf(SRD_PACK_JSON)).toBe(
      `${REQUIRED} This material has been adapted for use in this app.`,
    );
  });

  it('adds the Spanish conversion without crediting Wizards again', () => {
    expect(attributionOf(SRD_PACK_ES_JSON)).toBe(
      `${REQUIRED} Este material se ha adaptado para esta aplicación. Texto en español a ` +
        'partir de la conversión a Markdown de github.com/alex3rq/dnd-srd-markdown-espanol ' +
        '(CC-BY-4.0).',
    );
  });
});
