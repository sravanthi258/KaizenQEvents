import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  CalendarPlus,
  Tag,
  ShieldAlert,
  ScrollText,
  Megaphone,
  RefreshCw,
  AlertCircle,
  CheckCircle2,
  Lock,
  Unlock,
  Flag,
  XCircle,
  Pencil,
  Pin,
  Eye,
  RotateCcw,
  ExternalLink,
  X,
  BookOpen,
  Users,
  Gavel,
  Trophy,
  Award,
  Trash2,
  Globe,
  Star,
} from 'lucide-react';
import { AdminPlatformTabs, type PlatformAdminTab } from '../../components/admin/AdminPlatformTabs';
import { useAdminAuth } from '../../context/AdminAuthContext';
import {
  adminApiService,
  type AdminAuditLog,
  type AdminCoupon,
  type AdminEventInput,
  type ModerationAction,
  type ModerationType,
  type SubmissionStatusFilter,
} from '../../services/adminApiService';
import type {
  AnnouncementPriority,
  AnnouncementRecord,
  AnnouncementScope,
  Event,
  EventMode,
  EventStatus,
  EventType,
} from '../../types';
import { SEO } from '../../components/SEO';

type AdminTab = 'events' | 'announcements' | 'coupons' | 'moderation' | 'audit' | PlatformAdminTab;

const PLATFORM_TABS = new Set<string>(['resources', 'mentors', 'judges', 'results', 'certificates']);

interface EventFormState {
  id: string;
  title: string;
  shortDescription: string;
  description: string;
  category: string;
  type: EventType;
  mode: EventMode;
  status: EventStatus;
  published: boolean;
  date: string;
  endDate: string;
  time: string;
  endTime: string;
  city: string;
  state: string;
  imageUrl: string;
  maxAttendees: string;
  isPaid: boolean;
  price: string;
  minTeamSize: string;
  maxTeamSize: string;
  allowSolo: boolean;
  themes: string;
  prizePool: string;
  registrationDeadline: string;
  submissionDeadline: string;
}

const EMPTY_EVENT_FORM: EventFormState = {
  id: '',
  title: '',
  shortDescription: '',
  description: '',
  category: 'Hackathon',
  type: 'hackathon',
  mode: 'online',
  status: 'Coming Soon',
  published: false,
  date: '',
  endDate: '',
  time: '',
  endTime: '',
  city: 'Online Mode',
  state: '',
  imageUrl: '',
  maxAttendees: '',
  isPaid: false,
  price: '',
  minTeamSize: '1',
  maxTeamSize: '4',
  allowSolo: true,
  themes: '',
  prizePool: '',
  registrationDeadline: '',
  submissionDeadline: '',
};

function toDateTimeLocalValue(iso?: string): string {
  if (!iso) return '';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '';
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function eventToForm(evt: Event): EventFormState {
  const hc = evt.hackathonConfig;
  return {
    id: evt.id,
    title: evt.title || '',
    shortDescription: evt.shortDescription || '',
    description: evt.description || '',
    category: evt.category || (evt.type === 'hackathon' ? 'Hackathon' : 'Workshop'),
    type: evt.type === 'hackathon' ? 'hackathon' : 'event',
    mode: evt.mode || 'online',
    status: evt.status || 'Coming Soon',
    published: evt.published === true,
    date: evt.date || '',
    endDate: evt.endDate || '',
    time: evt.time || '',
    endTime: evt.endTime || '',
    city: evt.city || 'Online Mode',
    state: evt.state || '',
    imageUrl: evt.imageUrl || '',
    maxAttendees: evt.maxAttendees ? String(evt.maxAttendees) : '',
    isPaid: evt.isPaid === true,
    price: evt.isPaid && evt.price !== undefined ? String(evt.price) : '',
    minTeamSize: hc?.minTeamSize ? String(hc.minTeamSize) : '1',
    maxTeamSize: hc?.maxTeamSize ? String(hc.maxTeamSize) : '4',
    allowSolo: hc?.allowSolo ?? true,
    themes: Array.isArray(hc?.themes) ? hc.themes.join(', ') : '',
    prizePool: hc?.prizePool || '',
    registrationDeadline: toDateTimeLocalValue(hc?.registrationDeadline),
    submissionDeadline: toDateTimeLocalValue(hc?.submissionDeadline),
  };
}

function buildEventPayload(form: EventFormState): AdminEventInput {
  const themes = form.themes
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);
  const minTeamSize = Math.max(1, Math.floor(Number(form.minTeamSize) || 1));
  const maxTeamSize = Math.max(minTeamSize, Math.floor(Number(form.maxTeamSize) || 4));

  return {
    id: form.id.trim(),
    title: form.title.trim(),
    shortDescription: form.shortDescription.trim(),
    description: form.description.trim(),
    category: form.category.trim() || (form.type === 'hackathon' ? 'Hackathon' : 'Workshop'),
    type: form.type,
    mode: form.mode,
    status: form.status,
    published: form.published,
    date: form.date.trim(),
    endDate: form.endDate.trim(),
    time: form.time.trim(),
    endTime: form.endTime.trim(),
    city: form.city.trim() || 'Online Mode',
    state: form.state.trim(),
    imageUrl: form.imageUrl.trim(),
    isPaid: form.isPaid,
    price: form.isPaid ? Number(form.price) : 0,
    maxAttendees: form.maxAttendees.trim() ? Math.floor(Number(form.maxAttendees)) : null,
    ...(form.type === 'hackathon'
      ? {
          hackathonConfig: {
            minTeamSize,
            maxTeamSize,
            allowSolo: minTeamSize === 1 ? form.allowSolo : false,
            ...(themes.length > 0 ? { themes } : {}),
            ...(form.prizePool.trim() ? { prizePool: form.prizePool.trim() } : {}),
            ...(form.registrationDeadline.trim()
              ? { registrationDeadline: new Date(form.registrationDeadline).toISOString() }
              : {}),
            ...(form.submissionDeadline.trim()
              ? { submissionDeadline: new Date(form.submissionDeadline).toISOString() }
              : {}),
          },
        }
      : {}),
  };
}

