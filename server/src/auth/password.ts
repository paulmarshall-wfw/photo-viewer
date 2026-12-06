import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '@photo-viewer/shared';

const options = { N: 2 ** 15, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
const dummyHash = `scrypt-v1:${randomBytes(16).toString('hex')}:${randomBytes(32).toString('hex')}`;
let activeDerivations = 0;

export class AccountError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export function isPassword(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > PASSWORD_MAX_LENGTH * 2) return false;
  const length = Array.from(value).length;
  return length >= PASSWORD_MIN_LENGTH && length <= PASSWORD_MAX_LENGTH;
}

function derive(password: string, salt: Buffer): Promise<Buffer> {
  if (activeDerivations >= 2) {
    throw new AccountError(503, 'Sign-in is busy. Try again shortly.');
  }
  activeDerivations++;
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, 32, options, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  }).finally(() => { activeDerivations--; });
}

export async function hashPassword(password: unknown): Promise<string> {
  if (!isPassword(password)) {
    throw new AccountError(400, `Use a password between ${PASSWORD_MIN_LENGTH} and ${PASSWORD_MAX_LENGTH} characters.`);
  }
  const salt = randomBytes(16);
  const digest = await derive(password, salt);
  return `scrypt-v1:${salt.toString('hex')}:${digest.toString('hex')}`;
}

export async function verifyPassword(password: string, hash: string | null): Promise<boolean> {
  const validHash = hash && /^scrypt-v1:[a-f0-9]{32}:[a-f0-9]{64}$/.test(hash) ? hash : null;
  const [, salt, digest] = (validHash ?? dummyHash).split(':');
  const actual = await derive(password, Buffer.from(salt, 'hex'));
  return timingSafeEqual(actual, Buffer.from(digest, 'hex')) && validHash !== null;
}
