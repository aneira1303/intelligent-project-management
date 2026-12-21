/** Hashing, encryption and one-time codes. Uses only Node's own crypto module. */
const crypto = require('crypto');
const env = require('../config/env');

const sha256 = (value) => crypto.createHash('sha256').update(value).digest('hex');
const randomToken = () => crypto.randomBytes(32).toString('hex');
const randomCode = () => String(crypto.randomInt(0, 1000000)).padStart(6, '0');
const sameText = (a, b) => crypto.timingSafeEqual(Buffer.from(sha256(String(a))), Buffer.from(sha256(String(b))));

// Secrets that must be read again (2FA keys, webhook addresses) are encrypted with a key made from JWT_REFRESH_SECRET.
const key = crypto.hkdfSync('sha256', env.jwt.refreshSecret, 'ipm', 'stored secrets', 32);
function encrypt(text) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', Buffer.from(key), iv);
  const data = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64');
}
function decrypt(stored) {
  const raw = Buffer.from(stored, 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', Buffer.from(key), raw.subarray(0, 12));
  decipher.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8');
}

// Time-based codes for authenticator apps (RFC 6238: SHA-1, 30 seconds, 6 digits).
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const newTotpSecret = () => Array.from(crypto.randomBytes(32), (byte) => ALPHABET[byte % 32]).join('');
function base32(secret) {
  const bits = [...secret].map((c) => ALPHABET.indexOf(c).toString(2).padStart(5, '0')).join('');
  return Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)));
}
function totp(secret, step) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const digest = crypto.createHmac('sha1', base32(secret)).update(counter).digest();
  const offset = digest[19] & 15;
  return String((digest.readUInt32BE(offset) & 0x7fffffff) % 1000000).padStart(6, '0');
}
const currentStep = (now = Date.now()) => Math.floor(now / 30000);
/** Returns the time step of a correct code, or null. Accepts one step either way for slow clocks. A used step is refused. */
function checkTotp(secret, code, lastStep = 0, now = Date.now()) {
  return [0, -1, 1].map((d) => currentStep(now) + d).find((step) => step > lastStep && sameText(totp(secret, step), code)) ?? null;
}

module.exports = { sha256, randomToken, randomCode, sameText, encrypt, decrypt, newTotpSecret, totp, currentStep, checkTotp };
