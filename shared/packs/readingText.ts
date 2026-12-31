import type { ReadingState } from '../api/RulebookApi';
import type { MessageRef } from '../i18n/messages';

type Of<Status extends ReadingState['status']> = Extract<ReadingState, { status: Status }>;

/** What to tell the player about a rulebook being read. */
export function readingLines(state: ReadingState): MessageRef[] {
  if (state.status === 'running') {
    return [runningLine(state)];
  }
  if (state.status === 'done') {
    return doneLines(state);
  }
  if (state.status === 'failed') {
    return [{ key: 'rulebook.failed', values: { name: state.name, message: state.message } }];
  }
  return [];
}

function runningLine({ name, stage, done, total, secondsLeft }: Of<'running'>): MessageRef {
  if (stage === 'model') {
    // `done` counts finished pages; the player is told which one is being read.
    const minutes = Math.ceil((secondsLeft ?? 0) / 60);
    return { key: 'rulebook.model', values: { name, done: done + 1, total, minutes } };
  }
  if (stage === 'suggesting') {
    return { key: 'rulebook.suggesting', values: { name, done: Math.min(done + 1, total), total } };
  }
  if (stage === 'scripts') {
    return { key: 'rulebook.scripts', values: { name } };
  }
  return { key: 'rulebook.opening', values: { name, done, total } };
}

function doneLines({ name, good, check, missing, modelUsed, unread }: Of<'done'>): MessageRef[] {
  const lines: MessageRef[] = [
    { key: 'rulebook.done', values: { name } },
    { key: 'rulebook.counts', values: { good, check, missing } },
  ];
  if (!modelUsed) {
    lines.push({ key: 'rulebook.noModel' });
  }
  if (unread > 0) {
    lines.push({ key: 'rulebook.unread', values: { count: unread } });
  }
  return lines;
}
