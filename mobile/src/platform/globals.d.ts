/** Globals the app has at run time that React Native's types do not declare.
 *  `crypto.randomUUID` is installed by index.js. */
declare var crypto: {
  getRandomValues(bytes: Uint8Array): Uint8Array;
  randomUUID(): string;
};

declare var performance: { now(): number };

declare class TextEncoder {
  encode(text: string): Uint8Array;
}
