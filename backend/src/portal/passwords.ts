import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const deriveKey = promisify(scrypt) as (password: string, salt: Buffer, length: number) => Promise<Buffer>;
const KEY_LENGTH = 64;

/** scrypt is slow on purpose, so stolen hashes are expensive to guess. The random salt makes equal passwords look different. */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  return `${salt.toString('hex')}:${(await deriveKey(password, salt, KEY_LENGTH)).toString('hex')}`;
}

export async function isPassword(password: string, saved: string): Promise<boolean> {
  const [salt, key] = saved.split(':');
  return timingSafeEqual(await deriveKey(password, Buffer.from(salt!, 'hex'), KEY_LENGTH), Buffer.from(key!, 'hex'));
}

export function newSessionToken(): string {
  return randomBytes(32).toString('base64url');
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
