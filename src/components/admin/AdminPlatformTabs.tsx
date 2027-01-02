import React, { useCallback, useEffect, useState } from 'react';
import { Trash2, Award, CheckCircle2, Globe, Lock } from 'lucide-react';
import { platformService } from '../../services/platformService';
import type {
  CertificateType,
  EventResource,
  EventResultsRecord,
  IssuedCertificate,
  JudgeAssignment,
  JudgeScoreRecord,
  MentorProfile,
  ResourceCategory,
} from '../../types';

export type PlatformAdminTab = 'resources' | 'mentors' | 'judges' | 'results' | 'certificates';

interface Props {
  tab: PlatformAdminTab;
  isAdmin: boolean;
}

export const AdminPlatformTabs: React.FC<Props> = ({ tab, isAdmin }) => {
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  // Resources
  const [resources, setResources] = useState<EventResource[]>([]);
  const [rEventId, setREventId] = useState('');
  const [rTitle, setRTitle] = useState('');
  const [rDesc, setRDesc] = useState('');
  const [rCat, setRCat] = useState<ResourceCategory>('guide');
  const [rUrl, setRUrl] = useState('');

  // Mentors
  const [mentors, setMentors] = useState<MentorProfile[]>([]);
  const [mName, setMName] = useState('');
  const [mRole, setMRole] = useState('');
  const [mCompany, setMCompany] = useState('');
  const [mBio, setMBio] = useState('');
  const [mExpertise, setMExpertise] = useState('');
  const [mAvail, setMAvail] = useState('Flexible / On Request');
  const [mEventIds, setMEventIds] = useState('');

  // Judges
  const [judges, setJudges] = useState<JudgeAssignment[]>([]);
  const [scores, setScores] = useState<JudgeScoreRecord[]>([]);
  const [jEventId, setJEventId] = useState('');
  const [jEmail, setJEmail] = useState('');
  const [jName, setJName] = useState('');

  // Results
  const [resEventId, setResEventId] = useState('');
  const [results, setResults] = useState<(EventResultsRecord & { eventTitle?: string }) | null>(null);
  const [placements, setPlacements] = useState<Record<string, string>>({});

  // Certificates
  const [certs, setCerts] = useState<IssuedCertificate[]>([]);
  const [cEventId, setCEventId] = useState('');
  const [cUid, setCUid] = useState('');
  const [cName, setCName] = useState('');
  const [cType, setCType] = useState<CertificateType>('participation');
  const [cPlacement, setCPlacement] = useState('');

  const refresh = useCallback(async () => {
    setError('');
    try {
      if (tab === 'resources') {
        const res = await platformService.adminListResources();
        setResources(res.resources || []);
      } else if (tab === 'mentors') {
        const res = await platformService.adminListMentors();
        setMentors(res.mentors || []);
      } else if (tab === 'judges') {
        const res = await platformService.adminListJudges();
        setJudges(res.assignments || []);
        setScores(res.scores || []);
      } else if (tab === 'certificates') {
        const res = await platformService.adminListCertificates();
        setCerts(res.certificates || []);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load records.');
    }
  }, [tab]);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(async () => {
      if (!active) return;
      await refresh();
    });
    return () => {
      active = false;
    };
  }, [refresh]);

  const handleCreateResource = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(''); setNotice('');
    try {
      await platformService.adminCreateResource({
        eventId: rEventId.trim(),
        title: rTitle.trim(),
        description: rDesc.trim(),
        category: rCat,
        url: rUrl.trim(),
        published: true,
      });
      setRTitle(''); setRDesc(''); setRUrl('');
      setNotice('Resource created.');
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create resource.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateMentor = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(''); setNotice('');
    try {
      await platformService.adminCreateMentor({
        name: mName.trim(),
        role: mRole.trim(),
        company: mCompany.trim(),
        bio: mBio.trim(),
        expertise: mExpertise.split(',').map((s) => s.trim()).filter(Boolean),
        availability: mAvail.trim(),
        eventIds: mEventIds.split(',').map((s) => s.trim()).filter(Boolean),
      });
      setMName(''); setMRole(''); setMCompany(''); setMBio(''); setMExpertise(''); setMEventIds('');
      setNotice('Mentor added.');
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add mentor.');
    } finally {
      setBusy(false);
    }
  };

  const handleAssignJudge = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(''); setNotice('');
    try {
      await platformService.adminAssignJudge({
        eventId: jEventId.trim(),
        judgeEmail: jEmail.trim(),
        judgeName: jName.trim() || undefined,
      });
      setJEmail(''); setJName('');
      setNotice('Judge assigned and notified.');
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to assign judge.');
    } finally {
      setBusy(false);
    }
  };

  const handleLoadResults = async () => {
    if (!resEventId.trim()) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const res = await platformService.adminGetResults(resEventId.trim());
      setResults(res.results);
      const map: Record<string, string> = {};
      for (const entry of res.results.entries || []) {
        map[entry.submissionId] = entry.placement || '';
      }
      setPlacements(map);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to compute results.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveResults = async () => {
    if (!resEventId.trim()) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await platformService.adminSaveResults({ eventId: resEventId.trim(), placements, approved: true });
      setNotice('Results computed and approved.');
      await handleLoadResults();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save results.');
    } finally {
      setBusy(false);
    }
  };

  const handleTogglePublish = async (publish: boolean) => {
    if (!resEventId.trim()) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await platformService.adminPublishResults(resEventId.trim(), publish);
      setNotice(publish ? 'Results published and participants notified!' : 'Results unpublished.');
      await handleLoadResults();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update publication state.');
    } finally {
      setBusy(false);
    }
  };

  const handleIssueCert = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(''); setNotice('');
    try {
      const res = await platformService.adminIssueCertificate({
        eventId: cEventId.trim(),
        uid: cUid.trim(),
        recipientName: cName.trim() || undefined,
        type: cType,
        placementLabel: cPlacement.trim() || undefined,
      });
      setCUid(''); setCName(''); setCPlacement('');
      setNotice(`Certificate issued: ${res.certificate.certificateId}`);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to issue certificate.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      {error && <div className="p-3 rounded-xl bg-red-50 text-red-700 border border-red-200 text-xs">{error}</div>}
      {notice && <div className="p-3 rounded-xl bg-green-50 text-green-700 border border-green-200 text-xs">{notice}</div>}

      {tab === 'resources' && (
        <div className="space-y-5">
          {isAdmin && (
            <form onSubmit={handleCreateResource} className="bg-white rounded-2xl border border-gray-200 p-5 shadow-sm grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <input required value={rEventId} onChange={(e) => setREventId(e.target.value)} placeholder="Event ID *" className="px-3 py-2 border border-gray-300 rounded-lg text-sm font-mono" />
              <input required value={rTitle} onChange={(e) => setRTitle(e.target.value)} placeholder="Resource Title *" className="px-3 py-2 border border-gray-300 rounded-lg text-sm" />
              <select value={rCat} onChange={(e) => setRCat(e.target.value as ResourceCategory)} className="px-3 py-2 border border-gray-300 rounded-lg text-sm bg-white">
                <option value="guide">Guide</option><option value="pdf">PDF</option><option value="video">Video</option><option value="documentation">Documentation</option><option value="template">Template</option><option value="dataset">Dataset</option><option value="other">Other</option>
              </select>
              <input required type="url" value={rUrl} onChange={(e) => setRUrl(e.target.value)} placeholder="https:// resource URL *" className="px-3 py-2 border border-gray-300 rounded-lg text-sm sm:col-span-2" />
              <input value={rDesc} onChange={(e) => setRDesc(e.target.value)} placeholder="Short description" className="px-3 py-2 border border-gray-300 rounded-lg text-sm" />
              <button disabled={busy} className="px-4 py-2 bg-blue-600 text-white rounded-lg text-sm font-semibold hover:bg-blue-700 w-fit">Add Resource</button>
            </form>
          )}
          <div className="bg-white rounded-2xl border border-gray-200 overflow-x-auto shadow-sm">
            <table className="w-full text-sm text-left">
              <thead className="bg-gray-50 text-xs uppercase text-gray-600 border-b"><tr><th className="px-4 py-3">Title</th><th className="px-4 py-3">Event</th><th className="px-4 py-3">Category</th><th className="px-4 py-3">Actions</th></tr></thead>
              <tbody className="divide-y divide-gray-100">
                {resources.length === 0 ? <tr><td colSpan={4} className="px-4 py-6 text-center text-gray-500">No resources yet.</td></tr> : resources.map((r) => (
                  <tr key={r.id}>
                    <td className="px-4 py-3 font-semibold">{r.title}</td>
                    <td className="px-4 py-3 font-mono text-xs">{r.eventId}</td>
                    <td className="px-4 py-3 capitalize text-xs">{r.category}</td>
                    <td className="px-4 py-3">
                      {isAdmin && <button type="button" onClick={() => { if (window.confirm(`Delete resource "${r.title}"?`)) void platformService.adminDeleteResource(r.id).then(refresh); }} className="text-red-600 hover:underline text-xs inline-flex items-center gap-1"><Trash2 size={12} /> Delete</button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'mentors' && (
        <div className="space-y-5">
          {isAdmin && (
            <form onSubmit={handleCreateMentor} className="bg-white rounded-2xl border border-gray-200 p-5 shadow-sm grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <input required value={mName} onChange={(e) => setMName(e.target.value)} placeholder="Mentor Name *" className="px-3 py-2 border border-gray-300 rounded-lg text-sm" />
              <input value={mRole} onChange={(e) => setMRole(e.target.value)} placeholder="Role / Title" className="px-3 py-2 border border-gray-300 rounded-lg text-sm" />
              <input value={mCompany} onChange={(e) => setMCompany(e.target.value)} placeholder="Company" className="px-3 py-2 border border-gray-300 rounded-lg text-sm" />
              <input value={mExpertise} onChange={(e) => setMExpertise(e.target.value)} placeholder="Expertise (comma-sep)" className="px-3 py-2 border border-gray-300 rounded-lg text-sm" />
              <input value={mAvail} onChange={(e) => setMAvail(e.target.value)} placeholder="Availability" className="px-3 py-2 border border-gray-300 rounded-lg text-sm" />
              <input value={mEventIds} onChange={(e) => setMEventIds(e.target.value)} placeholder="Event IDs (comma-sep)" className="px-3 py-2 border border-gray-300 rounded-lg text-sm font-mono" />
              <textarea rows={2} value={mBio} onChange={(e) => setMBio(e.target.value)} placeholder="Short bio" className="px-3 py-2 border border-gray-300 rounded-lg text-sm sm:col-span-3" />
              <button disabled={busy} className="px-4 py-2 bg-blue-600 text-white rounded-lg text-sm font-semibold hover:bg-blue-700 w-fit">Add Mentor</button>
            </form>
          )}
          <div className="bg-white rounded-2xl border border-gray-200 overflow-x-auto shadow-sm">
            <table className="w-full text-sm text-left">
              <thead className="bg-gray-50 text-xs uppercase text-gray-600 border-b"><tr><th className="px-4 py-3">Name</th><th className="px-4 py-3">Expertise</th><th className="px-4 py-3">Availability</th><th className="px-4 py-3">Actions</th></tr></thead>
              <tbody className="divide-y divide-gray-100">
                {mentors.length === 0 ? <tr><td colSpan={4} className="px-4 py-6 text-center text-gray-500">No mentors yet.</td></tr> : mentors.map((m) => (
                  <tr key={m.id}>
                    <td className="px-4 py-3"><div className="font-semibold">{m.name}</div><div className="text-xs text-gray-500">{m.role} {m.company}</div></td>
                    <td className="px-4 py-3 text-xs">{m.expertise.join(', ')}</td>
                    <td className="px-4 py-3 text-xs">{m.availability}</td>
                    <td className="px-4 py-3">
                      {isAdmin && <button type="button" onClick={() => { if (window.confirm(`Delete mentor "${m.name}"?`)) void platformService.adminDeleteMentor(m.id).then(refresh); }} className="text-red-600 hover:underline text-xs inline-flex items-center gap-1"><Trash2 size={12} /> Delete</button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'judges' && (
        <div className="space-y-5">
          {isAdmin && (
            <form onSubmit={handleAssignJudge} className="bg-white rounded-2xl border border-gray-200 p-5 shadow-sm grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input required value={jEventId} onChange={(e) => setJEventId(e.target.value)} placeholder="Event ID *" className="px-3 py-2 border border-gray-300 rounded-lg text-sm font-mono" />
              <input required type="email" value={jEmail} onChange={(e) => setJEmail(e.target.value)} placeholder="Judge Email *" className="px-3 py-2 border border-gray-300 rounded-lg text-sm" />
              <input value={jName} onChange={(e) => setJName(e.target.value)} placeholder="Display Name (optional)" className="px-3 py-2 border border-gray-300 rounded-lg text-sm" />
              <button disabled={busy} className="px-4 py-2 bg-blue-600 text-white rounded-lg text-sm font-semibold hover:bg-blue-700 w-fit">Assign Judge</button>
            </form>
          )}
          <div className="bg-white rounded-2xl border border-gray-200 overflow-x-auto shadow-sm">
            <table className="w-full text-sm text-left">
              <thead className="bg-gray-50 text-xs uppercase text-gray-600 border-b"><tr><th className="px-4 py-3">Judge</th><th className="px-4 py-3">Event</th><th className="px-4 py-3">Scores</th><th className="px-4 py-3">Actions</th></tr></thead>
              <tbody className="divide-y divide-gray-100">
                {judges.length === 0 ? <tr><td colSpan={4} className="px-4 py-6 text-center text-gray-500">No judges assigned yet.</td></tr> : judges.map((j) => {
                  const jScores = scores.filter((s) => s.eventId === j.eventId && s.judgeUid === j.judgeUid);
                  return (
                    <tr key={j.id}>
                      <td className="px-4 py-3"><div className="font-semibold">{j.judgeName}</div><div className="text-xs text-gray-500">{j.judgeEmail}</div></td>
                      <td className="px-4 py-3 font-mono text-xs">{j.eventId}</td>
                      <td className="px-4 py-3 text-xs">{jScores.filter((s) => s.status === 'final').length} final / {jScores.length} total</td>
                      <td className="px-4 py-3">
                        {isAdmin && <button type="button" onClick={() => { if (window.confirm('Remove judge assignment?')) void platformService.adminRemoveJudge(j.id).then(refresh); }} className="text-red-600 hover:underline text-xs">Remove</button>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'results' && (
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border border-gray-200 p-5 shadow-sm flex flex-wrap gap-3 items-center">
            <input value={resEventId} onChange={(e) => setResEventId(e.target.value)} placeholder="Hackathon Event ID" className="px-3 py-2 border border-gray-300 rounded-lg text-sm font-mono" />
            <button type="button" disabled={busy} onClick={() => void handleLoadResults()} className="px-4 py-2 bg-gray-900 text-white rounded-lg text-sm font-semibold">Compute Preview</button>
            {isAdmin && results && (
              <>
                <button type="button" disabled={busy} onClick={() => void handleSaveResults()} className="px-4 py-2 bg-blue-600 text-white rounded-lg text-sm font-semibold inline-flex items-center gap-1.5">
                  <CheckCircle2 size={14} /> Approve & Save
                </button>
                <button type="button" disabled={busy || !results.approved} onClick={() => void handleTogglePublish(!results.resultsPublished)} className="px-4 py-2 bg-emerald-600 text-white rounded-lg text-sm font-semibold inline-flex items-center gap-1.5 disabled:opacity-40">
                  {results.resultsPublished ? <><Lock size={14} /> Unpublish</> : <><Globe size={14} /> Publish Results</>}
                </button>
              </>
            )}
          </div>
          {results && (
            <div className="bg-white rounded-2xl border border-gray-200 overflow-x-auto shadow-sm">
              <table className="w-full text-sm text-left">
                <thead className="bg-gray-50 text-xs uppercase text-gray-600 border-b"><tr><th className="px-4 py-3">Rank</th><th className="px-4 py-3">Project</th><th className="px-4 py-3">Judges</th><th className="px-4 py-3">Score</th><th className="px-4 py-3">Placement</th></tr></thead>
                <tbody className="divide-y divide-gray-100">
                  {results.entries.map((e) => (
                    <tr key={e.submissionId}>
                      <td className="px-4 py-3 font-bold">#{e.rank}</td>
                      <td className="px-4 py-3"><div className="font-semibold">{e.title}</div><div className="text-xs text-gray-500">{e.teamName}</div></td>
                      <td className="px-4 py-3 text-xs">{e.judgeCount}</td>
                      <td className="px-4 py-3 font-bold text-blue-600">{e.averageScore.toFixed(2)}</td>
                      <td className="px-4 py-3">
                        <select value={placements[e.submissionId] || ''} onChange={(ev) => setPlacements((p) => ({ ...p, [e.submissionId]: ev.target.value }))} className="px-2.5 py-1 border border-gray-300 rounded-lg text-xs bg-white">
                          <option value="">None</option><option value="winner">Winner</option><option value="runner_up">Runner-Up</option><option value="second_runner_up">2nd Runner-Up</option><option value="honorable_mention">Honorable Mention</option>
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {tab === 'certificates' && (
        <div className="space-y-5">
          {isAdmin && (
            <form onSubmit={handleIssueCert} className="bg-white rounded-2xl border border-gray-200 p-5 shadow-sm grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <input required value={cEventId} onChange={(e) => setCEventId(e.target.value)} placeholder="Event ID *" className="px-3 py-2 border border-gray-300 rounded-lg text-sm font-mono" />
              <input required value={cUid} onChange={(e) => setCUid(e.target.value)} placeholder="Recipient Firebase UID *" className="px-3 py-2 border border-gray-300 rounded-lg text-sm font-mono" />
              <input value={cName} onChange={(e) => setCName(e.target.value)} placeholder="Recipient Name (optional)" className="px-3 py-2 border border-gray-300 rounded-lg text-sm" />
              <select value={cType} onChange={(e) => setCType(e.target.value as CertificateType)} className="px-3 py-2 border border-gray-300 rounded-lg text-sm bg-white">
                <option value="participation">Participation</option><option value="winner">Winner</option><option value="runner_up">Runner-Up</option>
              </select>
              <input value={cPlacement} onChange={(e) => setCPlacement(e.target.value)} placeholder="Placement label (optional)" className="px-3 py-2 border border-gray-300 rounded-lg text-sm" />
              <button disabled={busy} className="px-4 py-2 bg-blue-600 text-white rounded-lg text-sm font-semibold hover:bg-blue-700 inline-flex items-center justify-center gap-1.5">
                <Award size={14} /> Issue Certificate
              </button>
            </form>
          )}
          <div className="bg-white rounded-2xl border border-gray-200 overflow-x-auto shadow-sm">
            <table className="w-full text-sm text-left">
              <thead className="bg-gray-50 text-xs uppercase text-gray-600 border-b"><tr><th className="px-4 py-3">Cert ID</th><th className="px-4 py-3">Recipient</th><th className="px-4 py-3">Event</th><th className="px-4 py-3">Type</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Action</th></tr></thead>
              <tbody className="divide-y divide-gray-100">
                {certs.length === 0 ? <tr><td colSpan={6} className="px-4 py-6 text-center text-gray-500">No certificates issued yet.</td></tr> : certs.map((c) => (
                  <tr key={c.certificateId}>
                    <td className="px-4 py-3 font-mono text-xs">{c.certificateId}</td>
                    <td className="px-4 py-3 font-semibold">{c.recipientName}</td>
                    <td className="px-4 py-3 text-xs">{c.eventId}</td>
                    <td className="px-4 py-3 capitalize text-xs">{c.type.replace('_', ' ')}</td>
                    <td className="px-4 py-3"><span className={`text-xs font-bold px-2 py-0.5 rounded-full ${c.revoked ? 'bg-red-100 text-red-700' : 'bg-green-100 text-green-700'}`}>{c.revoked ? 'Revoked' : 'Valid'}</span></td>
                    <td className="px-4 py-3">
                      {isAdmin && <button type="button" onClick={() => void platformService.adminToggleCertificateRevoke(c.certificateId, !c.revoked).then(refresh)} className="text-xs font-semibold text-blue-600 hover:underline">{c.revoked ? 'Restore' : 'Revoke'}</button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
