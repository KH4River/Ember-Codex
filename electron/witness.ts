import { dirname, join } from 'node:path';
import { createCanvas, loadImage } from '@napi-rs/canvas';

/** The second reader: Tesseract, which shares nothing with the reading model,
 *  so what both read alike is very unlikely to be wrong. */
export interface Witness {
  /** The picture as it is, then smaller and grey, which clears up other words. */
  read(picture: Buffer): Promise<string[]>;
  stop(): Promise<void>;
}

/** The English word data that ships with the app. */
const DATA = '@tesseract.js-data/eng';

export async function startWitness(): Promise<Witness> {
  const { createWorker, OEM } = await import('tesseract.js');
  const worker = await createWorker('eng', OEM.LSTM_ONLY, {
    langPath: join(dirname(require.resolve(`${DATA}/package.json`)), '4.0.0_best_int'),
    // Read where it stands: nothing is fetched and no copy is written.
    cacheMethod: 'none',
    gzip: true,
  });
  return {
    read: async (picture) => {
      const texts: string[] = [];
      for (const seen of [picture, await smallAndGrey(picture)]) {
        texts.push((await worker.recognize(seen)).data.text);
      }
      return texts;
    },
    stop: async () => {
      await worker.terminate();
    },
  };
}

const SMALLER = 0.7;

async function smallAndGrey(picture: Buffer): Promise<Buffer> {
  const image = await loadImage(picture);
  const canvas = createCanvas(Math.round(image.width * SMALLER), Math.round(image.height * SMALLER));
  const context = canvas.getContext('2d');
  context.filter = 'grayscale(1) contrast(1.4)';
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toBuffer('image/png');
}
