import React, { useCallback, useEffect, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { RefreshCw, Download, Printer, TrendingUp, Users, Calendar, Award, FileCheck2 } from 'lucide-react';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, AreaChart, Area,
} from 'recharts';
import { platformService } from '../../services/platformService';
import type { AnalyticsOverview } from '../../types';

const AdminAnalyticsPage: React.FC = () => {
  const [data, setData] = useState<AnalyticsOverview | null>(null);
  const [eventId, setEventId] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchAnalytics = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await platformService.adminGetAnalytics({
        eventId: eventId.trim() || undefined,
        from: fromDate || undefined,
        to: toDate || undefined,
      });
      setData(res.analytics);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to fetch live analytics.');
    } finally {
      setIsLoading(false);
    }
  }, [eventId, fromDate, toDate]);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(async () => {
      if (!active) return;
      await fetchAnalytics();
    });
    return () => {
      active = false;
    };
  }, [fetchAnalytics]);

  const exportCsv = () => {
    if (!data) return;
    const headers = ['Event ID', 'Title', 'Type', 'Registrations', 'Teams', 'Submissions', 'Final Submissions', 'Scores', 'Certificates', 'Results Published'];
    const rows = data.eventBreakdown.map((e) => [
      e.eventId,
      `"${e.title.replace(/"/g, '""')}"`,
      e.type,
      e.registrations,
      e.teams,
      e.submissions,
      e.finalSubmissions,
      e.scores,
      e.certificates,
      e.resultsPublished ? 'Yes' : 'No',
    ]);
    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `kaizenq-analytics-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <Helmet>
        <title>Analytics | Admin | Kaizen Q</title>
      </Helmet>

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Live Platform Analytics</h1>
          <p className="text-gray-500 text-sm mt-1">Real-time Firestore calculations across events, teams, submissions, judging, results, and certificates.</p>
        </div>
        <div className="flex flex-wrap gap-2 print:hidden">
          <button type="button" onClick={exportCsv} disabled={!data} className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white border border-gray-200 rounded-xl text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50">
            <Download size={15} /> CSV
          </button>
          <button type="button" onClick={() => window.print()} disabled={!data} className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white border border-gray-200 rounded-xl text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50">
            <Printer size={15} /> Print / PDF
          </button>
          <button type="button" onClick={() => void fetchAnalytics()} className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-blue-600 text-white rounded-xl text-sm font-semibold hover:bg-blue-700">
            <RefreshCw size={15} className={isLoading ? 'animate-spin' : ''} /> Refresh
          </button>
        </div>
      </div>

      <div className="bg-white border border-gray-200 rounded-2xl p-4 flex flex-wrap gap-3 items-center print:hidden">
        <input value={eventId} onChange={(e) => setEventId(e.target.value)} placeholder="Filter Event ID (optional)" className="px-3 py-2 border border-gray-300 rounded-lg text-sm font-mono" />
        <input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className="px-3 py-2 border border-gray-300 rounded-lg text-sm" aria-label="From date" />
        <input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className="px-3 py-2 border border-gray-300 rounded-lg text-sm" aria-label="To date" />
      </div>

      {isLoading ? (
        <div className="flex items-center justify-center h-64">
          <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-[#4285F4]" />
        </div>
      ) : error ? (
        <div className="bg-red-50 p-6 rounded-xl border border-red-200 text-red-700 text-sm">{error}</div>
      ) : data && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <StatTile label="Total Users" value={data.totals.users} icon={<Users size={18} className="text-blue-600" />} />
            <StatTile label="Active Students" value={data.totals.activeStudents} icon={<Users size={18} className="text-emerald-600" />} />
            <StatTile label="Total Events" value={data.totals.events} icon={<Calendar size={18} className="text-indigo-600" />} />
            <StatTile label="Registrations" value={data.totals.registrations} icon={<TrendingUp size={18} className="text-amber-600" />} />
            <StatTile label="Teams" value={data.totals.teams} icon={<Users size={18} className="text-purple-600" />} />
            <StatTile label="Submissions (Final / Draft)" value={`${data.totals.finalSubmissions} / ${data.totals.draftSubmissions}`} icon={<FileCheck2 size={18} className="text-cyan-600" />} />
            <StatTile label="Judges / Scores" value={`${data.totals.judges} / ${data.totals.scores}`} icon={<Award size={18} className="text-rose-600" />} />
            <StatTile label="Certificates Issued" value={data.totals.certificates} icon={<Award size={18} className="text-green-600" />} />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white rounded-2xl border border-gray-200 p-5 shadow-sm">
              <h2 className="text-sm font-bold text-gray-800 mb-4">Registrations & Submissions by Event</h2>
              <div className="h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.eventBreakdown}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="eventId" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Bar dataKey="registrations" name="Registrations" fill="#4285F4" radius={[6, 6, 0, 0]} />
                    <Bar dataKey="submissions" name="Submissions" fill="#34A853" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-gray-200 p-5 shadow-sm">
              <h2 className="text-sm font-bold text-gray-800 mb-4">Registration Trend</h2>
              <div className="h-72">
                {data.registrationTrend.length === 0 ? (
                  <div className="h-full flex items-center justify-center text-sm text-gray-400">No dated registrations in selected range.</div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={data.registrationTrend}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} />
                      <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                      <YAxis tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Area type="monotone" dataKey="count" stroke="#4285F4" fill="#4285F4" fillOpacity={0.18} />
                    </AreaChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-gray-200 overflow-x-auto shadow-sm">
            <table className="w-full text-sm text-left">
              <thead className="bg-gray-50 text-xs uppercase text-gray-600 border-b">
                <tr>
                  <th className="px-4 py-3">Event</th>
                  <th className="px-4 py-3">Regs</th>
                  <th className="px-4 py-3">Teams</th>
                  <th className="px-4 py-3">Submissions</th>
                  <th className="px-4 py-3">Scores</th>
                  <th className="px-4 py-3">Certs</th>
                  <th className="px-4 py-3">Results</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {data.eventBreakdown.map((e) => (
                  <tr key={e.eventId}>
                    <td className="px-4 py-3"><div className="font-semibold">{e.title}</div><div className="text-xs font-mono text-gray-500">{e.eventId}</div></td>
                    <td className="px-4 py-3">{e.registrations}</td>
                    <td className="px-4 py-3">{e.teams}</td>
                    <td className="px-4 py-3">{e.submissions} ({e.finalSubmissions} final)</td>
                    <td className="px-4 py-3">{e.scores}</td>
                    <td className="px-4 py-3">{e.certificates}</td>
                    <td className="px-4 py-3">
                      <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${e.resultsPublished ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-600'}`}>
                        {e.resultsPublished ? 'Published' : 'Unpublished'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-gray-400 text-right">Generated live at {new Date(data.generatedAt).toLocaleString('en-IN')}</p>
        </>
      )}
    </div>
  );
};

const StatTile: React.FC<{ label: string; value: number | string; icon: React.ReactNode }> = ({ label, value, icon }) => (
  <div className="bg-white rounded-2xl border border-gray-200 p-4 shadow-sm flex items-center gap-3">
    <div className="w-10 h-10 rounded-xl bg-gray-50 flex items-center justify-center shrink-0">{icon}</div>
    <div className="min-w-0">
      <p className="text-xs text-gray-500 font-medium truncate">{label}</p>
      <p className="text-xl font-extrabold text-gray-900">{value}</p>
    </div>
  </div>
);

export default AdminAnalyticsPage;
