import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// @ts-expect-error a build script, written in plain JavaScript
import { OUTPUT, renderThemes } from '../../../tools/generate-mobile-theme.mjs';
import { DIE_SHAPES, THEMES } from './themes.generated';

describe('the phone palettes', () => {
  it('are current with the desktop stylesheet', () => {
    expect(readFileSync(OUTPUT, 'utf8').replace(/\r\n/g, '\n')).toBe(renderThemes());
  }, 30_000);

  it('give every accent its own colours in both modes', () => {
    expect(Object.keys(THEMES)).toHaveLength(16);
    expect(THEMES.ember.dark.surface).not.toBe(THEMES.ember.light.surface);
    expect(THEMES.rose.dark.primary).not.toBe(THEMES.ember.dark.primary);
  });
});

describe('the phone die shapes', () => {
  it('are the desktop polygons as SVG points', () => {
    expect(DIE_SHAPES.d4).toBe('50,0 100,100 0,100');
    expect(DIE_SHAPES.d20?.split(' ')).toHaveLength(6);
    expect(DIE_SHAPES.d6).toBeNull();
    expect(DIE_SHAPES.other?.split(' ')).toHaveLength(6);
  });
});
