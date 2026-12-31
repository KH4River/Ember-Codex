import { plainText } from './featureUses';
import { LIMITS, WORDINGS, type Part, type Trait } from './wordings';
import { squeeze } from './prose';

/** After a full stop, with any bracket or quote that closes behind it. */
const SENTENCE_END = /(?<=[.!?]["”)]*)\s+/;
const PARAGRAPH_END = /\n+/;
/** A benefit's own heading: a few capitalised words and nothing else. */
const HEADING = /^\p{Lu}[\p{L}’'-]*(?: (?:\p{Lu}[\p{L}’'-]*|of|the|and)){0,3}\.$/u;

/** What the sentences of a text give, and those left unread, as printed. */
export function judge(trait: Trait): { parts: (Part & { sentence: string })[]; unread: string[] } {
  const sentences = sentencesOf(trait);
  const read = sentences.map((sentence) => ({ sentence, part: translate(sentence, trait) }));
  return {
    parts: read.flatMap(({ sentence, part }) => (part ? [{ ...part, sentence }] : [])),
    unread: read.filter(({ part }) => !part).map(({ sentence }) => sentence),
  };
}

/** Whether a tested wording takes the sentence, so no other reading of it
 *  is asked for. */
export function known(sentence: string): boolean {
  const written = squeeze(sentence).replace(/\.$/, '');
  return [...LIMITS, ...WORDINGS.map((one) => one.says)].some((says) => says.test(written));
}

/** A heading is one only where its own text follows it. */
function sentencesOf({ feature, prose }: Trait): string[] {
  return feature.description.split(PARAGRAPH_END).flatMap((paragraph) => {
    const all = paragraph.split(SENTENCE_END).map((one) => one.trim()).filter(Boolean);
    return all.filter((sentence, i) => !(prose && i < all.length - 1 && HEADING.test(sentence)));
  });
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
