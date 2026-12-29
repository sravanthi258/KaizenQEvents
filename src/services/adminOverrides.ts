import { collection, getDocs, query, where, setDoc, doc } from 'firebase/firestore';
import { db } from './firebase';
import { apiFetch, type VerifiedSessionUser } from './apiClient';

export type OverrideAction = 'DELETE' | 'UPDATE';

export interface AdminOverride {
  bootcampTitle: string;
  email: string;
  timestamp: string;
  action: OverrideAction;
  payload?: any;
}

interface AdminSessionResponse {
  ok: true;
  user: VerifiedSessionUser;
}

/**
 * Verifies the caller's Firebase ID token and custom claims server-side via
 * `GET /api/admin/session` before attempting any `admin_overrides` operation.
 */
async function verifyAdminSession(): Promise<VerifiedSessionUser | null> {
  try {
    const res = await apiFetch<AdminSessionResponse>('/api/admin/session', { method: 'GET' });
    return res?.ok && res.user?.uid ? res.user : null;
  } catch {
    return null;
  }
}

export const adminOverrideService = {
  /**
   * Save an override (delete or update) to Firestore `admin_overrides`.
   * Strictly enforces server-verified `admin` authorization (matching `firestore.rules`)
   * and never falls back to silent local-only persistence or unauthenticated webhooks.
   */
  saveOverride: async (
    bootcampTitle: string, 
    email: string, 
    timestamp: string, 
    action: OverrideAction, 
    payload?: any
  ): Promise<void> => {
    const session = await verifyAdminSession();
    if (!session) {
      throw new Error('Unauthorized: Server-verified admin session is required.');
    }
    if (!session.isAdmin) {
      throw new Error(
        action === 'DELETE'
          ? 'Forbidden: Only admins can permanently delete registration overrides.'
          : 'Forbidden: Only admins can save registration overrides.'
      );
    }

    const emailLower = (email || '').toLowerCase().trim();
    const safeTimestamp = (timestamp || '').trim();
    
    if (!emailLower) {
      throw new Error('Cannot save override without a valid email address.');
    }
    
    // Composite key ensures idempotency across repeated updates
    const docId = `${bootcampTitle}_${emailLower}_${safeTimestamp}`.replace(/[^a-zA-Z0-9_]/g, '_');
    
    const overrideData: AdminOverride = {
      bootcampTitle,
      email: emailLower,
      timestamp: safeTimestamp,
      action,
      payload,
    };

    await setDoc(doc(db, 'admin_overrides', docId), overrideData);

    // Update local cache only after authoritative Firestore write succeeds
    try {
      const localKey = `kqe_admin_overrides_${bootcampTitle.replace(/[^a-zA-Z0-9_]/g, '_')}`;
      const existing = JSON.parse(localStorage.getItem(localKey) || '[]');
      const updated = existing.filter((o: any) => o._docId !== docId);
      updated.push({ ...overrideData, _docId: docId });
      localStorage.setItem(localKey, JSON.stringify(updated));
    } catch (e) {
      console.warn('Could not update local override cache:', e);
    }
  },

  /**
   * Fetch all overrides for a specific bootcamp.
   * Checks server-verified role first: only admins query `admin_overrides`,
   * preventing PERMISSION_DENIED errors for organizers without weakening rules.
   */
  getOverrides: async (bootcampTitle: string): Promise<AdminOverride[]> => {
    const session = await verifyAdminSession();
    if (!session || !session.isAdmin) {
      return [];
    }

    const overrides: AdminOverride[] = [];
    try {
      const q = query(
        collection(db, 'admin_overrides'),
        where('bootcampTitle', '==', bootcampTitle)
      );
      
      const snapshot = await getDocs(q);
      
      snapshot.forEach((docSnap) => {
        overrides.push(docSnap.data() as AdminOverride);
      });
    } catch (err) {
      console.warn('Failed to fetch admin overrides from Firestore:', err);
    }
    
    return overrides;
  },

  /**
   * Apply overrides to a raw list of registrations
   */
  applyOverrides: (rawRegistrations: any[], overrides: AdminOverride[]): any[] => {
    let processed = [...rawRegistrations];

    // Filter out deletes first
    const deletedKeys = new Set(
      overrides
        .filter(o => o.action === 'DELETE')
        .map(o => `${o.email}_${o.timestamp}`)
    );

    processed = processed.filter(reg => {
      const email = (reg.Email || reg['Email Address'] || '').toLowerCase().trim();
      const timestamp = (reg.Timestamp || '').trim();
      return !deletedKeys.has(`${email}_${timestamp}`);
    });

    // Apply updates
    const updates = overrides.filter(o => o.action === 'UPDATE');
    
    processed = processed.map(reg => {
      const email = (reg.Email || reg['Email Address'] || '').toLowerCase().trim();
      const timestamp = (reg.Timestamp || '').trim();
      
      const update = updates.find(u => u.email === email && u.timestamp === timestamp);
      
      if (update && update.payload) {
        return { ...reg, ...update.payload };
      }
      
      return reg;
    });

    return processed;
  }
};
