/** Splits a pack's prose into readable blocks without knowing anything about
 *  the spell or feature it came from. The importer keeps the author's blank
 *  lines, and a leading short sentence ("Cantrip Upgrade.", "At Higher
 *  Levels.", "Material:") reads as a label; anything else stays a paragraph.
 *  Unknown packs therefore degrade to plain paragraphs, never to dropped text. */

export interface ProseSection {
  /** The label without its trailing punctuation, or null for plain prose. */
  label: string | null;
  body: string;
}

/** "**Truesight.** You have...": a benefit's name as the SRD marks it. */
const MARKED_LABEL = /^\*\*([^*]+?)[.!?:]?\*\*\s*([\s\S]*)$/;

const LEADING_LABEL = /^([A-Z][^.!?:]{0,40}[.!?:])\s+([\s\S]+)$/;

export function proseSections(text: string | null): ProseSection[] {
  if (text === null) return [];
  const blocks = text
    .split(/\n\s*\n|\n(?=\s*\*\*)/)
    .map((block) => block.trim())
    .filter((block) => block !== '');
  return blocks.map(sectionOf);
}

/** The text where nothing can be styled: the marks go, the words stay. */
export function plainProse(text: string): string {
  return text.replaceAll('**', '');
}

function sectionOf(block: string): ProseSection {
  const marked = MARKED_LABEL.exec(block);
  if (marked !== null) return { label: marked[1], body: plainProse(marked[2]) };
  const match = LEADING_LABEL.exec(block);
  if (match === null) return { label: null, body: block };
  const label = match[1];
  if (label.split(/\s+/).length > 6) return { label: null, body: block };
  return { label: label.replace(/[.!?:]$/, ''), body: match[2].trim() };
}
