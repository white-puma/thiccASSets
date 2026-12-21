import { BlockList, isIPv6 } from 'node:net';

const home = new BlockList();
for (const [net, prefix] of [
  ['127.0.0.0', 8],
  ['10.0.0.0', 8],
  ['172.16.0.0', 12],
  ['192.168.0.0', 16],
  ['169.254.0.0', 16],
  ['100.64.0.0', 10], // Tailscale and other private networks run by a provider
] as const) {
  home.addSubnet(net, prefix, 'ipv4');
}
home.addAddress('::1', 'ipv6');
home.addSubnet('fc00::', 7, 'ipv6');
home.addSubnet('fe80::', 10, 'ipv6');

/**
 * What TRUST_PROXY=true means. A proxy adds the address it saw to the end of a list whose start
 * the visitor can invent, so only the word of the nearest machine counts, and only if that machine
 * is on the home network.
 */
export function isNearestProxy(address: string, hop: number): boolean {
  const plain = address.replace(/^::ffff:(?=\d+\.)/i, '');
  return hop === 0 && home.check(plain, isIPv6(plain) ? 'ipv6' : 'ipv4');
}
