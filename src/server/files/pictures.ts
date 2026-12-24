import { execFile } from 'node:child_process';
import { open } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { AppError } from '../errors.ts';
import { createTurns } from '../turns.ts';
import { noSpace } from './disk.ts';

/** Pictures the app can show. Everything else is kept as it is and only offered as a download. */
const PICTURES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif', 'image/heic'];
export const isPictureType = (mediaType: string) => PICTURES.includes(mediaType);

/** Works out what a file is from how it begins. Its name can say anything. */
export async function detectType(path: string): Promise<string> {
  const file = await open(path);
  const head = Buffer.alloc(64);
  try {
    await file.read(head, 0, head.length, 0);
  } finally {
    await file.close();
  }
  const text = head.toString('latin1');
  if (text.startsWith('\xff\xd8\xff')) return 'image/jpeg';
  if (text.startsWith('\x89PNG\r\n\x1a\n')) return 'image/png';
  if (text.startsWith('GIF8')) return 'image/gif';
  if (text.startsWith('RIFF') && text.slice(8, 12) === 'WEBP') return 'image/webp';
  if (text.startsWith('%PDF-')) return 'application/pdf';
  if (text.slice(4, 8) === 'ftyp') {
    const brands = text.slice(8, Math.min(head.readUInt32BE(0), head.length));
    if (/avi[fs]/.test(brands)) return 'image/avif';
    if (/hei[cxms]|hev[cxms]/.test(brands)) return 'image/heic';
  }
  return 'application/octet-stream';
}

// A large photo needs several hundred megabytes for a moment.
const inTurn = createTurns();

const run = promisify(execFile);
const PROGRAM = fileURLToPath(new URL('./picture-process.ts', import.meta.url));
const TIME_LIMIT = 2 * 60 * 1000;

/**
 * Makes the copies of a picture that the app keeps, and says what the largest one is. All of them
 * are upright and without the details that cameras hide in a file, such as where it was taken.
 */
export function makePictures(source: string, type: string, folder: string): Promise<string> {
  return inTurn(async () => {
    try {
      // It gets none of the server's settings, because it needs none.
      const options = { env: {}, timeout: TIME_LIMIT, killSignal: 'SIGKILL' } as const;
      return (await run(process.execPath, [PROGRAM, source, type, folder], options)).stdout;
    } catch (cause) {
      if (/ENOSPC|EDQUOT|No space left|quota exceeded/i.test(String(cause))) throw noSpace(cause);
      // The system stops whatever takes the last of the memory, or it ran out of time.
      const stopped = (cause as { signal?: string }).signal === 'SIGKILL';
      const problem = stopped
        ? new AppError('no_memory', 'The server has too little memory for this picture.')
        : new AppError('not_a_picture', 'This picture cannot be read.');
      throw Object.assign(problem, { cause });
    }
  });
}
