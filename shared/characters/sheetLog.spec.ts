import { EN } from '../i18n/en';
import { ES } from '../i18n/es';
import { translate, type MessageRef } from '../i18n/messages';
import type { CharacterRollLogEntry } from '../models/Character';
import { ROLL_LOG_TTL_MS } from './rollLog';
import { appendLogs, logMessage } from './sheetLog';

const NOW = Date.parse('2026-12-12T12:00:00Z');
const now = () => NOW;

const row = (createdAt: string): CharacterRollLogEntry => ({
  ...logMessage({ key: 'sheet.log.longRest' }, 'other', (m) => translate(EN, m), now),
  createdAt,
});

describe('logMessage', () => {
  it('stamps the injected clock and keeps the key and values', () => {
    const message: MessageRef = { key: 'sheet.log.damage', values: { amount: 4 } };
    const entry = logMessage(message, 'other', (m) => translate(EN, m), now);
    expect(entry.createdAt).toBe('2026-12-12T12:00:00.000Z');
    expect(entry.messageKey).toBe('sheet.log.damage');
    expect(entry.values).toEqual({ amount: 4 });
  });

  it('words the label in the translator language', () => {
    const message: MessageRef = { key: 'sheet.log.longRest' };
    const english = logMessage(message, 'other', (m) => translate(EN, m), now);
    const spanish = logMessage(message, 'other', (m) => translate(ES, m), now);
    expect(spanish.label).not.toBe(english.label);
    expect(spanish.messageKey).toBe(english.messageKey);
  });
});

describe('appendLogs', () => {
  it('drops rows at the five-hour edge and keeps the ones inside it', () => {
    const edge = new Date(NOW - ROLL_LOG_TTL_MS).toISOString();
    const inside = new Date(NOW - ROLL_LOG_TTL_MS + 1000).toISOString();
    const next = appendLogs([row(edge), row(inside)], [row(new Date(NOW).toISOString())], now);
    expect(next.map((entry) => entry.createdAt)).toEqual([inside, new Date(NOW).toISOString()]);
  });

  it('keeps the last 200 rows', () => {
    const stamp = new Date(NOW).toISOString();
    const old = Array.from({ length: 199 }, () => row(stamp));
    const added = [row(stamp), row(stamp)];
    expect(appendLogs(old, added, now)).toHaveLength(200);
  });
});
