/** The lowercased runs of letters in a text. */
export function wordsOf(text: string): string[] {
  return text.toLowerCase().match(/\p{L}+/gu) ?? [];
}

/** Every word a content pack uses, to tell prose from a bad scan of it. */
export function knownWords(packJson: string): Set<string> {
  const words = new Set<string>();
  JSON.parse(packJson, (_, value: unknown) => {
    if (typeof value === 'string') {
      wordsOf(value).forEach((word) => words.add(word));
    }
    return value;
  });
  return words;
}

/** The share of a text's words that no known content uses. */
export function unknownShare(text: string, knownWords: Set<string>): number {
  const words = wordsOf(text);
  return words.filter((word) => !knownWords.has(word)).length / Math.max(1, words.length);
}
