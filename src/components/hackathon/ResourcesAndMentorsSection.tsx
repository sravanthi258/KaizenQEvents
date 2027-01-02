import React, { useCallback, useEffect, useState } from 'react';
import { BookOpen, ExternalLink, Search, Users, Send, MessageSquare } from 'lucide-react';
import { platformService } from '../../services/platformService';
import type { EventResource, MentorProfile, MentorRequest } from '../../types';
import { Button } from '../ui';

interface Props {
  eventId: string;
}

const CATEGORIES = ['all', 'guide', 'pdf', 'video', 'documentation', 'template', 'dataset', 'other'];

export const ResourcesAndMentorsSection: React.FC<Props> = ({ eventId }) => {
  const [subTab, setSubTab] = useState<'resources' | 'mentors'>('resources');
  const [resources, setResources] = useState<EventResource[]>([]);
  const [mentors, setMentors] = useState<MentorProfile[]>([]);
  const [requests, setRequests] = useState<MentorRequest[]>([]);
  const [category, setCategory] = useState('all');
  const [search, setSearch] = useState('');
  const [selectedMentor, setSelectedMentor] = useState<MentorProfile | null>(null);
  const [topic, setTopic] = useState('');
  const [message, setMessage] = useState('');
  const [preferredSlot, setPreferredSlot] = useState('');
  const [replyMap, setReplyMap] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const [rRes, mRes, reqRes] = await Promise.all([
        platformService.getResources({ eventId, category, q: search }),
        platformService.getMentors({ eventId }),
        platformService.getMentorRequests(eventId).catch(() => ({ ok: true as const, requests: [] as MentorRequest[] })),
      ]);
      setResources(rRes.resources || []);
      setMentors(mRes.mentors || []);
      setRequests(reqRes.requests || []);
    } catch {
      // Keep UI clean if optional services aren't populated yet
    }
  }, [eventId, category, search]);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(async () => {
      if (!active) return;
      await loadData();
    });
    return () => {
      active = false;
    };
  }, [loadData]);

  const handleRequestSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedMentor) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await platformService.createMentorRequest({
        eventId,
        mentorId: selectedMentor.id,
        topic: topic.trim(),
        message: message.trim(),
        preferredSlot: preferredSlot.trim() || undefined,
      });
      setTopic('');
      setMessage('');
      setPreferredSlot('');
      setSelectedMentor(null);
      setNotice('Mentor support request submitted!');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send mentor request.');
    } finally {
      setBusy(false);
    }
  };

  const handleReply = async (requestId: string) => {
    const text = (replyMap[requestId] || '').trim();
    if (text.length < 2) return;
    setBusy(true);
    setError('');
    try {
      await platformService.updateMentorRequest({ requestId, reply: text });
      setReplyMap((p) => ({ ...p, [requestId]: '' }));
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to post reply.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="bg-white rounded-2xl border border-[#E8EAED] shadow-sm p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E8EAED] pb-4">
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setSubTab('resources')}
            className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold transition ${
              subTab === 'resources' ? 'bg-[#4285F4] text-white' : 'bg-[#F8F9FA] text-[#5F6368] hover:bg-[#E8EAED]'
            }`}
          >
            <BookOpen size={14} /> Resources ({resources.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('mentors')}
            className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold transition ${
              subTab === 'mentors' ? 'bg-[#4285F4] text-white' : 'bg-[#F8F9FA] text-[#5F6368] hover:bg-[#E8EAED]'
            }`}
          >
            <Users size={14} /> Mentors & Support ({mentors.length})
          </button>
        </div>
      </div>

      {error && <div className="p-3 rounded-xl bg-[#FFEBEE] text-[#C62828] border border-[#FFCDD2] text-xs">{error}</div>}
      {notice && <div className="p-3 rounded-xl bg-[#E6F4EA] text-[#2E7D32] border border-[#C8E6C9] text-xs">{notice}</div>}

      {subTab === 'resources' ? (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2.5">
            <div className="relative flex-1 min-w-[180px]">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#9AA0A6]" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search guides, PDFs, videos..."
                className="w-full pl-9 pr-3 py-2 border border-[#E8EAED] rounded-xl text-xs"
              />
            </div>
            <select value={category} onChange={(e) => setCategory(e.target.value)} className="px-3 py-2 border border-[#E8EAED] rounded-xl text-xs bg-white capitalize">
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>{c === 'all' ? 'All Categories' : c}</option>
              ))}
            </select>
          </div>
          {resources.length === 0 ? (
            <p className="text-xs text-[#5F6368] text-center py-6">No resources published for this event yet.</p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {resources.map((r) => (
                <div key={r.id} className="p-4 rounded-xl border border-[#E8EAED] bg-[#FAFAFA] space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <p className="font-bold text-sm text-[#1A1A2E]">{r.title}</p>
                    <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-[#EBF3FF] text-[#4285F4]">
                      {r.category}
                    </span>
                  </div>
                  {r.description && <p className="text-xs text-[#5F6368]">{r.description}</p>}
                  {r.url?.startsWith('https://') && (
                    <a href={r.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs font-semibold text-[#4285F4] hover:underline">
                      Open Resource <ExternalLink size={12} />
                    </a>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-5">
          {mentors.length === 0 ? (
            <p className="text-xs text-[#5F6368] text-center py-6">No mentors are currently assigned to this event.</p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {mentors.map((m) => (
                <div key={m.id} className="p-4 rounded-xl border border-[#E8EAED] bg-[#FAFAFA] space-y-2">
                  <p className="font-bold text-sm text-[#1A1A2E]">{m.name}</p>
                  <p className="text-xs text-[#5F6368]">{m.role}{m.company ? ` @ ${m.company}` : ''}</p>
                  {m.expertise.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {m.expertise.map((e) => (
                        <span key={e} className="text-[10px] font-medium bg-white border border-[#E8EAED] px-2 py-0.5 rounded-full">{e}</span>
                      ))}
                    </div>
                  )}
                  <p className="text-[11px] text-[#34A853] font-semibold">Availability: {m.availability}</p>
                  <Button type="button" variant="secondary" size="sm" onClick={() => setSelectedMentor(m)}>
                    <Send size={12} className="mr-1" /> Request Support
                  </Button>
                </div>
              ))}
            </div>
          )}

          {selectedMentor && (
            <form onSubmit={handleRequestSubmit} className="p-4 rounded-xl bg-[#EBF3FF]/50 border border-[#BFDBFE] space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-[#1A1A2E]">Request Guidance from {selectedMentor.name}</h3>
                <button type="button" onClick={() => setSelectedMentor(null)} className="text-xs font-semibold text-[#5F6368]">Cancel</button>
              </div>
              <input required minLength={3} value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="Topic (e.g. RAG architecture review)" className="w-full px-3 py-2 bg-white border border-[#E8EAED] rounded-lg text-xs" />
              <textarea required minLength={10} rows={3} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Describe your blocker or question..." className="w-full px-3 py-2 bg-white border border-[#E8EAED] rounded-lg text-xs" />
              <input value={preferredSlot} onChange={(e) => setPreferredSlot(e.target.value)} placeholder="Preferred slot (optional, e.g. 5 PM – 6 PM IST)" className="w-full px-3 py-2 bg-white border border-[#E8EAED] rounded-lg text-xs" />
              <Button type="submit" variant="primary" size="sm" loading={busy} disabled={busy}>Send Request</Button>
            </form>
          )}

          {requests.length > 0 && (
            <div className="space-y-2.5 pt-3 border-t border-[#E8EAED]">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#5F6368] flex items-center gap-1.5">
                <MessageSquare size={13} /> Support Requests ({requests.length})
              </h3>
              {requests.map((req) => (
                <div key={req.id} className="p-3.5 rounded-xl border border-[#E8EAED] bg-[#F8F9FA] space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="font-bold text-[#1A1A2E]">{req.topic} → {req.mentorName}</span>
                    <span className="uppercase text-[10px] font-bold px-2 py-0.5 rounded-full bg-white border border-[#E8EAED]">{req.status}</span>
                  </div>
                  <p className="text-[#5F6368]">{req.message}</p>
                  {req.replies?.map((rep) => (
                    <div key={rep.id} className="p-2 rounded-lg bg-white border border-[#E8EAED]">
                      <span className="font-semibold text-[#1A1A2E]">{rep.authorName} ({rep.authorRole}): </span>
                      <span className="text-[#3C4043]">{rep.message}</span>
                    </div>
                  ))}
                  <div className="flex gap-2 pt-1">
                    <input
                      value={replyMap[req.id] || ''}
                      onChange={(e) => setReplyMap((p) => ({ ...p, [req.id]: e.target.value }))}
                      placeholder="Write a reply..."
                      className="flex-1 px-2.5 py-1.5 bg-white border border-[#E8EAED] rounded-lg text-xs"
                    />
                    <Button type="button" variant="secondary" size="sm" disabled={busy} onClick={() => void handleReply(req.id)}>Reply</Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
