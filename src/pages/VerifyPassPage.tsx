import React, { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { SEO } from '../components/SEO';
import { CheckCircle2, XCircle, AlertTriangle, ArrowLeft, BadgeCheck } from 'lucide-react';

interface VerifiedTicket {
  eventId: string;
  eventTitle: string;
  fullName: string;
  ticketId: string;
  status: string;
  admissionType: 'FREE' | 'PAID' | 'UNKNOWN';
  issuedAt?: string | null;
}

const API_BASE_URL = (() => {
  try {
    const raw = import.meta.env.VITE_API_BASE_URL;
    return typeof raw === 'string' ? raw.trim().replace(/\/+$/, '') : '';
  } catch {
    return '';
  }
})();

export const VerifyPassPage: React.FC = () => {
  const { ticketId } = useParams<{ ticketId: string }>();
  const [loading, setLoading] = useState(true);
  const [ticket, setTicket] = useState<VerifiedTicket | null>(null);

  useEffect(() => {
    let active = true;

    async function verifyTicket() {
      if (!ticketId) {
        if (active) setLoading(false);
        return;
      }

      const targetId = ticketId.trim().toUpperCase();
      let foundTicket: VerifiedTicket | null = null;
      let apiHandled = false;

      // 1. Primary secure path: redacted server-side API (no PII exposed)
      try {
        const res = await fetch(
          `${API_BASE_URL}/api/passes/verify?ticketId=${encodeURIComponent(targetId)}`,
          { method: 'GET', headers: { Accept: 'application/json' } }
        );
        const contentType = res.headers.get('content-type') || '';

        if (contentType.includes('application/json')) {
          if (res.status === 404 || res.status === 400) {
            apiHandled = true;
            foundTicket = null;
          } else if (res.ok) {
            const payload = (await res.json()) as {
              found?: boolean;
              pass?: {
                ticketId: string;
                eventId: string;
                eventTitle: string;
                fullName: string;
                status: string;
                admissionType?: 'FREE' | 'PAID' | 'UNKNOWN';
                issuedAt?: string | null;
              } | null;
            };
            apiHandled = true;
            if (payload.found && payload.pass) {
              foundTicket = {
                ticketId: payload.pass.ticketId,
                eventId: payload.pass.eventId,
                eventTitle: payload.pass.eventTitle,
                fullName: payload.pass.fullName,
                status: payload.pass.status || 'CONFIRMED',
                admissionType: payload.pass.admissionType || 'UNKNOWN',
                issuedAt: payload.pass.issuedAt || null,
              };
            }
          }
        }
      } catch {
        // API unavailable (e.g., local `vite dev`) — fall back below
      }

      // 2. Fallback strictly when `/api/passes/verify` is unavailable (preserves existing behavior)
      if (!apiHandled) {
        try {
          const { collection, query, where, getDocs } = await import('firebase/firestore');
          const { db } = await import('../services/firebase');
          const q = query(collection(db, 'registrations'), where('ticketId', '==', targetId));
          const snapshot = await getDocs(q);

          if (!snapshot.empty) {
            const docData = snapshot.docs[0].data() as Record<string, unknown>;
            const rawPay = typeof docData.paymentStatus === 'string' ? docData.paymentStatus.toLowerCase() : '';
            foundTicket = {
              eventId: typeof docData.eventId === 'string' ? docData.eventId : '',
              eventTitle: typeof docData.eventTitle === 'string' ? docData.eventTitle : 'Tech Event',
              fullName: typeof docData.fullName === 'string' ? docData.fullName : 'Student',
              ticketId: typeof docData.ticketId === 'string' ? docData.ticketId : targetId,
              status: typeof docData.status === 'string' ? docData.status : 'CONFIRMED',
              admissionType: rawPay === 'paid' ? 'PAID' : rawPay === 'free' ? 'FREE' : 'UNKNOWN',
              issuedAt: typeof docData.timestamp === 'string' ? docData.timestamp : null,
            };
          }
        } catch (fbErr) {
          console.warn('Firestore search failed or was blocked by rules.', fbErr);
        }

        if (!foundTicket) {
          try {
            const { GoogleSheetsService } = await import('../services/googleSheetsService');
            const data = await GoogleSheetsService.getAllDashboardData();

            const searchInSheet = (sheetData: Record<string, string | undefined>[], eventId: string, eventTitle: string, defaultAdmission: VerifiedTicket['admissionType']): VerifiedTicket | null => {
              for (const row of sheetData) {
                const ticketKey = Object.keys(row).find((k) => k.toLowerCase().includes('ticket'));
                if (ticketKey && row[ticketKey]?.trim().toUpperCase() === targetId) {
                  return {
                    eventId,
                    eventTitle,
                    fullName: row['Full Name'] || row['Name'] || 'Student',
                    ticketId: targetId,
                    status: row['Status'] || 'CONFIRMED',
                    admissionType: defaultAdmission,
                    issuedAt: row['Timestamp'] || null,
                  };
                }
              }
              return null;
            };

            foundTicket =
              searchInSheet(data.agenticAI || [], 'AGENTIC_AI', 'Generative AI + Agentic AI Engineering', 'UNKNOWN') ||
              searchInSheet(data.genAI, 'GENERATIVE AI', 'Generative AI Masterclass', 'FREE') ||
              searchInSheet(data.pythonAI, 'PYTHON', 'Python with AI Bootcamp', 'FREE') ||
              searchInSheet(data.gitGitHub, 'GITHUB', 'Git & GitHub Bootcamp', 'FREE') ||
              searchInSheet(data.javaAI, 'JAVA', 'Java with AI Bootcamp', 'FREE');
          } catch (sheetErr) {
            console.warn('Fallback pass lookup failed:', sheetErr);
          }
        }
      }

      if (active) {
        setTicket(foundTicket);
        setLoading(false);
      }
    }

    void verifyTicket();
    return () => {
      active = false;
    };
  }, [ticketId]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <div className="flex flex-col items-center">
          <div className="w-12 h-12 border-4 border-blue-500 border-t-transparent rounded-full animate-spin mb-4" />
          <p className="text-gray-600 font-medium">Verifying Pass...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 py-12 px-4 sm:px-6 lg:px-8">
      <SEO title="Verify Event Pass" noindex={true} description="Event Pass Verification" />

      <div className="max-w-xl mx-auto">
        <div className="text-center mb-8">
          <Link to="/" className="inline-block">
            <div className="flex items-center justify-center mb-2">
              <img
                src="https://res.cloudinary.com/dwv8kc9vb/image/upload/v1788465282/KAIZEN_Q_EVENTS_kxjtz4.png"
                alt="Kaizen Q Events Logo"
                className="h-16 sm:h-20 object-contain"
              />
            </div>
          </Link>
          <h1 className="text-lg font-medium text-gray-500 uppercase tracking-widest">Pass Verification System</h1>
        </div>

        <div className="bg-white rounded-3xl shadow-xl border border-gray-100 overflow-hidden">
          {ticket ? (
            ticket.status.toUpperCase() === 'CANCELLED' ? (
              <div className="p-8 text-center bg-amber-50 border-b border-amber-100">
                <AlertTriangle size={64} className="text-amber-500 mx-auto mb-4" />
                <h2 className="text-2xl font-bold text-amber-700">CANCELLED PASS</h2>
                <p className="text-amber-600 mt-2">This pass was cancelled and is no longer valid.</p>
              </div>
            ) : (
              <div className="p-8 text-center bg-green-50 border-b border-green-100">
                <CheckCircle2 size={64} className="text-green-500 mx-auto mb-4" />
                <h2 className="text-2xl font-bold text-green-700">VALID EVENT PASS</h2>
                <p className="text-green-600 mt-2">This pass is active and verified.</p>
              </div>
            )
          ) : (
            <div className="p-8 text-center bg-red-50 border-b border-red-100">
              <XCircle size={64} className="text-red-500 mx-auto mb-4" />
              <h2 className="text-2xl font-bold text-red-700">INVALID EVENT PASS</h2>
              <p className="text-red-600 mt-2">We could not find a valid registration for this pass ID.</p>
            </div>
          )}

          {ticket && (
            <div className="p-8 space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div>
                  <p className="text-sm font-bold text-gray-400 uppercase tracking-wider mb-1">Participant</p>
                  <div className="flex items-center gap-2">
                    <p className="text-lg font-semibold text-gray-900">{ticket.fullName}</p>
                    <BadgeCheck className="text-blue-500" size={20} />
                  </div>
                </div>
                <div>
                  <p className="text-sm font-bold text-gray-400 uppercase tracking-wider mb-1">Pass ID</p>
                  <p className="text-lg font-mono font-bold text-gray-900">{ticket.ticketId}</p>
                </div>
                <div className="col-span-1 md:col-span-2">
                  <p className="text-sm font-bold text-gray-400 uppercase tracking-wider mb-1">Event</p>
                  <p className="text-lg font-semibold text-gray-900">{ticket.eventTitle}</p>
                </div>
                <div>
                  <p className="text-sm font-bold text-gray-400 uppercase tracking-wider mb-1">Status</p>
                  <p className="text-lg font-semibold text-gray-900">{ticket.status}</p>
                </div>
                <div>
                  <p className="text-sm font-bold text-gray-400 uppercase tracking-wider mb-1">Admission</p>
                  <p className={`text-lg font-semibold ${ticket.admissionType === 'PAID' ? 'text-blue-600' : 'text-green-600'}`}>
                    {ticket.admissionType === 'PAID'
                      ? 'PAID'
                      : ticket.admissionType === 'FREE'
                      ? 'FREE'
                      : 'VERIFIED'}
                  </p>
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="mt-8 text-center">
          <Link to="/" className="inline-flex items-center gap-2 text-blue-600 hover:text-blue-700 font-medium">
            <ArrowLeft size={16} /> Return to Kaizen Q Events
          </Link>
        </div>
      </div>
    </div>
  );
};
