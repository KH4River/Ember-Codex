import { describe, expect, it, vi } from 'vitest';

import { applyStep, type StepResult } from './creationStep';

function press(result: StepResult<number>) {
  const warn = vi.fn();
  const change = vi.fn();
  applyStep(result, warn, change);
  return { warn, change };
}

describe('applyStep', () => {
  it('shows why a press was refused and changes nothing', () => {
    const { warn, change } = press({ warning: 'full' });
    expect(warn).toHaveBeenCalledWith('full');
    expect(change).not.toHaveBeenCalled();
  });

  it('clears the warning with a change', () => {
    const { warn, change } = press({ change: 2 });
    expect(warn).toHaveBeenCalledWith(null);
    expect(change).toHaveBeenCalledWith(2);
  });

  it('leaves everything when there is nothing to change', () => {
    const { warn, change } = press(null);
    expect(warn).not.toHaveBeenCalled();
    expect(change).not.toHaveBeenCalled();
  });
});
