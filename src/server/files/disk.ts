import { statfs } from 'node:fs/promises';
import { AppError } from '../errors.ts';
import { createTurns } from '../turns.ts';

/** A backup and the night's clean-up both take a turn, so no file vanishes from under a backup. */
export const holdingFiles = createTurns();

/** The disk that this folder is on, in bytes. */
export async function diskSpace(folder: string): Promise<{ free: number; total: number }> {
  const { bavail, blocks, bsize } = await statfs(folder);
  return { free: bavail * bsize, total: blocks * bsize };
}

/** Room for new files in this folder, in bytes. */
export const freeSpace = async (folder: string) => (await diskSpace(folder)).free;

export const noSpace = (cause?: unknown) =>
  Object.assign(new AppError('no_space', 'The server has too little free space.'), { cause });

export const isDiskFull = (error: unknown) =>
  ['ENOSPC', 'EDQUOT'].includes((error as NodeJS.ErrnoException).code ?? '');
