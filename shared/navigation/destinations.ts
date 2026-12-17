import type { MessageKey } from '../i18n/en';

export type DestinationId =
  | 'home'
  | 'characters'
  | 'newCharacter'
  | 'library'
  | 'content'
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
  { id: 'backup', label: 'nav.backup', icon: 'backup' },
  { id: 'settings', label: 'nav.settings', icon: 'settings' },
];
