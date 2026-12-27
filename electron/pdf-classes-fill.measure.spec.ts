import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';

import type { PackFile } from '../shared/models/ContentPack';
import { compareClasses } from '../shared/pdf-import/compareClasses';
import { draftClasses } from '../shared/pdf-import/draftClasses';
import { fillTraits, traitQuestion, type Question, type TraitAnswer } from '../shared/pdf-import/fillTraits';
import { SRD_PACK_JSON } from '../shared/srd/srdPack';
import { readPdfBook } from './pdf-book';

/** Run by hand on a book of your own, named in PDF_IMPORT_BOOK, with a local
 *  model server at MODEL_URL. It prints scores, never a book's text. */
const bookPath = process.env['PDF_IMPORT_BOOK'];
const modelUrl = process.env['MODEL_URL'];

async function ask({ system, user, schema }: Question): Promise<TraitAnswer> {
  const response = await fetch(`${modelUrl}/v1/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      temperature: 0,
      max_tokens: 700,
      chat_template_kwargs: { enable_thinking: false },
      response_format: { type: 'json_schema', json_schema: { name: 'answer', strict: true, schema } },
      messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
    }),
  });
  const data = await response.json() as { choices: { message: { content: string } }[] };
  try {
    return JSON.parse(data.choices[0]!.message.content) as TraitAnswer;
  } catch {
    return {};
  }
}

describe('class traits filled by a model', () => {
  it.skipIf(!bookPath || !modelUrl)('reports the class fields after filling', async () => {
    const srd = JSON.parse(SRD_PACK_JSON) as PackFile;
    const skills = (srd.skills ?? []).map((skill) => skill.key);
    const { classes } = draftClasses(await readPdfBook(await readFile(bookPath!)), { skills, items: srd.items ?? [] });
    const filled = [];
    for (const draft of classes) {
      const missed = draft.notes.some((note) => note.kind === 'not-found');
      if (missed && draft.traitsText) {
        filled.push(fillTraits(draft, await ask(traitQuestion(draft, skills))));
      } else {
        filled.push(draft);
      }
    }
    for (const [label, drafts] of [['reader', classes], ['reader and model', filled]] as const) {
      const fields = Object.entries(compareClasses(drafts, srd.classes ?? []).fields);
      console.log(label, fields.map(([name, score]) => `${name} ${score.right}/${score.compared}`).join(', '));
    }
    expect(filled).toHaveLength(classes.length);
  }, 600000);
});
