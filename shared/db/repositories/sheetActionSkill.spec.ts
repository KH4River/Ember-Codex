import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createCustomItem } from '../../characters/customItems';
import { saveCharacter } from '../../characters/saveCharacter';
import { characterFixture } from '../../testing/character-fixture';
import { NodeSqlitePort } from '../../testing/node-sqlite.port';
import { FIXTURE_SQL } from '../../testing/pack-fixture';
import { runMigrations } from '../migrate';
import { MIGRATIONS } from '../migrations.generated';

import { loadSheet } from './sheet';

describe('the skill a check row names', () => {
  let port: NodeSqlitePort;

  beforeEach(async () => {
    port = new NodeSqlitePort();
    await port.open();
    await runMigrations(port, MIGRATIONS);
    await port.exec(FIXTURE_SQL);
  });

  afterEach(async () => {
    await port.close();
  });

  it('reaches the sheet, so the roll can add its training', async () => {
    const skill = characterFixture.skills[0].skill;
    const created = await createCustomItem(port, {
      name: 'Grapnel',
      weight: 0,
      costCp: 0,
      requiresAttunement: false,
      actions: [
        {
          key: 'climb',
          name: 'Climb',
          activation: 'action',
          steps: [{ kind: 'check', ability: 'STR', skill }],
        },
      ],
    });
    if (!created.ok) throw new Error(created.problems.join());
    await saveCharacter(port, {
      ...characterFixture,
      items: [{ item: created.ref, quantity: 1, equipped: true, attuned: false }],
    });

    const sheet = await loadSheet(port, characterFixture.uuid);

    const row = sheet?.actions.find((action) => action.steps.some((s) => s.kind === 'check'));
    expect(row?.steps[0].skill).toBe(skill);
  });
});
