import React, { useCallback, useEffect, useState } from 'react';
import {
  CalendarPlus,
  Tag,
  ShieldAlert,
  ScrollText,
  RefreshCw,
  AlertCircle,
  CheckCircle2,
  Lock,
  Unlock,
  Flag,
  XCircle,
} from 'lucide-react';
import { useAdminAuth } from '../../context/AdminAuthContext';
import {
  adminApiService,
  type AdminAuditLog,
  type AdminCoupon,
  type ModerationType,
} from '../../services/adminApiService';
import type { Event, EventMode, EventStatus, EventType } from '../../types';
import { SEO } from '../../components/SEO';

type AdminTab = 'events' | 'coupons' | 'moderation' | 'audit';

const AdminEventsPage: React.FC = () => {
  const { isAdmin } = useAdminAuth();
  const [tab, setTab] = useState<AdminTab>('events');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [events, setEvents] = useState<Event[]>([]);
  const [coupons, setCoupons] = useState<AdminCoupon[]>([]);
  const [auditLogs, setAuditLogs] = useState<AdminAuditLog[]>([]);
  const [modType, setModType] = useState<ModerationType>('teams');
  const [modEventId, setModEventId] = useState('');
  const [modItems, setModItems] = useState<Record<string, unknown>[]>([]);

  // Create Event form state
  const [newEvtId, setNewEvtId] = useState('');
  const [newEvtTitle, setNewEvtTitle] = useState('');
  const [newEvtType, setNewEvtType] = useState<EventType>('hackathon');
  const [newEvtMode, setNewEvtMode] = useState<EventMode>('online');
  const [newEvtStatus, setNewEvtStatus] = useState<EventStatus>('Coming Soon');
  const [newEvtPublished, setNewEvtPublished] = useState(false);
  const [newEvtIsPaid, setNewEvtIsPaid] = useState(false);
  const [newEvtPrice, setNewEvtPrice] = useState('');

  // Create Coupon form state
  const [newCouponCode, setNewCouponCode] = useState('');
  const [newDiscountType, setNewDiscountType] = useState<'percent' | 'flat'>('percent');
  const [newDiscountValue, setNewDiscountValue] = useState('');
  const [newMaxUses, setNewMaxUses] = useState('');
  const [newEventIds, setNewEventIds] = useState('');

  const loadActiveTab = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      if (tab === 'events') {
        const res = await adminApiService.listEvents();
        setEvents(res.events || []);
      } else if (tab === 'coupons' && isAdmin) {
        const res = await adminApiService.listCoupons();
        setCoupons(res.coupons || []);
      } else if (tab === 'moderation') {
        const res = await adminApiService.listModeration(modType, modEventId);
        setModItems(res.items || []);
      } else if (tab === 'audit' && isAdmin) {
        const res = await adminApiService.listAuditLogs();
        setAuditLogs(res.logs || []);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load management data.');
    } finally {
      setLoading(false);
    }
  }, [tab, isAdmin, modType, modEventId]);

  useEffect(() => {
    let active = true;
    const run = async () => {
      try {
        if (tab === 'events') {
          const res = await adminApiService.listEvents();
          if (active) setEvents(res.events || []);
        } else if (tab === 'coupons' && isAdmin) {
          const res = await adminApiService.listCoupons();
          if (active) setCoupons(res.coupons || []);
        } else if (tab === 'moderation') {
          const res = await adminApiService.listModeration(modType, modEventId);
          if (active) setModItems(res.items || []);
        } else if (tab === 'audit' && isAdmin) {
          const res = await adminApiService.listAuditLogs();
          if (active) setAuditLogs(res.logs || []);
        }
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : 'Unable to load management data.');
      }
    };
    void run();
    return () => {
      active = false;
    };
  }, [tab, isAdmin, modType, modEventId]);

  const handleCreateEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      await adminApiService.createEvent({
        id: newEvtId.trim(),
        title: newEvtTitle.trim(),
        type: newEvtType,
        mode: newEvtMode,
        status: newEvtStatus,
        published: newEvtPublished,
        isPaid: newEvtIsPaid,
        price: newEvtIsPaid ? Number(newEvtPrice) : 0,
        ...(newEvtType === 'hackathon'
          ? { hackathonConfig: { minTeamSize: 1, maxTeamSize: 4, allowSolo: true } }
          : {}),
      });
      setNewEvtId('');
      setNewEvtTitle('');
      setNewEvtPrice('');
      setNotice('Event created and logged to audit trail.');
      await loadActiveTab();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create event.');
    }
  };

  const handleToggleEventPublish = async (evt: Event) => {
    setError('');
    setNotice('');
    try {
      await adminApiService.updateEvent({
        id: evt.id,
        published: evt.published !== true,
      });
      setNotice(`Updated publish state for "${evt.id}".`);
      await loadActiveTab();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update event.');
    }
  };

  const handleCreateCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      await adminApiService.createCoupon({
        code: newCouponCode.trim().toUpperCase(),
        discountType: newDiscountType,
        discountValue: Number(newDiscountValue),
        maxUses: newMaxUses.trim() ? Number(newMaxUses) : null,
        eventIds: newEventIds
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        active: true,
      });
      setNewCouponCode('');
      setNewDiscountValue('');
      setNewMaxUses('');
      setNewEventIds('');
      setNotice('Coupon created and logged to audit trail.');
      await loadActiveTab();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create coupon.');
    }
  };

  const handleToggleCoupon = async (c: AdminCoupon) => {
    setError('');
    setNotice('');
    try {
      await adminApiService.updateCoupon({ code: c.code, active: !c.active });
      setNotice(`Coupon "${c.code}" ${c.active ? 'deactivated' : 'activated'}.`);
      await loadActiveTab();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update coupon.');
    }
  };

  const handleModerate = async (
    action: 'lockTeam' | 'unlockTeam' | 'flagSubmission' | 'unflagSubmission' | 'cancelRegistration',
    targetId: string
  ) => {
    setError('');
    setNotice('');
    try {
      await adminApiService.moderate({ action, targetId });
      setNotice(`Moderation action "${action}" applied to "${targetId}".`);
      await loadActiveTab();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Moderation action failed.');
    }
  };

  const tabs: { id: AdminTab; label: string; icon: React.ReactNode; adminOnly?: boolean }[] = [
    { id: 'events', label: 'Events & Hackathons', icon: <CalendarPlus size={15} /> },
    { id: 'coupons', label: 'Coupons', icon: <Tag size={15} />, adminOnly: true },
    { id: 'moderation', label: 'Moderation', icon: <ShieldAlert size={15} /> },
    { id: 'audit', label: 'Audit Logs', icon: <ScrollText size={15} />, adminOnly: true },
  ];

  return (
    <div className="space-y-6">
      <SEO title="Events & Moderation | Admin | Kaizen Q" description="Manage events, coupons, teams, and submissions." noindex={true} />

      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Events, Coupons & Moderation</h1>
          <p className="text-sm text-gray-500 mt-1">
            Server-verified management backed by Firebase Admin SDK transactions and append-only audit logs.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadActiveTab()}
          disabled={loading}
          className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium bg-white border border-gray-200 rounded-xl hover:bg-gray-50 text-gray-700 disabled:opacity-50"
        >
          <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
          Refresh
        </button>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-gray-200 pb-3">
        {tabs
          .filter((t) => !t.adminOnly || isAdmin)
          .map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => { setTab(t.id); setError(''); setNotice(''); }}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold transition-colors ${
                tab === t.id
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'bg-white text-gray-600 border border-gray-200 hover:bg-gray-50'
              }`}
            >
              {t.icon}
              {t.label}
            </button>
          ))}
      </div>

      {error && (
        <div className="p-3.5 rounded-xl text-sm bg-red-50 text-red-700 border border-red-200 flex items-start gap-2">
          <AlertCircle size={16} className="shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div className="p-3.5 rounded-xl text-sm bg-green-50 text-green-700 border border-green-200 flex items-start gap-2">
          <CheckCircle2 size={16} className="shrink-0 mt-0.5" />
          <span>{notice}</span>
        </div>
      )}

      {/* TAB: EVENTS */}
      {tab === 'events' && (
        <div className="space-y-6">
          {isAdmin && (
            <form onSubmit={handleCreateEvent} className="bg-white rounded-2xl border border-gray-200 p-5 shadow-sm space-y-4">
              <h2 className="font-bold text-gray-900">Create Event / Hackathon</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                <input
                  required
                  value={newEvtId}
                  onChange={(e) => setNewEvtId(e.target.value)}
                  placeholder="Event ID (e.g. HACK_2026)"
                  className="px-3 py-2 border border-gray-300 rounded-lg text-sm"
                />
                <input
                  required
                  value={newEvtTitle}
                  onChange={(e) => setNewEvtTitle(e.target.value)}
                  placeholder="Title"
                  className="px-3 py-2 border border-gray-300 rounded-lg text-sm"
                />
                <select
                  value={newEvtType}
                  onChange={(e) => setNewEvtType(e.target.value as EventType)}
                  className="px-3 py-2 border border-gray-300 rounded-lg text-sm"
                >
                  <option value="event">Event / Bootcamp</option>
                  <option value="hackathon">Hackathon</option>
                </select>
                <select
                  value={newEvtMode}
                  onChange={(e) => setNewEvtMode(e.target.value as EventMode)}
                  className="px-3 py-2 border border-gray-300 rounded-lg text-sm"
                >
                  <option value="online">Online</option>
                  <option value="offline">Offline</option>
                  <option value="hybrid">Hybrid</option>
                </select>
                <select
                  value={newEvtStatus}
                  onChange={(e) => setNewEvtStatus(e.target.value as EventStatus)}
                  className="px-3 py-2 border border-gray-300 rounded-lg text-sm"
                >
                  <option value="Coming Soon">Coming Soon</option>
                  <option value="Open">Open</option>
                  <option value="Waitlist">Waitlist</option>
                  <option value="Closed">Closed</option>
                </select>
                <div className="flex items-center gap-3 text-sm">
                  <label className="inline-flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={newEvtPublished}
                      onChange={(e) => setNewEvtPublished(e.target.checked)}
                    />
                    Published
                  </label>
                  <label className="inline-flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={newEvtIsPaid}
                      onChange={(e) => setNewEvtIsPaid(e.target.checked)}
                    />
                    Paid
                  </label>
                  {newEvtIsPaid && (
                    <input
                      required
                      type="number"
                      min="1"
                      step="any"
                      value={newEvtPrice}
                      onChange={(e) => setNewEvtPrice(e.target.value)}
                      placeholder="INR"
                      className="w-24 px-2 py-1 border border-gray-300 rounded-lg text-sm"
                    />
                  )}
                </div>
              </div>
              <button
                type="submit"
                className="px-4 py-2 bg-blue-600 text-white rounded-lg text-sm font-semibold hover:bg-blue-700"
              >
                Create Event
              </button>
            </form>
          )}

          <div className="bg-white rounded-2xl border border-gray-200 overflow-x-auto shadow-sm">
            <table className="w-full text-sm text-left">
              <thead className="bg-gray-50 text-gray-600 text-xs uppercase border-b border-gray-200">
                <tr>
                  <th className="px-4 py-3">ID</th>
                  <th className="px-4 py-3">Title</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Price</th>
                  <th className="px-4 py-3">Published</th>
                  {isAdmin && <th className="px-4 py-3">Action</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {events.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-gray-500">
                      No Firestore events found.
                    </td>
                  </tr>
                ) : (
                  events.map((evt) => (
                    <tr key={evt.id} className="hover:bg-gray-50">
                      <td className="px-4 py-3 font-mono text-xs">{evt.id}</td>
                      <td className="px-4 py-3 font-semibold text-gray-900">{evt.title}</td>
                      <td className="px-4 py-3 capitalize">{evt.type || 'event'}</td>
                      <td className="px-4 py-3">{evt.status}</td>
                      <td className="px-4 py-3">{evt.isPaid ? `₹${evt.price ?? '—'}` : 'Free'}</td>
                      <td className="px-4 py-3">
                        <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${evt.published ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-600'}`}>
                          {evt.published ? 'Published' : 'Draft'}
                        </span>
                      </td>
                      {isAdmin && (
                        <td className="px-4 py-3">
                          <button
                            type="button"
                            onClick={() => void handleToggleEventPublish(evt)}
                            className="text-xs font-semibold text-blue-600 hover:underline"
                          >
                            {evt.published ? 'Unpublish' : 'Publish'}
                          </button>
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB: COUPONS (ADMIN ONLY) */}
      {tab === 'coupons' && isAdmin && (
        <div className="space-y-6">
          <form onSubmit={handleCreateCoupon} className="bg-white rounded-2xl border border-gray-200 p-5 shadow-sm space-y-4">
            <h2 className="font-bold text-gray-900">Create Coupon</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              <input
                required
                value={newCouponCode}
                onChange={(e) => setNewCouponCode(e.target.value.toUpperCase())}
                placeholder="CODE (e.g. SAVE50)"
                className="px-3 py-2 border border-gray-300 rounded-lg text-sm uppercase font-mono"
              />
              <select
                value={newDiscountType}
                onChange={(e) => setNewDiscountType(e.target.value as 'percent' | 'flat')}
                className="px-3 py-2 border border-gray-300 rounded-lg text-sm"
              >
                <option value="percent">Percent (%)</option>
                <option value="flat">Flat (₹)</option>
              </select>
              <input
                required
                type="number"
                min="1"
                step="any"
                value={newDiscountValue}
                onChange={(e) => setNewDiscountValue(e.target.value)}
                placeholder="Value"
                className="px-3 py-2 border border-gray-300 rounded-lg text-sm"
              />
              <input
                type="number"
                min="1"
                value={newMaxUses}
                onChange={(e) => setNewMaxUses(e.target.value)}
                placeholder="Max uses (optional)"
                className="px-3 py-2 border border-gray-300 rounded-lg text-sm"
              />
              <input
                value={newEventIds}
                onChange={(e) => setNewEventIds(e.target.value)}
                placeholder="Event IDs (comma-sep)"
                className="px-3 py-2 border border-gray-300 rounded-lg text-sm"
              />
            </div>
            <button
              type="submit"
              className="px-4 py-2 bg-blue-600 text-white rounded-lg text-sm font-semibold hover:bg-blue-700"
            >
              Create Coupon
            </button>
          </form>

          <div className="bg-white rounded-2xl border border-gray-200 overflow-x-auto shadow-sm">
            <table className="w-full text-sm text-left">
              <thead className="bg-gray-50 text-gray-600 text-xs uppercase border-b border-gray-200">
                <tr>
                  <th className="px-4 py-3">Code</th>
                  <th className="px-4 py-3">Discount</th>
                  <th className="px-4 py-3">Usage</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {coupons.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-gray-500">
                      No coupons configured.
                    </td>
                  </tr>
                ) : (
                  coupons.map((c) => (
                    <tr key={c.code} className="hover:bg-gray-50">
                      <td className="px-4 py-3 font-mono font-bold">{c.code}</td>
                      <td className="px-4 py-3">
                        {c.discountType === 'percent' ? `${c.discountValue}%` : `₹${c.discountValue}`}
                      </td>
                      <td className="px-4 py-3">{c.usedCount || 0} / {c.maxUses ?? '∞'}</td>
                      <td className="px-4 py-3">
                        <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${c.active ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'}`}>
                          {c.active ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => void handleToggleCoupon(c)}
                          className="text-xs font-semibold text-blue-600 hover:underline"
                        >
                          {c.active ? 'Deactivate' : 'Activate'}
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB: MODERATION */}
      {tab === 'moderation' && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-3 items-center">
            <select
              value={modType}
              onChange={(e) => setModType(e.target.value as ModerationType)}
              className="px-3 py-2 bg-white border border-gray-300 rounded-lg text-sm"
            >
              <option value="teams">Teams</option>
              <option value="submissions">Submissions</option>
              <option value="registrations">Registrations</option>
            </select>
            <input
              value={modEventId}
              onChange={(e) => setModEventId(e.target.value)}
              placeholder="Filter by Event ID (optional)"
              className="px-3 py-2 bg-white border border-gray-300 rounded-lg text-sm"
            />
          </div>

          <div className="bg-white rounded-2xl border border-gray-200 overflow-x-auto shadow-sm">
            <table className="w-full text-sm text-left">
              <thead className="bg-gray-50 text-gray-600 text-xs uppercase border-b border-gray-200">
                <tr>
                  <th className="px-4 py-3">ID</th>
                  <th className="px-4 py-3">Event</th>
                  <th className="px-4 py-3">Label</th>
                  <th className="px-4 py-3">State</th>
                  <th className="px-4 py-3">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {modItems.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-gray-500">
                      No {modType} records found.
                    </td>
                  </tr>
                ) : (
                  modItems.map((item) => {
                    const id = String(item.id || item.teamId || item.submissionId || '');
                    const status = String(item.status || (item.flagged ? 'flagged' : 'ok'));
                    const label = String(item.teamName || item.title || item.fullName || item.email || id);
                    return (
                      <tr key={id} className="hover:bg-gray-50">
                        <td className="px-4 py-3 font-mono text-xs">{id}</td>
                        <td className="px-4 py-3 text-xs">{String(item.eventId || '')}</td>
                        <td className="px-4 py-3 font-medium text-gray-900">{label}</td>
                        <td className="px-4 py-3 capitalize">{status}</td>
                        <td className="px-4 py-3 flex flex-wrap gap-2">
                          {modType === 'teams' && (
                            <>
                              {item.status !== 'locked' && item.status !== 'submitted' && (
                                <button
                                  type="button"
                                  onClick={() => void handleModerate('lockTeam', id)}
                                  className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700 hover:underline"
                                >
                                  <Lock size={12} /> Lock
                                </button>
                              )}
                              {item.status === 'locked' && (
                                <button
                                  type="button"
                                  onClick={() => void handleModerate('unlockTeam', id)}
                                  className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:underline"
                                >
                                  <Unlock size={12} /> Unlock
                                </button>
                              )}
                            </>
                          )}
                          {modType === 'submissions' && (
                            <button
                              type="button"
                              onClick={() => void handleModerate(item.flagged ? 'unflagSubmission' : 'flagSubmission', id)}
                              className="inline-flex items-center gap-1 text-xs font-semibold text-red-600 hover:underline"
                            >
                              <Flag size={12} /> {item.flagged ? 'Unflag' : 'Flag'}
                            </button>
                          )}
                          {modType === 'registrations' && isAdmin && item.status !== 'cancelled' && (
                            <button
                              type="button"
                              onClick={() => void handleModerate('cancelRegistration', id)}
                              className="inline-flex items-center gap-1 text-xs font-semibold text-red-600 hover:underline"
                            >
                              <XCircle size={12} /> Cancel
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB: AUDIT LOGS (ADMIN ONLY) */}
      {tab === 'audit' && isAdmin && (
        <div className="bg-white rounded-2xl border border-gray-200 overflow-x-auto shadow-sm">
          <table className="w-full text-sm text-left">
            <thead className="bg-gray-50 text-gray-600 text-xs uppercase border-b border-gray-200">
              <tr>
                <th className="px-4 py-3">Time</th>
                <th className="px-4 py-3">Actor</th>
                <th className="px-4 py-3">Action</th>
                <th className="px-4 py-3">Summary</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {auditLogs.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-4 py-8 text-center text-gray-500">
                    No audit log entries yet.
                  </td>
                </tr>
              ) : (
                auditLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-gray-50">
                    <td className="px-4 py-3 text-xs text-gray-500 whitespace-nowrap">
                      {log.createdAtIso ? new Date(log.createdAtIso).toLocaleString('en-IN') : '—'}
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <span className="font-semibold">{log.actorEmail || log.actorUid}</span>
                      <span className="ml-1 uppercase text-gray-400">({log.actorRole})</span>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs">{log.action}</td>
                    <td className="px-4 py-3 text-xs text-gray-700">{log.summary}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

export default AdminEventsPage;
