import { statfsSync } from 'node:fs';

/** The numbers Linux gives to file systems that live on another computer. */
const NETWORK_TYPES = new Map([
  [0x6969, 'NFS'],
  [0xff534d42, 'SMB'],
  [0xfe534d42, 'SMB'],
  [0x517b, 'SMB'],
]);

export function networkShareName(type: number): string | null {
  return NETWORK_TYPES.get(type >>> 0) ?? null;
}

/** SQLite relies on file locks that network shares do not keep reliably, and can lose data there. */
export function findNetworkShare(folder: string): string | null {
  return process.platform === 'linux' ? networkShareName(statfsSync(folder).type) : null;
}
