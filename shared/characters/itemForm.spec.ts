import { describe, expect, it, vi } from 'vitest';

import type { CustomItemInput } from '../models/CustomItem';
import type { CustomItemResult } from './customItems';
import { patchItem } from './itemDraft';
import { createItemForm } from './itemForm';

const written: CustomItemResult = { ok: true, ref: 'ember-custom:item:stick' };

function setup(result: CustomItemResult = written) {
  const create = vi.fn(async (_input: CustomItemInput) => result);
  const form = createItemForm({ create });
  form.update(patchItem({ name: '  Stick ' }));
  return { create, form };
}

describe('the homebrew item form', () => {
  it('sends the trimmed item and keeps the draft', async () => {
    const { create, form } = setup();

    const created = await form.save();

    const input = create.mock.calls[0][0];
    expect(input.name).toBe('Stick');
    expect(created).toEqual({ ref: 'ember-custom:item:stick', entry: input });
    expect(form.state().draft.name).toBe('  Stick ');
  });

  it('shows a refusal, and clears it on the next save', async () => {
    const { create, form } = setup({ ok: false, problems: ['no'] });

    expect(await form.save()).toBeNull();
    expect(form.state().problems).toEqual(['no']);
    expect(form.state().draft.name).toBe('  Stick ');

    create.mockResolvedValue(written);
    const again = form.save();
    expect(form.state().problems).toEqual([]);
    await again;
  });

  it.each([
    [new Error('disk full'), 'disk full'],
    ['nope', 'nope'],
  ])('shows a thrown %s', async (thrown, message) => {
    const { create, form } = setup();
    create.mockRejectedValue(thrown);

    expect(await form.save()).toBeNull();
    expect(form.state().problems).toEqual([message]);
    expect(form.state().saving).toBe(false);
  });

  it('writes once when pressed twice', async () => {
    const { create, form } = setup();

    const first = form.save();
    expect(form.state().saving).toBe(true);
    expect(await form.save()).toBeNull();
    await first;

    expect(create).toHaveBeenCalledTimes(1);
    expect(form.state().saving).toBe(false);
  });

  it('starts again empty on reset', () => {
    const { form } = setup();
    form.setFull(true);

    form.reset();

    expect(form.state().draft.name).toBe('');
    expect(form.state().full).toBe(false);
  });

  it('tells its listeners until they leave', () => {
    const { form } = setup();
    const listener = vi.fn();
    const leave = form.subscribe(listener);

    form.update(patchItem({ weight: 1 }));
    form.setFull(true);
    leave();
    form.setFull(false);

    expect(listener).toHaveBeenCalledTimes(2);
  });
});
