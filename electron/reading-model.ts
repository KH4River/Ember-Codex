import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createServer } from 'node:net';
import { availableParallelism, constants, setPriority } from 'node:os';
import { join } from 'node:path';

import { SUGGEST_SCHEMA, SUGGEST_SYSTEM, type Answer } from '../shared/pdf-import/suggest';
import type { RunningModel } from './reading-job';

const MODEL = 'GLM-OCR-Q8_0.gguf';
const PROJECTOR = 'mmproj-GLM-OCR-Q8_0.gguf';
const SUGGESTION_MODEL = 'Qwen3-8B-Q4_K_M.gguf';
const LOAD_TIMEOUT_MS = 180_000;
const LOAD_POLL_MS = 500;
/** One sentence's answer, generous for a computer without a graphics card. */
const ANSWER_TIMEOUT_MS = 90_000;

/** Starts the reading model that stands in `directory`, if one does. */
export async function startReadingModel(directory: string): Promise<RunningModel | null> {
  const model = join(directory, MODEL);
  const projector = join(directory, PROJECTOR);
  if (![programIn(directory), model, projector].every(existsSync)) {
    return null;
  }
  return serve(directory, ['-m', model, '--mmproj', projector, '-c', '16384']);
}

/** Starts the suggestion model, if it stands in `directory`. */
export function startSuggestionModel(directory: string): Promise<RunningModel> | null {
  const model = join(directory, SUGGESTION_MODEL);
  if (![programIn(directory), model].every(existsSync)) {
    return null;
  }
  return serve(directory, ['-m', model, '-c', '4096']);
}

function programIn(directory: string): string {
  const program = join(directory, 'llama-server');
  if (process.platform === 'win32') {
    return `${program}.exe`;
  }
  return program;
}

async function serve(directory: string, model: string[]): Promise<RunningModel> {
  const port = await freePort();
  // Half the processors and a low priority leave the app and the rest of the
  // computer usable while a book is read.
  const threads = Math.max(1, Math.floor(availableParallelism() / 2));
  const server = spawn(programIn(directory), [
    ...model, '--host', '127.0.0.1', '--port', String(port), '-np', '1', '--jinja', '-t', String(threads),
  ], { cwd: directory, stdio: 'ignore', windowsHide: true });
  const url = `http://127.0.0.1:${port}`;
  // A quit while the model is still loading must not leave its server running.
  const kill = () => {
    server.kill();
  };
  process.once('exit', kill);
  const stop = () => {
    process.off('exit', kill);
    server.kill();
  };
  try {
    await loaded(server, url);
  } catch (error) {
    stop();
    throw error;
  }
  setPriority(server.pid!, constants.priority.PRIORITY_BELOW_NORMAL);
  return { url, stop };
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.on('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address() as { port: number };
      probe.close(() => resolve(port));
    });
  });
}

async function loaded(server: ChildProcess, url: string): Promise<void> {
  let failed = false;
  server.on('error', () => {
    failed = true;
  });
  const deadline = Date.now() + LOAD_TIMEOUT_MS;
  while (Date.now() < deadline && !failed && server.exitCode === null) {
    if (await fetch(`${url}/health`).then((answer) => answer.ok, () => false)) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, LOAD_POLL_MS));
  }
  throw new Error('the reading model did not start');
}

export async function askReadingModel(url: string, prompt: string, image: Buffer): Promise<string> {
  const content = [
    { type: 'image_url', image_url: { url: `data:image/png;base64,${image.toString('base64')}` } },
    { type: 'text', text: prompt },
  ];
  const answer = await fetch(`${url}/v1/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ temperature: 0, max_tokens: 4000, messages: [{ role: 'user', content }] }),
  });
  if (!answer.ok) {
    throw new Error(`the reading model answered ${answer.status}`);
  }
  const { choices } = await answer.json() as { choices: { message: { content: string } }[] };
  return choices[0]!.message.content;
}

export async function askSuggestionModel(url: string, sentence: string): Promise<Answer> {
  const answer = await fetch(`${url}/v1/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    signal: AbortSignal.timeout(ANSWER_TIMEOUT_MS),
    body: JSON.stringify({
      temperature: 0, max_tokens: 200, chat_template_kwargs: { enable_thinking: false },
      response_format: { type: 'json_schema', json_schema: { name: 'proposal', strict: true, schema: SUGGEST_SCHEMA } },
      messages: [{ role: 'system', content: SUGGEST_SYSTEM }, { role: 'user', content: sentence }],
    }),
  });
  if (!answer.ok) {
    throw new Error(`the suggestion model answered ${answer.status}`);
  }
  const { choices } = await answer.json() as { choices: { message: { content: string } }[] };
  return JSON.parse(choices[0]!.message.content) as Answer;
}
