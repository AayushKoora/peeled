import { createHmac } from 'node:crypto';

/** §4: the first 4 bytes of HMAC-SHA256(secret, day), read as an unsigned 32-bit integer. */
export function hmac32(secret: string, day: string): number {
  return createHmac('sha256', secret).update(day).digest().readUInt32BE(0);
}
