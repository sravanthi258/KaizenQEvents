/**
 * scripts/set-admin-claim.mjs
 *
 * TRUSTED SERVER-ONLY CLI SCRIPT — NEVER IMPORT FROM `src/` OR RUN AUTOMATICALLY.
 *
 * Purpose:
 *   Assigns or updates Firebase Auth custom claims (`admin`, `role`) on an existing
 *   Firebase Authentication account using the Firebase Admin SDK.
 *   This is the ONLY trusted way to grant `admin` or `organizer` access in KaizenQ Events.
 *
 * Requirements:
 *   1. Download a Firebase service account JSON key from:
 *      Firebase Console -> Project Settings -> Service Accounts -> Generate new private key.
 *   2. Store it OUTSIDE this repository (never commit it to Git).
 *   3. Set GOOGLE_APPLICATION_CREDENTIALS in your local trusted shell:
 *        PowerShell: $env:GOOGLE_APPLICATION_CREDENTIALS="C:\secure\path\service-account.json"
 *   4. Always preview first with `--dry-run`:
 *        node scripts/set-admin-claim.mjs user@example.com admin --dry-run
 *   5. Run for real only after review & approval:
 *        node scripts/set-admin-claim.mjs user@example.com admin --revoke
 *
 * Flags:
 *   --dry-run   Preview existing and target claims without writing anything to Firebase.
 *   --revoke    Revoke existing refresh tokens so the user must re-authenticate immediately.
 */

import { initializeApp, applicationDefault } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

const VALID_ROLES = new Set(['admin', 'organizer', 'judge', 'mentor', 'student']);
const VALID_FLAGS = new Set(['--dry-run', '--revoke']);

const rawArgs = process.argv.slice(2);
const rawFlags = rawArgs.filter((a) => a.startsWith('-'));
const unknownFlags = rawFlags.filter((f) => !VALID_FLAGS.has(f));
if (unknownFlags.length > 0) {
  console.error(`Error: Unknown flag(s): ${unknownFlags.join(', ')}`);
  console.error('Allowed flags: --dry-run, --revoke');
  process.exit(1);
}

const flags = new Set(rawFlags);
const positional = rawArgs.filter((a) => !a.startsWith('-'));
if (positional.length !== 2) {
  console.error('Usage: node scripts/set-admin-claim.mjs <email-or-uid> <admin|organizer|judge|mentor|student> [--dry-run] [--revoke]');
  process.exit(1);
}

const [identifier, role] = positional;
const isDryRun = flags.has('--dry-run');
const shouldRevoke = flags.has('--revoke');

if (!identifier || !role || !VALID_ROLES.has(role)) {
  console.error('Usage: node scripts/set-admin-claim.mjs <email-or-uid> <admin|organizer|judge|mentor|student> [--dry-run] [--revoke]');
  process.exit(1);
}

if (!process.env.GOOGLE_APPLICATION_CREDENTIALS) {
  console.error('Error: GOOGLE_APPLICATION_CREDENTIALS environment variable is not set.');
  console.error('Refusing to proceed without explicit trusted service account credentials.');
  process.exit(1);
}

initializeApp({
  credential: applicationDefault(),
});

const auth = getAuth();

try {
  const user = identifier.includes('@')
    ? await auth.getUserByEmail(identifier.trim().toLowerCase())
    : await auth.getUser(identifier.trim());

  const existingClaims = user.customClaims ?? {};
  const nextClaims = {
    ...existingClaims,
    admin: role === 'admin',
    role,
  };

  console.log('Target user:', {
    uid: user.uid,
    email: user.email ?? null,
    emailVerified: user.emailVerified,
  });
  console.log('Current claims:', existingClaims);
  console.log('Proposed claims:', nextClaims);

  if (isDryRun) {
    console.log('\n[DRY RUN] No changes were written to Firebase Auth.');
    process.exit(0);
  }

  await auth.setCustomUserClaims(user.uid, nextClaims);
  console.log(`\nSuccess: updated custom claims for ${user.uid} -> role="${role}", admin=${role === 'admin'}.`);

  if (shouldRevoke) {
    await auth.revokeRefreshTokens(user.uid);
    console.log('Refresh tokens revoked. The user must sign in again to obtain updated claims.');
  } else {
    console.log('Note: Ask the user to sign out and sign back in (or call getIdToken(true)) to refresh their token.');
  }
} catch (err) {
  console.error('Failed to update custom claims:', err instanceof Error ? err.message : String(err));
  process.exit(1);
}
