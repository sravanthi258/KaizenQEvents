// Cryptographically secure identifier helpers using the Web Crypto API.
// Fails closed if `crypto.getRandomValues` is unavailable (never falls back to Math.random).

const UNAMBIGUOUS_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 32 chars (5 bits/char)

function getRandomChars(length: number): string {
  const cryptoApi = globalThis.crypto;
  if (!cryptoApi || typeof cryptoApi.getRandomValues !== 'function') {
    throw new Error('Secure random generator (crypto.getRandomValues) is unavailable.');
  }
  const bytes = new Uint8Array(length);
  cryptoApi.getRandomValues(bytes);

  let result = '';
  for (let i = 0; i < length; i++) {
    result += UNAMBIGUOUS_ALPHABET[bytes[i] & 31];
  }
  return result;
}

/**
 * Generate a cryptographically secure, non-enumerable Ticket ID.
 * Format: `KQE-XXXX-XXXX-XXXX` (12 base32 chars = 60 bits of entropy, ~1.15e18 space).
 */
export function generateTicketId(): string {
  const raw = getRandomChars(12);
  return `KQE-${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`;
}

/**
 * Generate a cryptographically secure team invite code.
 * Format: 8 base32 chars (40 bits of entropy).
 */
export function generateInviteCode(length = 8): string {
  return getRandomChars(length);
}
