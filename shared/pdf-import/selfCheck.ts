import type { Drafted } from './draftAll';
import { plainText } from './featureUses';
import { grade } from './grade';
import type { DraftNote } from './types';
import { WORDINGS, type Part, type Trait } from './wordings';

/** After a full stop, with any bracket or quote that closes behind it. */
const SENTENCE_END = /(?<=[.!?]["”)]*)\s+|\n+/;

/** What the sentences of a text give, and those left unread, as printed. */
export function judge(trait: Trait): { parts: (Part & { sentence: string })[]; unread: string[] } {
  const sentences = trait.feature.description.split(SENTENCE_END).map((one) => one.trim()).filter(Boolean);
  const read = sentences.map((sentence) => ({ sentence, part: translate(sentence, trait) }));
  return {
    parts: read.flatMap(({ sentence, part }) => (part ? [{ ...part, sentence }] : [])),
    unread: read.filter(({ part }) => !part).map(({ sentence }) => sentence),
  };
}

function translate(sentence: string, trait: Trait): Part | undefined {
  const plain = plainText({ description: sentence }).replace(/[.!?]$/, '');
  for (const { says, gives } of WORDINGS) {
    const found = says.exec(plain);
    if (found) {
      return gives(found, trait);
    }
  }
  return undefined;
}

/** A kind of entry nothing is put on yet: a rule in it is in doubt, whether or
 *  not its sentence could be translated. */
export function checked<T extends Drafted>(drafted: T): T {
  const { key, name, description = '' } = drafted.entry as Drafted['entry'] & { description?: string };
  const { parts, unread } = judge({ species: '', feature: { key, name, description, level: null } });
  const unapplied = parts.filter(({ sentence: _, ...part }) => Object.keys(part).length > 0).map(({ sentence }) => sentence);
  const notes = [...drafted.notes, ...[...unread, ...unapplied].map((sentence): DraftNote =>
    ({ kind: 'unmapped-mechanic', field: 'description', detail: sentence, sentence }))];
  return { ...drafted, notes, status: grade(notes) };
}
