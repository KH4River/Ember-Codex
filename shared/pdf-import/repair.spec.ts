import { describe, expect, it } from 'vitest';

import { repairLine } from './repair';

const words = new Map([['dexterity', 9], ['well', 9], ['we', 9], ['agonizing', 4], ['your', 9], ['breath', 5],
  ['weapon', 9], ['part', 9], ['a', 99]]);
const repaired = (text: string) => repairLine(text, words);

describe('repairLine', () => {
  it('rejoins words a scan split apart', () => {
    expect(repaired('Dexte rity, as we ll as yo ur Brea th Weapon.')).toBe('Dexterity, as well as your Breath Weapon.');
    expect(repaired('AG O NIZING BLAST')).toBe('AGONIZING BLAST');
  });

  it('leaves two real words as they are', () => {
    expect(repaired('a part')).toBe('a part');
  });

  it('closes the gap a scan left around an apostrophe', () => {
    expect(repaired("TINKER ' S TOOLS")).toBe("TINKER'S TOOLS");
    expect(repaired('THIEVES ’ TOOLS')).toBe('THIEVES’ TOOLS');
    expect(repaired("the 'small' lamp")).toBe("the 'small' lamp");
  });

  it('reads letters a scan put among digits', () => {
    expect(repaired('takes ldl0 damage, or ldlO')).toBe('takes 1d10 damage, or 1d10');
    expect(repaired('(A) a Dl2; or (8) SO GP')).toBe('(A) a D12; or (B) 50 GP');
  });
});
