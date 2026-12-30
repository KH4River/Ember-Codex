/** Longer than any one entry: the text runs on into others. */
const LONGEST = 3000;

/** Whether two readings of a text say the same. A scan garbles letters, so a
 *  word only one reading has right is no difference. A number, a word both
 *  have right or a missing one is. */
export function sameText(script: string, model: string, knownWords: Set<string>): boolean {
  return textDifference(script, model, knownWords) === null;
}

/** The first words in which two readings of a text part, or null where they
 *  say the same. */
export function textDifference(
  script: string, model: string, knownWords: Set<string>,
): { was: string; now: string } | null {
  const [own, seen] = [tokens(script, knownWords), tokens(model, knownWords)];
  if (own.length > LONGEST || seen.length > LONGEST) {
    return { was: '…', now: '…' };
  }
  const parted = differences(own, seen).find(([was, now]) => !isGarbled(was, now, knownWords));
  if (!parted) {
    return null;
  }
  const [was, now] = parted;
  return { was: was.join(' '), now: now.join(' ') };
}

/** Whether `text` has, somewhere, this many more real words than `than` does
 *  in the same place. */
export function holdsMore(text: string, than: string, knownWords: Set<string>, least: number): boolean {
  const real = (words: string[]) => words.filter((word) => isClear(word, knownWords)).length;
  return differences(tokens(text, knownWords), tokens(than, knownWords))
    .some(([more, instead]) => real(more) - real(instead) >= least);
}

/** The words and signs of a text, a word broken over two lines made whole. */
export function words(text: string, knownWords: Set<string>): string[] {
  return tokens(text.replace(/(?<=\p{L})-\s*\n\s*/gu, '').replace(/−/g, '-'), knownWords, /[\p{L}\p{N}]+|[+×÷=%]|-(?=\d)/gu);
}

/** Where `text` has words that `than` does not, in order. */
export function unshared(text: string[], than: string[]): number[] {
  const shared = commonLengths(text, than);
  const found: number[] = [];
  let [i, j] = [0, 0];
  while (i < text.length) {
    if (j < than.length && text[i] === than[j]) {
      i++;
      j++;
    } else if (j === than.length || shared[i + 1]![j]! >= shared[i]![j + 1]!) {
      found.push(i++);
    } else {
      j++;
    }
  }
  return found;
}

/** The words, "ofeach" as the two a scan ran together. */
function tokens(text: string, knownWords: Set<string>, mark = /[\p{L}\p{N}]+/gu): string[] {
  const found: string[] = text.toLowerCase().match(mark) ?? [];
  return found.flatMap((word) => {
    if (!knownWords.has(word) && word.startsWith('of') && knownWords.has(word.slice(2))) {
      return ['of', word.slice(2)];
    }
    return [word];
  });
}

/** One garbled stretch stands for as many letters as it hides. */
function isGarbled(was: string[], now: string[], knownWords: Set<string>): boolean {
  const [own, seen] = [was.join(''), now.join('')];
  if (own === seen) {
    return true;
  }
  if (/\d/.test(seen) || /^\d*$/.test(own)) {
    return own !== '' && asDigits(own) === asDigits(seen);
  }
  const clear = (words: string[]) => words.every((word) => isClear(word, knownWords));
  return !clear(was) && clear(now) && Math.abs(own.length - seen.length) <= Math.max(2, seen.length / 4);
}

function isClear(word: string, knownWords: Set<string>): boolean {
  return /^(\p{L}{2,}|a|i)$/u.test(word) && knownWords.has(word);
}

/** The letters a scan takes digits for. */
function asDigits(text: string): string {
  return text.replace(/[li]/g, '1').replace(/o/g, '0').replace(/s/g, '5');
}

/** The stretches where the two part, by their longest common run of words. */
function differences(own: string[], seen: string[]): [string[], string[]][] {
  const shared = commonLengths(own, seen);
  const found: [string[], string[]][] = [];
  let [i, j] = [0, 0];
  let open = false;
  while (i < own.length || j < seen.length) {
    if (i < own.length && j < seen.length && own[i] === seen[j]) {
      open = false;
      i++;
      j++;
      continue;
    }
    if (!open) {
      found.push([[], []]);
      open = true;
    }
    if (j === seen.length || (i < own.length && shared[i + 1]![j]! >= shared[i]![j + 1]!)) {
      found.at(-1)![0].push(own[i++]!);
    } else {
      found.at(-1)![1].push(seen[j++]!);
    }
  }
  return found;
}

/** How many words the rests of both texts share, from each pair of places. */
function commonLengths(own: string[], seen: string[]): Uint16Array[] {
  const shared = Array.from({ length: own.length + 1 }, () => new Uint16Array(seen.length + 1));
  for (let i = own.length - 1; i >= 0; i--) {
    for (let j = seen.length - 1; j >= 0; j--) {
      if (own[i] === seen[j]) {
        shared[i]![j] = shared[i + 1]![j + 1]! + 1;
      } else {
        shared[i]![j] = Math.max(shared[i + 1]![j]!, shared[i]![j + 1]!);
      }
    }
  }
  return shared;
}