const EventFieldsGrid: React.FC<{
  form: EventFormState;
  setForm: React.Dispatch<React.SetStateAction<EventFormState>>;
  isEditing: boolean;
}> = ({ form, setForm, isEditing }) => {
  const update = <K extends keyof EventFormState>(key: K, value: EventFormState[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        <div>
          <label className="block text-[11px] font-semibold text-gray-600 mb-1">Event ID *</label>
          <input
            required
            disabled={isEditing}
            value={form.id}
            onChange={(e) => update('id', e.target.value)}
            placeholder="e.g. HACK_2027"
            className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm font-mono disabled:bg-gray-100"
          />
        </div>
        <div>
          <label className="block text-[11px] font-semibold text-gray-600 mb-1">Title *</label>
          <input
            required
            value={form.title}
            onChange={(e) => update('title', e.target.value)}
            placeholder="Event Title"
            className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
          />
        </div>
        <div>
          <label className="block text-[11px] font-semibold text-gray-600 mb-1">Category</label>
          <input
            value={form.category}
            onChange={(e) => update('category', e.target.value)}
            placeholder="Hackathon, Workshop, Bootcamp"
            className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
          />
        </div>
        <div>
          <label className="block text-[11px] font-semibold text-gray-600 mb-1">Type</label>
          <select
            value={form.type}
            onChange={(e) => update('type', e.target.value as EventType)}
            className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
          >
            <option value="event">Event / Bootcamp</option>
            <option value="hackathon">Hackathon</option>
          </select>
        </div>
        <div>
          <label className="block text-[11px] font-semibold text-gray-600 mb-1">Mode</label>
          <select
            value={form.mode}
            onChange={(e) => update('mode', e.target.value as EventMode)}
            className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
          >
            <option value="online">Online</option>
            <option value="offline">Offline</option>
            <option value="hybrid">Hybrid</option>
          </select>
        </div>
        <div>
          <label className="block text-[11px] font-semibold text-gray-600 mb-1">Status</label>
          <select
            value={form.status}
            onChange={(e) => update('status', e.target.value as EventStatus)}
            className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
          >
            <option value="Coming Soon">Coming Soon</option>
            <option value="Open">Open</option>
            <option value="Waitlist">Waitlist</option>
            <option value="Closed">Closed</option>
          </select>
        </div>
        <div>
          <label className="block text-[11px] font-semibold text-gray-600 mb-1">Start Date</label>
          <input
            type="date"
            value={form.date}
            onChange={(e) => update('date', e.target.value)}
            className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
          />
        </div>
        <div>
          <label className="block text-[11px] font-semibold text-gray-600 mb-1">End Date</label>
          <input
            type="date"
            value={form.endDate}
            onChange={(e) => update('endDate', e.target.value)}
            className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
          />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="block text-[11px] font-semibold text-gray-600 mb-1">Start Time</label>
            <input
              value={form.time}
              onChange={(e) => update('time', e.target.value)}
              placeholder="06:00 PM"
              className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-gray-600 mb-1">End Time</label>
            <input
              value={form.endTime}
              onChange={(e) => update('endTime', e.target.value)}
              placeholder="07:30 PM"
              className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
            />
          </div>
        </div>
        <div>
          <label className="block text-[11px] font-semibold text-gray-600 mb-1">City / Venue Label</label>
          <input
            value={form.city}
            onChange={(e) => update('city', e.target.value)}
            placeholder="Online Mode"
            className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
          />
        </div>
        <div>
          <label className="block text-[11px] font-semibold text-gray-600 mb-1">State / Platform</label>
          <input
            value={form.state}
            onChange={(e) => update('state', e.target.value)}
            placeholder="Google Meet / Zoom"
            className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
          />
        </div>
        <div>
          <label className="block text-[11px] font-semibold text-gray-600 mb-1">Max Attendees</label>
          <input
            type="number"
            min="1"
            value={form.maxAttendees}
            onChange={(e) => update('maxAttendees', e.target.value)}
            placeholder="Optional cap"
            className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
          />
        </div>
        <div className="sm:col-span-2">
          <label className="block text-[11px] font-semibold text-gray-600 mb-1">Image URL (https://)</label>
          <input
            type="url"
            value={form.imageUrl}
            onChange={(e) => update('imageUrl', e.target.value)}
            placeholder="https://..."
            className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
          />
        </div>
        <div className="flex items-center gap-3 text-sm pt-4">
          <label className="inline-flex items-center gap-1.5">
            <input
              type="checkbox"
              checked={form.published}
              onChange={(e) => update('published', e.target.checked)}
            />
            Published
          </label>
          <label className="inline-flex items-center gap-1.5">
            <input
              type="checkbox"
              checked={form.isPaid}
              onChange={(e) => update('isPaid', e.target.checked)}
            />
            Paid
          </label>
          {form.isPaid && (
            <input
              required
              type="number"
              min="1"
              step="any"
              value={form.price}
              onChange={(e) => update('price', e.target.value)}
              placeholder="INR"
              className="w-24 px-2 py-1 border border-gray-300 rounded-lg text-sm"
            />
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3">
        <div>
          <label className="block text-[11px] font-semibold text-gray-600 mb-1">Short Description</label>
          <input
            maxLength={280}
            value={form.shortDescription}
            onChange={(e) => update('shortDescription', e.target.value)}
            placeholder="Concise summary shown on event cards"
            className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
          />
        </div>
        <div>
          <label className="block text-[11px] font-semibold text-gray-600 mb-1">Full Description</label>
          <textarea
            rows={3}
            maxLength={5000}
            value={form.description}
            onChange={(e) => update('description', e.target.value)}
            placeholder="Detailed event description, rules, and highlights..."
            className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
          />
        </div>
      </div>

      {form.type === 'hackathon' && (
        <div className="p-4 rounded-xl bg-amber-50/60 border border-amber-200 space-y-3">
          <h3 className="text-xs font-bold uppercase tracking-wider text-amber-800">
            Hackathon Configuration
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-gray-600 mb-1">Min Team Size</label>
              <input
                type="number"
                min="1"
                max="20"
                value={form.minTeamSize}
                onChange={(e) => update('minTeamSize', e.target.value)}
                className="w-full px-3 py-2 bg-white border border-gray-300 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-gray-600 mb-1">Max Team Size</label>
              <input
                type="number"
                min="1"
                max="20"
                value={form.maxTeamSize}
                onChange={(e) => update('maxTeamSize', e.target.value)}
                className="w-full px-3 py-2 bg-white border border-gray-300 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-gray-600 mb-1">Prize Pool</label>
              <input
                value={form.prizePool}
                onChange={(e) => update('prizePool', e.target.value)}
                placeholder="e.g. ₹50,000"
                className="w-full px-3 py-2 bg-white border border-gray-300 rounded-lg text-sm"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-semibold text-gray-600 mb-1">Tracks / Themes (comma-separated)</label>
              <input
                value={form.themes}
                onChange={(e) => update('themes', e.target.value)}
                placeholder="AI Agents, FinTech, HealthTech, Open Innovation"
                className="w-full px-3 py-2 bg-white border border-gray-300 rounded-lg text-sm"
              />
            </div>
            <div className="flex items-center pt-5">
              <label className="inline-flex items-center gap-1.5 text-sm">
                <input
                  type="checkbox"
                  checked={Number(form.minTeamSize) === 1 ? form.allowSolo : false}
                  disabled={Number(form.minTeamSize) > 1}
                  onChange={(e) => update('allowSolo', e.target.checked)}
                />
                Allow Solo Participation
              </label>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-gray-600 mb-1">Registration Deadline</label>
              <input
                type="datetime-local"
                value={form.registrationDeadline}
                onChange={(e) => update('registrationDeadline', e.target.value)}
                className="w-full px-3 py-2 bg-white border border-gray-300 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-gray-600 mb-1">Submission Deadline</label>
              <input
                type="datetime-local"
                value={form.submissionDeadline}
                onChange={(e) => update('submissionDeadline', e.target.value)}
                className="w-full px-3 py-2 bg-white border border-gray-300 rounded-lg text-sm"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

function isSafeHttpsUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' && parsed.hostname.includes('.');
  } catch {
    return false;
  }
}

const AdminEventsPage: React.FC = () => {
  const { isAdmin } = useAdminAuth();
  const [tab, setTab] = useState<AdminTab>('events');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [events, setEvents] = useState<Event[]>([]);
  const [announcements, setAnnouncements] = useState<AnnouncementRecord[]>([]);
  const [coupons, setCoupons] = useState<AdminCoupon[]>([]);
  const [auditLogs, setAuditLogs] = useState<AdminAuditLog[]>([]);
  const [modType, setModType] = useState<ModerationType>('teams');
  const [modEventId, setModEventId] = useState('');
  const [modSubStatus, setModSubStatus] = useState<SubmissionStatusFilter>('all');
  const [modItems, setModItems] = useState<Record<string, unknown>[]>([]);
  const [modHasMore, setModHasMore] = useState(false);
  const [modNextCursor, setModNextCursor] = useState<string | null>(null);
  const [modTruncated, setModTruncated] = useState(false);
  const [selectedSub, setSelectedSub] = useState<Record<string, unknown> | null>(null);
  const selectedSubRef = useRef<Record<string, unknown> | null>(null);
  useEffect(() => {
    selectedSubRef.current = selectedSub;
  }, [selectedSub]);
  const [modNote, setModNote] = useState('');
  const [subAuditLogs, setSubAuditLogs] = useState<AdminAuditLog[]>([]);
  const [subAuditHasMore, setSubAuditHasMore] = useState(false);
  const [subAuditNextCursor, setSubAuditNextCursor] = useState<string | null>(null);
  const [subAuditLoading, setSubAuditLoading] = useState(false);
  const [confirmReopenTarget, setConfirmReopenTarget] = useState<{
    id: string;
    title: string;
    note?: string;
  } | null>(null);

  // Event create/edit form states
  const [createForm, setCreateForm] = useState<EventFormState>(EMPTY_EVENT_FORM);
  const [editingEventId, setEditingEventId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<EventFormState>(EMPTY_EVENT_FORM);

  // Announcement create/edit states
  const [annTitle, setAnnTitle] = useState('');
  const [annBody, setAnnBody] = useState('');
  const [annScope, setAnnScope] = useState<AnnouncementScope>('general');
  const [annEventId, setAnnEventId] = useState('');
  const [annPriority, setAnnPriority] = useState<AnnouncementPriority>('normal');
  const [annPinned, setAnnPinned] = useState(false);
  const [annPublished, setAnnPublished] = useState(false);
  const [editingAnnId, setEditingAnnId] = useState<string | null>(null);

  // Create Coupon form state
  const [newCouponCode, setNewCouponCode] = useState('');
  const [newDiscountType, setNewDiscountType] = useState<'percent' | 'flat'>('percent');
  const [newDiscountValue, setNewDiscountValue] = useState('');
  const [newMaxUses, setNewMaxUses] = useState('');
  const [newEventIds, setNewEventIds] = useState('');

  const loadActiveTab = useCallback(async () => {
    if (PLATFORM_TABS.has(tab)) return;
    setLoading(true);
    setError('');
    try {
      if (tab === 'events') {
        const res = await adminApiService.listEvents();
        setEvents(res.events || []);
      } else if (tab === 'announcements') {
        const res = await adminApiService.listAnnouncements();
        setAnnouncements(res.announcements || []);
      } else if (tab === 'coupons' && isAdmin) {
        const res = await adminApiService.listCoupons();
        setCoupons(res.coupons || []);
      } else if (tab === 'moderation') {
        const res = await adminApiService.listModeration(
          modType,
          modEventId,
          50,
          modType === 'submissions' ? modSubStatus : undefined
        );
        const items = res.items || [];
        setModItems(items);
        setModHasMore(Boolean(res.hasMore));
        setModNextCursor(res.nextCursor ?? null);
        setModTruncated(Boolean(res.truncated));

        // Keep an open submission detail modal synchronized when clicking Refresh,
        // regardless of active filters or which page the submission came from.
        const currentSel = selectedSubRef.current;
        if (modType === 'submissions' && currentSel) {
          const selId = String(currentSel.id || currentSel.submissionId || '');
          const foundInPage = items.find(
            (item) => String(item.id || item.submissionId || '') === selId
          );
          if (foundInPage) {
            setSelectedSub(foundInPage);
          } else if (selId) {
            const lookup = await adminApiService.getSubmissionById(selId);
            if (lookup.targetFound && lookup.submission) {
              setSelectedSub(lookup.submission);
            } else {
              setSelectedSub(null);
              setNotice(`Submission "${selId}" no longer exists or was deleted.`);
            }
          }
        }
      } else if (tab === 'audit' && isAdmin) {
        const res = await adminApiService.listAuditLogs();
        setAuditLogs(res.logs || []);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load management data.');
    } finally {
      setLoading(false);
    }
  }, [tab, isAdmin, modType, modEventId, modSubStatus]);

  useEffect(() => {
    if (PLATFORM_TABS.has(tab)) return;
    let active = true;
    const run = async () => {
      try {
        if (tab === 'events') {
          const res = await adminApiService.listEvents();
          if (active) setEvents(res.events || []);
        } else if (tab === 'announcements') {
          const res = await adminApiService.listAnnouncements();
          if (active) setAnnouncements(res.announcements || []);
        } else if (tab === 'coupons' && isAdmin) {
          const res = await adminApiService.listCoupons();
          if (active) setCoupons(res.coupons || []);
        } else if (tab === 'moderation') {
          const res = await adminApiService.listModeration(
            modType,
            modEventId,
            50,
            modType === 'submissions' ? modSubStatus : undefined
          );
          if (active) {
            setModItems(res.items || []);
            setModHasMore(Boolean(res.hasMore));
            setModNextCursor(res.nextCursor ?? null);
            setModTruncated(Boolean(res.truncated));
          }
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
  }, [tab, isAdmin, modType, modEventId, modSubStatus]);

  const handleCreateEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      await adminApiService.createEvent(buildEventPayload(createForm));
      setCreateForm(EMPTY_EVENT_FORM);
      setNotice('Event created and logged to audit trail.');
      await loadActiveTab();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create event.');
    }
  };

  const handleStartEditEvent = (evt: Event) => {
    setEditingEventId(evt.id);
    setEditForm(eventToForm(evt));
    setError('');
    setNotice('');
  };

  const handleUpdateEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingEventId) return;
    setError('');
    setNotice('');
    try {
      await adminApiService.updateEvent(buildEventPayload(editForm));
      setNotice(`Event "${editingEventId}" updated and logged to audit trail.`);
      setEditingEventId(null);
      await loadActiveTab();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update event.');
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

  const handleDeleteEvent = async (evt: Event) => {
    if (!window.confirm(`Delete event "${evt.title}" (${evt.id})? Existing registrations and teams are NOT removed.`)) {
      return;
    }
    setError('');
    setNotice('');
    try {
      await adminApiService.deleteEvent(evt.id);
      setNotice(`Event "${evt.id}" deleted and logged to audit trail.`);
      await loadActiveTab();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete event.');
    }
  };

  const resetAnnForm = () => {
    setEditingAnnId(null);
    setAnnTitle('');
    setAnnBody('');
    setAnnScope('general');
    setAnnEventId('');
    setAnnPriority('normal');
    setAnnPinned(false);
    setAnnPublished(false);
  };

  const handleSaveAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      if (editingAnnId) {
        await adminApiService.updateAnnouncement({
          id: editingAnnId,
          title: annTitle.trim(),
          body: annBody.trim(),
          scope: annScope,
          eventId: annScope === 'event' ? annEventId.trim() : null,
          priority: annPriority,
          pinned: annPinned,
          published: annPublished,
        });
        setNotice('Announcement updated and logged to audit trail.');
      } else {
        await adminApiService.createAnnouncement({
          title: annTitle.trim(),
          body: annBody.trim(),
          scope: annScope,
          eventId: annScope === 'event' ? annEventId.trim() : null,
          priority: annPriority,
          pinned: annPinned,
          published: annPublished,
        });
        setNotice('Announcement created and logged to audit trail.');
      }
      resetAnnForm();
      await loadActiveTab();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save announcement.');
    }
  };

  const handleEditAnnouncement = (ann: AnnouncementRecord) => {
    setEditingAnnId(ann.id);
    setAnnTitle(ann.title);
    setAnnBody(ann.body);
    setAnnScope(ann.scope);
    setAnnEventId(ann.eventId || '');
    setAnnPriority(ann.priority);
    setAnnPinned(ann.pinned);
    setAnnPublished(ann.published === true);
    setError('');
    setNotice('');
  };

  const handleToggleAnnouncement = async (
    ann: AnnouncementRecord,
    field: 'published' | 'pinned'
  ) => {
    setError('');
    setNotice('');
    try {
      await adminApiService.updateAnnouncement({
        id: ann.id,
        [field]: field === 'published' ? !(ann.published === true) : !ann.pinned,
      });
      setNotice(`Announcement "${ann.title}" updated.`);
      await loadActiveTab();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update announcement.');
    }
  };

  const handleDeleteAnnouncement = async (ann: AnnouncementRecord) => {
    if (!window.confirm(`Delete announcement "${ann.title}"?`)) {
      return;
    }
    setError('');
    setNotice('');
    try {
      await adminApiService.deleteAnnouncement(ann.id);
      setNotice(`Announcement "${ann.title}" deleted and logged to audit trail.`);
      await loadActiveTab();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete announcement.');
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

  const loadSubmissionAudit = async (submissionId: string, cursor?: string | null) => {
    if (!isAdmin) return;
    setSubAuditLoading(true);
    try {
      const res = await adminApiService.listAuditLogs({
        limit: 25,
        targetType: 'submission',
        targetId: submissionId,
        cursor: cursor || undefined,
      });
      const fetched = res.logs || [];
      setSubAuditLogs((prev) => (cursor ? [...prev, ...fetched] : fetched));
      setSubAuditHasMore(Boolean(res.hasMore));
      setSubAuditNextCursor(res.nextCursor ?? null);
    } catch {
      if (!cursor) {
        setSubAuditLogs([]);
        setSubAuditHasMore(false);
        setSubAuditNextCursor(null);
      }
    } finally {
      setSubAuditLoading(false);
    }
  };

  const handleLoadMoreModeration = async () => {
    if (!modHasMore || !modNextCursor) return;
    setLoading(true);
    setError('');
    try {
      const res = await adminApiService.listModeration(
        modType,
        modEventId,
        50,
        modType === 'submissions' ? modSubStatus : undefined,
        modNextCursor
      );
      setModItems((prev) => {
        const seen = new Set(prev.map((i) => String(i.id || i.submissionId || i.teamId || '')));
        const next = (res.items || []).filter(
          (i) => !seen.has(String(i.id || i.submissionId || i.teamId || ''))
        );
        return [...prev, ...next];
      });
      setModHasMore(Boolean(res.hasMore));
      setModNextCursor(res.nextCursor ?? null);
      setModTruncated(Boolean(res.truncated));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load more records.');
    } finally {
      setLoading(false);
    }
  };

  const handleOpenSubmission = (item: Record<string, unknown>) => {
    const id = String(item.id || item.submissionId || '');
    setSelectedSub(item);
    setModNote('');
    setSubAuditLogs([]);
    setSubAuditHasMore(false);
    setSubAuditNextCursor(null);
    void loadSubmissionAudit(id);
  };

  const handleRequestReopen = (item: Record<string, unknown>, note?: string) => {
    const id = String(item.id || item.submissionId || '');
    const title = String(item.title || 'Untitled Submission');
    setConfirmReopenTarget({ id, title, note: note?.trim() || undefined });
  };

  const handleModerate = async (
    action: ModerationAction,
    targetId: string,
    note?: string
  ) => {
    setError('');
    setNotice('');
    try {
      const res = await adminApiService.moderate({
        action,
        targetId,
        note: note?.trim() || undefined,
      });
      setConfirmReopenTarget(null);
      setModNote('');

      // Immediately sync open modal from the authoritative server response,
      // even if the active table filter now excludes the updated record.
      if (res.submission && selectedSub && String(selectedSub.id || selectedSub.submissionId || '') === targetId) {
        setSelectedSub(res.submission);
      }

      const listRes = await adminApiService.listModeration(
        modType,
        modEventId,
        50,
        modType === 'submissions' ? modSubStatus : undefined
      );
      setModItems(listRes.items || []);
      setModHasMore(Boolean(listRes.hasMore));
      setModNextCursor(listRes.nextCursor ?? null);
      setModTruncated(Boolean(listRes.truncated));

      const stillVisible = (listRes.items || []).some(
        (item) => String(item.id || item.submissionId || '') === targetId
      );
      const filterNote =
        modType === 'submissions' && modSubStatus !== 'all' && !stillVisible
          ? ' (No longer matches the active status filter.)'
          : '';
      setNotice(`Moderation action "${action}" applied to "${targetId}".${filterNote}`);

      if (selectedSub && String(selectedSub.id || selectedSub.submissionId || '') === targetId) {
        void loadSubmissionAudit(targetId);
      }
    } catch (err) {
      setConfirmReopenTarget(null);
      setError(err instanceof Error ? err.message : 'Moderation action failed.');
    }
  };

  const renderSubmissionBadges = (item: Record<string, unknown>) => {
    const effStatus = item.submissionStatus === 'draft' ? 'draft' : 'final';
    const isLocked = item.locked === true;
    const isReopened = effStatus === 'draft' && item.reopened === true;
    const isFlagged = item.flagged === true;
    return (
      <div className="flex flex-wrap items-center gap-1.5">
        {isLocked && (
          <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full bg-red-100 text-red-700">
            <Lock size={10} /> Locked
          </span>
        )}
        {effStatus === 'final' ? (
          <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full bg-green-100 text-green-700">
            <CheckCircle2 size={10} /> Final Submitted
          </span>
        ) : isReopened ? (
          <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">
            <RotateCcw size={10} /> Reopened
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full bg-blue-100 text-blue-700">
            Draft
          </span>
        )}
        {isFlagged && (
          <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full bg-orange-100 text-orange-700">
            <Flag size={10} /> Flagged
          </span>
        )}
      </div>
    );
  };

  const tabs: { id: AdminTab; label: string; icon: React.ReactNode; adminOnly?: boolean }[] = [
    { id: 'events', label: 'Events & Hackathons', icon: <CalendarPlus size={15} /> },
    { id: 'announcements', label: 'Announcements', icon: <Megaphone size={15} /> },
    { id: 'resources', label: 'Resources', icon: <BookOpen size={15} /> },
    { id: 'mentors', label: 'Mentors', icon: <Users size={15} /> },
    { id: 'judges', label: 'Judges', icon: <Gavel size={15} />, adminOnly: true },
    { id: 'results', label: 'Results', icon: <Trophy size={15} />, adminOnly: true },
    { id: 'certificates', label: 'Certificates', icon: <Award size={15} />, adminOnly: true },
    { id: 'coupons', label: 'Coupons', icon: <Tag size={15} />, adminOnly: true },
    { id: 'moderation', label: 'Moderation', icon: <ShieldAlert size={15} /> },
    { id: 'audit', label: 'Audit Logs', icon: <ScrollText size={15} />, adminOnly: true },
  ];

  return (
    <div className="space-y-6">
      <SEO title="Events & Moderation | Admin | Kaizen Q" description="Manage events, announcements, coupons, teams, and submissions." noindex={true} />

      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Events, Announcements & Moderation</h1>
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
          {isAdmin && editingEventId && (
            <form onSubmit={handleUpdateEvent} className="bg-blue-50/40 rounded-2xl border border-blue-200 p-5 shadow-sm space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-bold text-gray-900">Edit Event: <span className="font-mono text-blue-700">{editingEventId}</span></h2>
                <button
                  type="button"
                  onClick={() => setEditingEventId(null)}
                  className="text-xs font-semibold text-gray-600 hover:underline"
                >
                  Cancel
                </button>
              </div>
              <EventFieldsGrid form={editForm} setForm={setEditForm} isEditing={true} />
              <div className="flex gap-2">
                <button
                  type="submit"
                  className="px-4 py-2 bg-blue-600 text-white rounded-lg text-sm font-semibold hover:bg-blue-700"
                >
                  Save Changes
                </button>
                <button
                  type="button"
                  onClick={() => setEditingEventId(null)}
                  className="px-4 py-2 bg-white border border-gray-300 text-gray-700 rounded-lg text-sm font-semibold hover:bg-gray-50"
                >
                  Cancel
                </button>
              </div>
            </form>
          )}

          {isAdmin && !editingEventId && (
            <form onSubmit={handleCreateEvent} className="bg-white rounded-2xl border border-gray-200 p-5 shadow-sm space-y-4">
              <h2 className="font-bold text-gray-900">Create Event / Hackathon</h2>
              <EventFieldsGrid form={createForm} setForm={setCreateForm} isEditing={false} />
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
                  <th className="px-4 py-3">Dates</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Price</th>
                  <th className="px-4 py-3">Published</th>
                  {isAdmin && <th className="px-4 py-3">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {events.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-8 text-center text-gray-500">
                      No Firestore events found.
                    </td>
                  </tr>
                ) : (
                  events.map((evt) => (
                    <tr key={evt.id} className="hover:bg-gray-50">
                      <td className="px-4 py-3 font-mono text-xs">{evt.id}</td>
                      <td className="px-4 py-3 font-semibold text-gray-900">{evt.title}</td>
                      <td className="px-4 py-3 text-xs text-gray-600 whitespace-nowrap">
                        {evt.date || '—'}{evt.endDate && evt.endDate !== evt.date ? ` → ${evt.endDate}` : ''}
                      </td>
                      <td className="px-4 py-3 capitalize">{evt.type || 'event'}</td>
                      <td className="px-4 py-3">{evt.status}</td>
                      <td className="px-4 py-3">{evt.isPaid ? `₹${evt.price ?? '—'}` : 'Free'}</td>
                      <td className="px-4 py-3">
                        <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${evt.published ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-600'}`}>
                          {evt.published ? 'Published' : 'Draft'}
                        </span>
                      </td>
                      {isAdmin && (
                        <td className="px-4 py-3 flex items-center gap-3">
                          <button
                            type="button"
                            onClick={() => handleStartEditEvent(evt)}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-gray-700 hover:text-blue-600"
                          >
                            <Pencil size={12} /> Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleToggleEventPublish(evt)}
                            className="text-xs font-semibold text-blue-600 hover:underline"
                          >
                            {evt.published ? 'Unpublish' : 'Publish'}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteEvent(evt)}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-red-600 hover:underline"
                          >
                            <Trash2 size={12} /> Delete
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

      {/* TAB: ANNOUNCEMENTS */}
      {tab === 'announcements' && (
        <div className="space-y-6">
          {isAdmin && (
            <form onSubmit={handleSaveAnnouncement} className="bg-white rounded-2xl border border-gray-200 p-5 shadow-sm space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-bold text-gray-900">
                  {editingAnnId ? 'Edit Announcement' : 'Create Announcement'}
                </h2>
                {editingAnnId && (
                  <button
                    type="button"
                    onClick={resetAnnForm}
                    className="text-xs font-semibold text-gray-600 hover:underline"
                  >
                    Cancel Edit
                  </button>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-semibold text-gray-600 mb-1">Title *</label>
                  <input
                    required
                    minLength={3}
                    maxLength={140}
                    value={annTitle}
                    onChange={(e) => setAnnTitle(e.target.value)}
                    placeholder="Announcement title"
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-gray-600 mb-1">Scope</label>
                  <select
                    value={annScope}
                    onChange={(e) => setAnnScope(e.target.value as AnnouncementScope)}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
                  >
                    <option value="general">General (All Students)</option>
                    <option value="event">Event-Specific</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-gray-600 mb-1">Priority</label>
                  <select
                    value={annPriority}
                    onChange={(e) => setAnnPriority(e.target.value as AnnouncementPriority)}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
                  >
                    <option value="normal">Normal</option>
                    <option value="important">Important</option>
                  </select>
                </div>
                {annScope === 'event' && (
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-semibold text-gray-600 mb-1">Event ID *</label>
                    <input
                      required
                      value={annEventId}
                      onChange={(e) => setAnnEventId(e.target.value)}
                      placeholder="e.g. HACK_2027"
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm font-mono"
                    />
                  </div>
                )}
                <div className="sm:col-span-4">
                  <label className="block text-[11px] font-semibold text-gray-600 mb-1">Message *</label>
                  <textarea
                    required
                    rows={3}
                    minLength={5}
                    maxLength={3000}
                    value={annBody}
                    onChange={(e) => setAnnBody(e.target.value)}
                    placeholder="Write the announcement details..."
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
                  />
                </div>
                <div className="sm:col-span-4 flex items-center gap-5 text-sm">
                  <label className="inline-flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={annPinned}
                      onChange={(e) => setAnnPinned(e.target.checked)}
                    />
                    Pin to top
                  </label>
                  <label className="inline-flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={annPublished}
                      onChange={(e) => setAnnPublished(e.target.checked)}
                    />
                    Publish immediately
                  </label>
                </div>
              </div>
              <button
                type="submit"
                className="px-4 py-2 bg-blue-600 text-white rounded-lg text-sm font-semibold hover:bg-blue-700"
              >
                {editingAnnId ? 'Save Announcement' : 'Create Announcement'}
              </button>
            </form>
          )}

          <div className="bg-white rounded-2xl border border-gray-200 overflow-x-auto shadow-sm">
            <table className="w-full text-sm text-left">
              <thead className="bg-gray-50 text-gray-600 text-xs uppercase border-b border-gray-200">
                <tr>
                  <th className="px-4 py-3">Title</th>
                  <th className="px-4 py-3">Scope</th>
                  <th className="px-4 py-3">Priority</th>
                  <th className="px-4 py-3">Status</th>
                  {isAdmin && <th className="px-4 py-3">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {announcements.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-gray-500">
                      No announcements created yet.
                    </td>
                  </tr>
                ) : (
                  announcements.map((ann) => (
                    <tr key={ann.id} className="hover:bg-gray-50">
                      <td className="px-4 py-3">
                        <p className="font-semibold text-gray-900 flex items-center gap-1.5">
                          {ann.pinned && <Pin size={12} className="text-blue-600" />}
                          {ann.title}
                        </p>
                        <p className="text-xs text-gray-500 line-clamp-1">{ann.body}</p>
                      </td>
                      <td className="px-4 py-3 text-xs">
                        {ann.scope === 'event' ? (ann.eventId || 'Event') : 'General'}
                      </td>
                      <td className="px-4 py-3 capitalize text-xs">{ann.priority}</td>
                      <td className="px-4 py-3">
                        <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${ann.published ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-600'}`}>
                          {ann.published ? 'Published' : 'Draft'}
                        </span>
                      </td>
                      {isAdmin && (
                        <td className="px-4 py-3 flex items-center gap-3 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handleEditAnnouncement(ann)}
                            className="text-xs font-semibold text-gray-700 hover:text-blue-600"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleToggleAnnouncement(ann, 'pinned')}
                            className="text-xs font-semibold text-amber-700 hover:underline"
                          >
                            {ann.pinned ? 'Unpin' : 'Pin'}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleToggleAnnouncement(ann, 'published')}
                            className="text-xs font-semibold text-blue-600 hover:underline"
                          >
                            {ann.published ? 'Unpublish' : 'Publish'}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteAnnouncement(ann)}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-red-600 hover:underline"
                          >
                            <Trash2 size={12} /> Delete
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
              onChange={(e) => {
                setModType(e.target.value as ModerationType);
                setSelectedSub(null);
              }}
              className="px-3 py-2 bg-white border border-gray-300 rounded-lg text-sm"
            >
              <option value="teams">Teams</option>
              <option value="submissions">Submissions</option>
              <option value="registrations">Registrations</option>
            </select>
            {modType === 'submissions' && (
              <select
                value={modSubStatus}
                onChange={(e) => setModSubStatus(e.target.value as SubmissionStatusFilter)}
                className="px-3 py-2 bg-white border border-gray-300 rounded-lg text-sm"
              >
                <option value="all">All Statuses</option>
                <option value="draft">Draft</option>
                <option value="final">Final Submitted</option>
                <option value="reopened">Reopened</option>
                <option value="locked">Locked</option>
              </select>
            )}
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
                  {modType === 'submissions' && <th className="px-4 py-3">Timestamps</th>}
                  <th className="px-4 py-3">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {modItems.length === 0 ? (
                  <tr>
                    <td colSpan={modType === 'submissions' ? 6 : 5} className="px-4 py-8 text-center text-gray-500">
                      No {modType} records found.
                    </td>
                  </tr>
                ) : (
                  modItems.map((item) => {
                    const id = String(item.id || item.teamId || item.submissionId || '');
                    const status = String(item.status || (item.flagged ? 'flagged' : 'ok'));
                    const label = String(item.teamName || item.title || item.fullName || item.email || id);
                    const effSubStatus = item.submissionStatus === 'draft' ? 'draft' : 'final';
                    const isSubLocked = item.locked === true;
                    return (
                      <tr key={id} className="hover:bg-gray-50">
                        <td className="px-4 py-3 font-mono text-xs">{id}</td>
                        <td className="px-4 py-3 text-xs">{String(item.eventId || '')}</td>
                        <td className="px-4 py-3 font-medium text-gray-900">
                          <div>{modType === 'submissions' ? String(item.title || 'Untitled Draft') : label}</div>
                          {modType === 'submissions' && (
                            <div className="text-xs text-gray-500 font-normal">
                              {String(item.teamName || item.teamId || '')} ·{' '}
                              {item.isPublic === true ? 'Public opt-in' : 'Private'}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 capitalize">
                          {modType === 'submissions' ? renderSubmissionBadges(item) : status}
                        </td>
                        {modType === 'submissions' && (
                          <td className="px-4 py-3 text-xs text-gray-500 whitespace-nowrap space-y-0.5">
                            <div>
                              Updated:{' '}
                              {typeof item.updatedAt === 'string'
                                ? new Date(item.updatedAt).toLocaleString('en-IN')
                                : '—'}
                            </div>
                            {typeof item.finalizedAt === 'string' && (
                              <div className="text-green-700">
                                Final: {new Date(item.finalizedAt).toLocaleString('en-IN')}
                              </div>
                            )}
                          </td>
                        )}
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap gap-2.5 items-center">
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
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleOpenSubmission(item)}
                                  className="inline-flex items-center gap-1 text-xs font-semibold text-gray-700 hover:text-blue-600"
                                >
                                  <Eye size={12} /> Details
                                </button>
                                {isAdmin && (
                                  <>
                                    {!isSubLocked ? (
                                      <button
                                        type="button"
                                        onClick={() => void handleModerate('lockSubmission', id)}
                                        className="inline-flex items-center gap-1 text-xs font-semibold text-red-700 hover:underline"
                                      >
                                        <Lock size={12} /> Lock
                                      </button>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() => void handleModerate('unlockSubmission', id)}
                                        className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:underline"
                                      >
                                        <Unlock size={12} /> Unlock
                                      </button>
                                    )}
                                    {effSubStatus === 'final' && (
                                      <button
                                        type="button"
                                        disabled={isSubLocked}
                                        title={isSubLocked ? 'Unlock submission first before reopening' : 'Reopen submission for corrections'}
                                        onClick={() => handleRequestReopen(item)}
                                        className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700 hover:underline disabled:opacity-40 disabled:cursor-not-allowed disabled:no-underline"
                                      >
                                        <RotateCcw size={12} /> Reopen
                                      </button>
                                    )}
                                  </>
                                )}
                                <button
                                  type="button"
                                  onClick={() => void handleModerate(item.flagged ? 'unflagSubmission' : 'flagSubmission', id)}
                                  className="inline-flex items-center gap-1 text-xs font-semibold text-orange-600 hover:underline"
                                >
                                  <Flag size={12} /> {item.flagged ? 'Unflag' : 'Flag'}
                                </button>
                              </>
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
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {modType === 'submissions' && (modHasMore || modTruncated) && (
            <div className="flex items-center justify-between gap-3 flex-wrap text-xs text-gray-600 bg-white border border-gray-200 rounded-xl px-4 py-2.5">
              <span>
                {modTruncated
                  ? 'Scan limit reached for this page; load more to continue checking older submissions.'
                  : 'More matching submissions are available.'}
              </span>
              {modHasMore && (
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => void handleLoadMoreModeration()}
                  className="px-3 py-1.5 rounded-lg bg-blue-600 text-white font-semibold hover:bg-blue-700 disabled:opacity-50"
                >
                  Load More
                </button>
              )}
            </div>
          )}

          {/* Submission Detail & Audit Drawer/Modal */}
          {modType === 'submissions' && selectedSub && (
            <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
              <div className="bg-white rounded-2xl border border-gray-200 shadow-xl max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-5">
                <div className="flex items-start justify-between gap-4 border-b border-gray-100 pb-4">
                  <div className="space-y-1.5 min-w-0">
                    <h2 className="text-lg font-bold text-gray-900">
                      {String(selectedSub.title || 'Untitled Draft')}
                    </h2>
                    <p className="text-xs text-gray-500 font-mono break-all">
                      {String(selectedSub.id || selectedSub.submissionId || '')}
                    </p>
                    {renderSubmissionBadges(selectedSub)}
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedSub(null)}
                    className="p-1.5 rounded-lg text-gray-500 hover:bg-gray-100"
                    aria-label="Close submission details"
                  >
                    <X size={18} />
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs bg-gray-50 p-4 rounded-xl border border-gray-200">
                  <div><span className="font-semibold text-gray-600">Team:</span> {String(selectedSub.teamName || selectedSub.teamId || '—')}</div>
                  <div><span className="font-semibold text-gray-600">Track:</span> {String(selectedSub.track || '—')}</div>
                  <div><span className="font-semibold text-gray-600">Visibility:</span> {selectedSub.isPublic === true ? 'Public opt-in (Stage 2C)' : 'Private (default)'}</div>
                  <div><span className="font-semibold text-gray-600">Event ID:</span> <span className="font-mono">{String(selectedSub.eventId || '—')}</span></div>
                  <div><span className="font-semibold text-gray-600">Created:</span> {typeof selectedSub.submittedAt === 'string' ? new Date(selectedSub.submittedAt).toLocaleString('en-IN') : '—'}</div>
                  <div><span className="font-semibold text-gray-600">Updated:</span> {typeof selectedSub.updatedAt === 'string' ? new Date(selectedSub.updatedAt).toLocaleString('en-IN') : '—'}</div>
                  <div><span className="font-semibold text-gray-600">Finalized:</span> {typeof selectedSub.finalizedAt === 'string' ? new Date(selectedSub.finalizedAt).toLocaleString('en-IN') : '—'}</div>
                  <div><span className="font-semibold text-gray-600">Locked At:</span> {typeof selectedSub.lockedAt === 'string' ? new Date(selectedSub.lockedAt).toLocaleString('en-IN') : '—'}</div>
                  <div><span className="font-semibold text-gray-600">Reopened At:</span> {typeof selectedSub.reopenedAt === 'string' ? new Date(selectedSub.reopenedAt).toLocaleString('en-IN') : '—'}</div>
                  {typeof selectedSub.moderationNote === 'string' && selectedSub.moderationNote && (
                    <div className="sm:col-span-2"><span className="font-semibold text-gray-600">Moderation / Flag Note:</span> {selectedSub.moderationNote}</div>
                  )}
                  {typeof selectedSub.lockNote === 'string' && selectedSub.lockNote && (
                    <div className="sm:col-span-2"><span className="font-semibold text-gray-600">Lock Note:</span> {selectedSub.lockNote}</div>
                  )}
                  {typeof selectedSub.unlockNote === 'string' && selectedSub.unlockNote && (
                    <div className="sm:col-span-2"><span className="font-semibold text-gray-600">Unlock Note:</span> {selectedSub.unlockNote}</div>
                  )}
                  {typeof selectedSub.reopenNote === 'string' && selectedSub.reopenNote && (
                    <div className="sm:col-span-2"><span className="font-semibold text-gray-600">Reopen Note:</span> {selectedSub.reopenNote}</div>
                  )}
                </div>

                <div className="space-y-2">
                  <p className="text-xs font-bold uppercase text-gray-500">Tagline</p>
                  <p className="text-sm text-gray-800">{String(selectedSub.tagline || '—')}</p>
                  <p className="text-xs font-bold uppercase text-gray-500 pt-2">Description</p>
                  <p className="text-sm text-gray-700 whitespace-pre-line">{String(selectedSub.description || '—')}</p>
                </div>

                <div className="flex flex-wrap gap-3 text-xs">
                  {(['repoUrl', 'demoUrl', 'videoUrl', 'deckUrl'] as const).map((field) => {
                    const url = typeof selectedSub[field] === 'string' ? selectedSub[field] : '';
                    if (!url) return null;
                    const labelMap = {
                      repoUrl: 'Repository',
                      demoUrl: 'Live Demo',
                      videoUrl: 'Demo Video',
                      deckUrl: 'Pitch Deck',
                    };
                    if (!isSafeHttpsUrl(url)) {
                      return (
                        <span
                          key={field}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-red-200 bg-red-50 text-red-700 font-semibold"
                        >
                          {labelMap[field]}: blocked invalid URL scheme
                        </span>
                      );
                    }
                    return (
                      <a
                        key={field}
                        href={url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-blue-200 bg-blue-50 text-blue-700 font-semibold hover:underline"
                      >
                        {labelMap[field]} <ExternalLink size={12} />
                      </a>
                    );
                  })}
                </div>

                <div className="space-y-3 border-t border-gray-100 pt-4">
                  <label className="block text-xs font-semibold text-gray-600">
                    Optional Reason / Note (recorded in audit log)
                  </label>
                  <input
                    value={modNote}
                    onChange={(e) => setModNote(e.target.value)}
                    maxLength={300}
                    placeholder="e.g. Verified integrity / Reopened for README update"
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
                  />
                  <div className="flex flex-wrap gap-2">
                    {(() => {
                      const selId = String(selectedSub.id || selectedSub.submissionId || '');
                      const effStatus = selectedSub.submissionStatus === 'draft' ? 'draft' : 'final';
                      const locked = selectedSub.locked === true;
                      return (
                        <>
                          {isAdmin && !locked && (
                            <button
                              type="button"
                              onClick={() => void handleModerate('lockSubmission', selId, modNote)}
                              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-red-600 text-white hover:bg-red-700"
                            >
                              <Lock size={13} /> Lock Submission
                            </button>
                          )}
                          {isAdmin && locked && (
                            <button
                              type="button"
                              onClick={() => void handleModerate('unlockSubmission', selId, modNote)}
                              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-blue-600 text-white hover:bg-blue-700"
                            >
                              <Unlock size={13} /> Unlock Submission
                            </button>
                          )}
                          {isAdmin && effStatus === 'final' && (
                            <button
                              type="button"
                              disabled={locked}
                              title={locked ? 'Unlock submission first before reopening' : 'Reopen submission for corrections'}
                              onClick={() => handleRequestReopen(selectedSub, modNote)}
                              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-amber-600 text-white hover:bg-amber-700 disabled:opacity-40 disabled:cursor-not-allowed"
                            >
                              <RotateCcw size={13} /> Reopen for Corrections
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => void handleModerate(selectedSub.flagged ? 'unflagSubmission' : 'flagSubmission', selId, modNote)}
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-white border border-orange-300 text-orange-700 hover:bg-orange-50"
                          >
                            <Flag size={13} /> {selectedSub.flagged ? 'Unflag' : 'Flag'}
                          </button>
                          {isAdmin && effStatus === 'final' && (
                            <>
                              <button
                                type="button"
                                disabled={!selectedSub.isPublic && !selectedSub.showcaseApproved}
                                title={
                                  !selectedSub.isPublic && !selectedSub.showcaseApproved
                                    ? 'Team must opt in to public display first'
                                    : 'Approve or revoke public showcase visibility'
                                }
                                onClick={() =>
                                  void handleModerate(
                                    selectedSub.showcaseApproved ? 'revokeShowcase' : 'approveShowcase',
                                    selId,
                                    modNote
                                  )
                                }
                                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-40 disabled:cursor-not-allowed"
                              >
                                <Globe size={13} />{' '}
                                {selectedSub.showcaseApproved ? 'Revoke Showcase' : 'Approve Showcase'}
                              </button>
                              <button
                                type="button"
                                disabled={!selectedSub.showcaseApproved && !selectedSub.featured}
                                title="Feature approved project at the top of the public showcase"
                                onClick={() =>
                                  void handleModerate(
                                    selectedSub.featured ? 'unfeatureSubmission' : 'featureSubmission',
                                    selId,
                                    modNote
                                  )
                                }
                                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-purple-600 text-white hover:bg-purple-700 disabled:opacity-40 disabled:cursor-not-allowed"
                              >
                                <Star size={13} />{' '}
                                {selectedSub.featured ? 'Unfeature' : 'Feature'}
                              </button>
                            </>
                          )}
                        </>
                      );
                    })()}
                  </div>
                </div>

                {isAdmin && (
                  <div className="space-y-2 border-t border-gray-100 pt-4">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-gray-500">
                      Submission Audit History
                    </h3>
                    {subAuditLoading ? (
                      <p className="text-xs text-gray-400">Loading audit trail...</p>
                    ) : subAuditLogs.length === 0 ? (
                      <p className="text-xs text-gray-400">No admin actions recorded for this submission yet.</p>
                    ) : (
                      <div className="space-y-2">
                        {subAuditLogs.map((log) => (
                          <div key={log.id} className="text-xs p-2.5 rounded-lg bg-gray-50 border border-gray-200 space-y-0.5">
                            <div className="flex justify-between gap-2 flex-wrap">
                              <span className="font-mono font-semibold text-gray-800">{log.action}</span>
                              <span className="text-gray-400">{new Date(log.createdAtIso).toLocaleString('en-IN')}</span>
                            </div>
                            <div className="text-gray-600">{log.summary}</div>
                            <div className="text-gray-500">
                              By: {log.actorEmail || log.actorUid}
                              {log.metadata?.previousStatus !== undefined && log.metadata?.updatedStatus !== undefined && (
                                <span className="ml-2 font-mono">
                                  [{String(log.metadata.previousStatus)} → {String(log.metadata.updatedStatus)}]
                                </span>
                              )}
                            </div>
                          </div>
                        ))}
                        {subAuditHasMore && subAuditNextCursor && (
                          <button
                            type="button"
                            disabled={subAuditLoading}
                            onClick={() =>
                              void loadSubmissionAudit(
                                String(selectedSub.id || selectedSub.submissionId || ''),
                                subAuditNextCursor
                              )
                            }
                            className="w-full py-2 text-xs font-semibold text-blue-600 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 disabled:opacity-50"
                          >
                            {subAuditLoading ? 'Loading older history...' : 'Load Older History'}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Reopen Confirmation Dialog */}
          {confirmReopenTarget && (
            <div
              className="fixed inset-0 z-[60] bg-black/50 flex items-center justify-center p-4"
              role="dialog"
              aria-modal="true"
              aria-labelledby="confirm-reopen-title"
            >
              <div className="bg-white rounded-2xl border border-gray-200 shadow-xl max-w-md w-full p-6 space-y-4">
                <h3 id="confirm-reopen-title" className="text-lg font-bold text-gray-900">
                  Confirm Reopen Submission
                </h3>
                <p className="text-xs text-gray-600">
                  Reopening transitions this finalized submission back to <strong>Draft</strong> so
                  the team leader can make corrections and re-finalize, subject to the event&apos;s
                  submission deadline.
                </p>
                <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs space-y-1">
                  <p className="text-gray-900">
                    <strong>Submission:</strong> {confirmReopenTarget.title}
                  </p>
                  <p className="text-gray-600 font-mono break-all">{confirmReopenTarget.id}</p>
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-gray-600">
                    Optional Reason (recorded in audit log)
                  </label>
                  <input
                    value={confirmReopenTarget.note || ''}
                    onChange={(e) =>
                      setConfirmReopenTarget((prev) =>
                        prev ? { ...prev, note: e.target.value } : null
                      )
                    }
                    maxLength={300}
                    placeholder="e.g. Allow README / demo URL correction"
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
                  />
                </div>
                <div className="flex flex-wrap justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setConfirmReopenTarget(null)}
                    className="px-3.5 py-2 rounded-lg border border-gray-300 text-xs font-semibold text-gray-700 hover:bg-gray-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void handleModerate(
                        'reopenSubmission',
                        confirmReopenTarget.id,
                        confirmReopenTarget.note
                      )
                    }
                    className="px-3.5 py-2 rounded-lg bg-amber-600 text-white text-xs font-semibold hover:bg-amber-700"
                  >
                    Confirm Reopen
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* PLATFORM TABS: RESOURCES, MENTORS, JUDGES, RESULTS, CERTIFICATES */}
      {PLATFORM_TABS.has(tab) && (
        <AdminPlatformTabs tab={tab as PlatformAdminTab} isAdmin={isAdmin} />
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
                    <td className="px-4 py-3 text-xs text-gray-700">
                      <div>{log.summary}</div>
                      {log.metadata?.previousStatus !== undefined && log.metadata?.updatedStatus !== undefined && (
                        <div className="text-[11px] font-mono text-gray-500 mt-0.5">
                          Target: {log.targetId} · [{String(log.metadata.previousStatus)} → {String(log.metadata.updatedStatus)}]
                        </div>
                      )}
                    </td>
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
