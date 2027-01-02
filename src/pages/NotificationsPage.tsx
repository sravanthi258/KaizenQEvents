import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bell, CheckCheck, Settings2 } from 'lucide-react';
import { platformService } from '../services/platformService';
import type { NotificationPreferences, NotificationRecord } from '../types';
import { Button, EmptyState, Skeleton } from '../components/ui';
import { SEO } from '../components/SEO';

const PREF_LABELS: { key: keyof Omit<NotificationPreferences, 'uid' | 'updatedAt'>; label: string }[] = [
  { key: 'registration', label: 'Event Registrations' },
  { key: 'deadline', label: 'Submission Deadlines' },
  { key: 'team', label: 'Team Invites & Requests' },
  { key: 'mentor', label: 'Mentor Requests & Replies' },
  { key: 'judge', label: 'Judge Assignments' },
  { key: 'results', label: 'Results Publication' },
  { key: 'certificate', label: 'Certificate Issuance' },
  { key: 'announcement', label: 'Announcements' },
];

const NotificationsPage: React.FC = () => {
  const [notifications, setNotifications] = useState<NotificationRecord[]>([]);
  const [preferences, setPreferences] = useState<NotificationPreferences | null>(null);
  const [showPrefs, setShowPrefs] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [visibleCount, setVisibleCount] = useState(15);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await platformService.getNotifications();
      setNotifications(res.notifications || []);
      setPreferences(res.preferences || null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load notifications.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(async () => {
      if (!active) return;
      await load();
    });
    return () => {
      active = false;
    };
  }, [load]);

  const handleToggleRead = async (n: NotificationRecord) => {
    await platformService.markNotificationRead(n.id, !n.read);
    await load();
  };

  const handleMarkAll = async () => {
    await platformService.markAllNotificationsRead();
    await load();
  };

  const handleTogglePref = async (key: keyof Omit<NotificationPreferences, 'uid' | 'updatedAt'>) => {
    if (!preferences) return;
    const res = await platformService.updateNotificationPreferences({ [key]: !preferences[key] });
    setPreferences(res.preferences);
  };

  const unread = notifications.filter((n) => !n.read).length;

  return (
    <div className="min-h-screen bg-[#F8F9FA] py-10">
      <SEO title="Notifications | Kaizen Q Events" description="Manage your in-app notifications and preferences." noindex={true} />
      <div className="max-w-4xl mx-auto px-4 sm:px-6 space-y-6">
        <div className="bg-white border border-[#E8EAED] rounded-2xl p-6 shadow-sm flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-extrabold text-[#1A1A2E] flex items-center gap-2">
              <Bell size={22} className="text-[#4285F4]" /> Notifications
              {unread > 0 && (
                <span className="text-xs font-bold bg-[#EA4335] text-white px-2.5 py-0.5 rounded-full">{unread} new</span>
              )}
            </h1>
            <p className="text-xs text-[#5F6368] mt-1">Updates on your events, teams, mentor support, judging, results, and certificates.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {unread > 0 && (
              <Button type="button" variant="secondary" size="sm" onClick={() => void handleMarkAll()}>
                <CheckCheck size={14} className="mr-1" /> Mark all read
              </Button>
            )}
            <Button type="button" variant="ghost" size="sm" onClick={() => setShowPrefs((v) => !v)}>
              <Settings2 size={14} className="mr-1" /> Preferences
            </Button>
          </div>
        </div>

        {showPrefs && preferences && (
          <div className="bg-white border border-[#E8EAED] rounded-2xl p-5 shadow-sm space-y-3">
            <h2 className="text-sm font-bold text-[#1A1A2E]">Notification Preferences</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {PREF_LABELS.map((p) => (
                <label key={p.key} className="flex items-center justify-between p-3 rounded-xl border border-[#E8EAED] bg-[#F8F9FA] text-sm cursor-pointer">
                  <span>{p.label}</span>
                  <input type="checkbox" checked={preferences[p.key] !== false} onChange={() => void handleTogglePref(p.key)} />
                </label>
              ))}
            </div>
          </div>
        )}

        {error && <div className="p-4 rounded-xl bg-[#FFEBEE] text-[#C62828] border border-[#FFCDD2] text-sm">{error}</div>}

        {loading ? (
          <Skeleton className="h-56 rounded-2xl" />
        ) : notifications.length === 0 ? (
          <div className="bg-white border border-[#E8EAED] rounded-2xl p-12">
            <EmptyState title="All caught up!" description="You have no notifications right now." />
          </div>
        ) : (
          <div className="space-y-2.5">
            {notifications.slice(0, visibleCount).map((n) => (
              <div
                key={n.id}
                className={`p-4 rounded-2xl border shadow-sm flex items-start justify-between gap-4 ${
                  n.read ? 'bg-white border-[#E8EAED]' : 'bg-[#EBF3FF]/60 border-[#BFDBFE]'
                }`}
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-white border border-[#E8EAED] text-[#5F6368]">
                      {n.category}
                    </span>
                    <span className="text-xs text-[#9AA0A6]">{new Date(n.createdAt).toLocaleString('en-IN')}</span>
                  </div>
                  <p className="text-sm font-bold text-[#1A1A2E]">{n.title}</p>
                  <p className="text-xs text-[#5F6368]">{n.message}</p>
                  {n.link && (
                    <Link to={n.link} className="inline-block text-xs font-semibold text-[#4285F4] hover:underline pt-1">
                      Open →
                    </Link>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => void handleToggleRead(n)}
                  className="text-xs font-semibold text-[#4285F4] hover:underline whitespace-nowrap shrink-0"
                >
                  {n.read ? 'Mark unread' : 'Mark read'}
                </button>
              </div>
            ))}
            {notifications.length > visibleCount && (
              <div className="text-center pt-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setVisibleCount((c) => c + 15)}
                >
                  Load More ({notifications.length - visibleCount} remaining)
                </Button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default NotificationsPage;
