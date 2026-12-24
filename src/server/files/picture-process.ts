import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import type { FileSize } from '../../shared/schemas.ts';

/*
 * Runs as a process of its own for one picture: see `makePictures`. A large photo takes several
 * hundred megabytes, which all go back when it ends, and a picture made to break the program that
 * reads it breaks only this. It answers with the kind of picture it made.
 */

/** Enough for the 48 megapixels of a new iPhone. Other kinds take far less memory to read. */
const MAX_PIXELS = 60_000_000;

/** iPhones save HEIC, which sharp cannot read. */
async function readHeic(path: string) {
  const { default: libheif } = await import('libheif-js/wasm-bundle.js');
  await libheif.ready;
  const [image] = new libheif.HeifDecoder().decode(await readFile(path));
  if (!image) throw new Error('There is no picture in this file');
  const width = image.get_width();
  const height = image.get_height();
  if (width * height > MAX_PIXELS) throw new Error('This picture is too large');
  const data = new Uint8ClampedArray(width * height * 4);
  await new Promise<void>((resolve, reject) => {
    image.display({ data, width, height }, (shown) =>
      shown ? resolve() : reject(new Error('The picture is damaged')),
    );
  });
  return sharp(data, { raw: { width, height, channels: 4 } });
}

const [source = '', type, folder = ''] = process.argv.slice(2);
const input = type === 'image/heic' ? await readHeic(source) : sharp(source);
const within = (size: number) =>
  input.clone().autoOrient().resize(size, size, { fit: 'inside', withoutEnlargement: true });
const at = (size: FileSize) => join(folder, size);

const full = within(4096);
// Screenshots and drawings stay sharp as PNG. Photos would be several times larger that way.
const png = type === 'image/png';
if (png) await full.png().toFile(at('full'));
else await full.flatten({ background: '#fff' }).jpeg({ quality: 85 }).toFile(at('full'));
await within(1600).webp({ quality: 80 }).toFile(at('view'));
await input
  .clone()
  .autoOrient()
  .resize(320, 320, { fit: 'cover' })
  .webp({ quality: 75 })
  .toFile(at('thumb'));
process.stdout.write(png ? 'image/png' : 'image/jpeg');
