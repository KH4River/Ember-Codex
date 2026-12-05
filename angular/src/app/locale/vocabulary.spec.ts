import { EN } from '@/i18n/en';
import { ES } from '@/i18n/es';
import { translate, type MessageRef } from '@/i18n/messages';

import {
  abilityLabel,
  abilityShortLabel,
  conditionLabel,
  languageLabel,
  skillLabel,
  toolLabel,
} from './vocabulary';

const en = (message: MessageRef): string => translate(EN, message);
const es = (message: MessageRef): string => translate(ES, message);

/** The bundled pack's vocabulary is named by the catalogue; a pack's own entry
 *  keeps the name the pack gave it. */
describe('pack vocabulary names', () => {
  it('names the standard skills in each language', () => {
    expect(skillLabel('srd-5.2.1/stealth', 'Stealth', en)).toBe('Stealth');
    expect(skillLabel('srd-5.2.1/stealth', 'Stealth', es)).toBe('Sigilo');
    expect(skillLabel('srd-5.2.1/sleight-of-hand', 'Sleight of Hand', es)).toBe(
      'Juego de manos',
    );
  });

  it('names the abilities and their abbreviations in each language', () => {
    expect(abilityLabel('STR', 'Strength', es)).toBe('Fuerza');
    expect(abilityLabel('STR', 'Strength', en)).toBe('Strength');
    expect(abilityShortLabel('DEX', 'DEX', es)).toBe('DES');
    expect(abilityShortLabel('DEX', 'DEX', en)).toBe('DEX');
  });

  it('names the standard tools, languages and conditions in each language', () => {
    expect(toolLabel('srd-5.2.1/thieves-tools', "Thieves' Tools", es)).toBe(
      'Herramientas de ladrón',
    );
    expect(languageLabel('srd-5.2.1/elvish', 'Elvish', es)).toBe('Élfico');
    expect(conditionLabel('srd-5.2.1/poisoned', 'Poisoned', es)).toBe('Envenenado');
  });

  it('keeps the name a pack gave a skill the rules do not fix', () => {
    expect(skillLabel('my-homebrew/skyriding', 'Skyriding', es)).toBe('Skyriding');
    expect(toolLabel('my-homebrew/rope-kit', 'Rope Kit', es)).toBe('Rope Kit');
  });

  it('lets a translated row win over the catalogue default', () => {
    // What a translation file writes: the row no longer reads the English name.
    expect(skillLabel('srd-5.2.1/stealth', 'Acecho', es)).toBe('Acecho');
    expect(toolLabel('srd-5.2.1/thieves-tools', 'Ganzúas', es)).toBe('Ganzúas');
  });

  it('reads a bare slug, not only a qualified ref', () => {
    expect(skillLabel('stealth', 'Stealth', es)).toBe('Sigilo');
  });
});
