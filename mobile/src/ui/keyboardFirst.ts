import { Keyboard } from 'react-native';

/** The system back over a prompt: it puts the keyboard away before it closes
 *  what was being typed in. */
export function keyboardFirst(close: () => void): void {
  if (Keyboard.isVisible()) Keyboard.dismiss();
  else close();
}
