import React, { useCallback, useEffect, useState } from 'react';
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
} from 'lucide-react';
import { useAdminAuth } from '../../context/AdminAuthContext';
import {
  adminApiService,
  type AdminAuditLog,
  type AdminCoupon,
  type AdminEventInput,
  type ModerationType,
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

type AdminTab = 'events' | 'announcements' | 'coupons' | 'moderation' | 'audit';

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
  const [modItems, setModItems] = useState<Record<string, unknown>[]>([]);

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
        } else if (tab === 'announcements') {
          const res = await adminApiService.listAnnouncements();
          if (active) setAnnouncements(res.announcements || []);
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
    { id: 'announcements', label: 'Announcements', icon: <Megaphone size={15} /> },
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
