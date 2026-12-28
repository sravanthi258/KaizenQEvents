// Server-side cryptographically secure ID generators (Node `crypto.randomBytes`).
// Never uses Math.random().

import { randomBytes } from 'node:crypto';

const UNAMBIGUOUS_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 32 chars (5 bits/char)

function secureRandomChars(length: number): string {
  const bytes = randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += UNAMBIGUOUS_ALPHABET[bytes[i] & 31];
  }
  return out;
}

/**
 * Generates a CSPRNG Ticket ID: `KQE-XXXX-XXXX-XXXX` (60 bits entropy).
 */
export function generateServerTicketId(): string {
  const raw = secureRandomChars(12);
  return `KQE-${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`;
}

/**
 * Generates a CSPRNG Cashfree order ID: `kqe_ord_<16 hex chars>` (64 bits entropy).
 */
export function generateServerOrderId(): string {
  return `kqe_ord_${randomBytes(8).toString('hex')}`;
}

/**
 * Generates a CSPRNG hackathon team ID: `team_<16 hex chars>` (64 bits entropy).
 */
export function generateServerTeamId(): string {
  return `team_${randomBytes(8).toString('hex')}`;
}

/**
 * Generates a CSPRNG team invite code: 8 unambiguous chars (40 bits entropy).
 */
export function generateServerInviteCode(): string {
  return secureRandomChars(8);
}
