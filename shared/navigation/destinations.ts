import type { MessageKey } from '../i18n/en';

export type DestinationId =
  | 'home'
  | 'characters'
  | 'newCharacter'
  | 'library'
  | 'content'
  | 'dice'
  | 'backup'
  | 'settings';

export interface Destination {
  id: DestinationId;
  label: MessageKey;
  /** A Material Symbols glyph name. */
  icon: string;
}

export const DESTINATIONS: readonly Destination[] = [
  { id: 'home', label: 'nav.home', icon: 'home' },
  { id: 'characters', label: 'nav.characters', icon: 'groups' },
  { id: 'newCharacter', label: 'nav.newCharacter', icon: 'person_add' },
  { id: 'library', label: 'nav.library', icon: 'library_books' },
  { id: 'content', label: 'nav.content', icon: 'construction' },
  { id: 'dice', label: 'nav.dice', icon: 'casino' },
  { id: 'backup', label: 'nav.backup', icon: 'backup' },
  { id: 'settings', label: 'nav.settings', icon: 'settings' },
];

export interface HomeDoor extends Destination {
  hint: MessageKey;
}

/** The two big buttons of the home screen. */
export const HOME_DOORS: readonly HomeDoor[] = [
  { id: 'characters', label: 'home.play', hint: 'home.playHint', icon: 'play_arrow' },
  { id: 'newCharacter', label: 'nav.newCharacter', hint: 'home.newCharacterHint', icon: 'person_add' },
];

const SMALL_AT_HOME: readonly DestinationId[] = ['library', 'content', 'dice', 'backup', 'settings'];

/** The smaller buttons under them. */
export const HOME_PLACES = DESTINATIONS.filter(({ id }) => SMALL_AT_HOME.includes(id));
