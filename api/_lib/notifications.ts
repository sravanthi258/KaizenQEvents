// Best-effort server-side in-app notification helper (Stage 4).
// Respects per-user notification preferences stored in `notificationPreferences/{uid}`.

import { FieldValue, type Firestore } from 'firebase-admin/firestore';

export type NotificationCategory =
  | 'registration'
  | 'deadline'
  | 'team'
  | 'mentor'
  | 'judge'
  | 'results'
  | 'certificate'
  | 'announcement';

export interface NotificationInput {
  uid: string;
  title: string;
  message: string;
  category: NotificationCategory;
  link?: string | null;
}

export const DEFAULT_NOTIFICATION_PREFS = {
  registration: true,
  deadline: true,
  team: true,
  mentor: true,
  judge: true,
  results: true,
  certificate: true,
  announcement: true,
};

/**
 * Safely creates an in-app notification if the user has not disabled that category.
 * Failures are swallowed so core business transactions never break.
 */
export async function sendInAppNotification(
  db: Firestore,
  input: NotificationInput
): Promise<boolean> {
  if (!input.uid || !input.title) return false;
  try {
    const prefsSnap = await db.collection('notificationPreferences').doc(input.uid).get();
    if (prefsSnap.exists) {
      const prefs = prefsSnap.data() as Record<string, unknown>;
      if (prefs[input.category] === false) {
        return false;
      }
    }
    const nowIso = new Date().toISOString();
    await db.collection('notifications').doc().set({
      uid: input.uid,
      title: input.title.slice(0, 140),
      message: input.message.slice(0, 500),
      category: input.category,
      link: input.link ? input.link.slice(0, 200) : null,
      read: false,
      createdAt: nowIso,
      readAt: null,
      createdAtServer: FieldValue.serverTimestamp(),
    });
    return true;
  } catch {
    return false;
  }
}

export async function sendBulkNotifications(
  db: Firestore,
  inputs: NotificationInput[]
): Promise<number> {
  let sent = 0;
  for (const item of inputs.slice(0, 100)) {
    const ok = await sendInAppNotification(db, item);
    if (ok) sent += 1;
  }
  return sent;
}
