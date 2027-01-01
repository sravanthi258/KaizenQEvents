import React from 'react';
import { Megaphone, Pin, AlertCircle, RefreshCw } from 'lucide-react';
import type { AnnouncementRecord } from '../../types';
import { Skeleton } from '../ui';

interface AnnouncementsFeedProps {
  announcements: AnnouncementRecord[];
  loading: boolean;
  error: string | null;
  title?: string;
  subtitle?: string;
  emptyMessage?: string;
  onRetry?: () => void;
}

export const AnnouncementsFeed: React.FC<AnnouncementsFeedProps> = ({
  announcements,
  loading,
  error,
  title = 'Announcements',
  subtitle = 'Latest updates from Kaizen Q Events organizers.',
  emptyMessage = 'No announcements right now. Check back later for updates.',
  onRetry,
}) => {
  return (
    <section className="bg-white border border-[#E8EAED] rounded-3xl p-6 shadow-sm space-y-4">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h2 className="text-lg font-bold text-[#1A1A2E] flex items-center gap-2">
            <Megaphone size={18} className="text-[#4285F4]" />
            {title}
          </h2>
          <p className="text-xs text-[#5F6368] mt-0.5">{subtitle}</p>
        </div>
        {announcements.length > 0 && (
          <span className="text-xs font-bold bg-[#EBF3FF] text-[#4285F4] px-2.5 py-1 rounded-full">
            {announcements.length} Update{announcements.length !== 1 ? 's' : ''}
          </span>
        )}
      </div>

      {loading ? (
        <div className="space-y-3">
          <Skeleton className="h-16 w-full rounded-2xl" />
          <Skeleton className="h-16 w-full rounded-2xl" />
        </div>
      ) : error ? (
        <div className="p-4 rounded-2xl text-xs bg-[#FFF8E1] text-[#8A5A00] border border-[#FFE082] flex items-center justify-between gap-3 flex-wrap">
          <span className="flex items-center gap-2">
            <AlertCircle size={15} className="shrink-0" />
            {error}
          </span>
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="inline-flex items-center gap-1 font-semibold text-[#1A1A2E] hover:underline"
            >
              <RefreshCw size={12} /> Retry
            </button>
          )}
        </div>
      ) : announcements.length === 0 ? (
        <div className="p-5 rounded-2xl bg-[#F8F9FA] border border-[#E8EAED] text-center text-xs text-[#5F6368]">
          {emptyMessage}
        </div>
      ) : (
        <div className="space-y-3">
          {announcements.map((item) => (
            <article
              key={item.id}
              className={`rounded-2xl border p-4 space-y-1.5 ${
                item.priority === 'important'
                  ? 'bg-[#FFF8E1]/50 border-[#FFE082]'
                  : 'bg-[#F8F9FA] border-[#E8EAED]'
              }`}
            >
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2 flex-wrap">
                  {item.pinned && (
                    <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase bg-[#EBF3FF] text-[#1967D2] px-2 py-0.5 rounded-md">
                      <Pin size={10} /> Pinned
                    </span>
                  )}
                  {item.priority === 'important' && (
                    <span className="text-[10px] font-bold uppercase bg-[#FFEBEE] text-[#C62828] px-2 py-0.5 rounded-md">
                      Important
                    </span>
                  )}
                  <span className="text-[10px] font-semibold uppercase bg-white border border-[#E8EAED] text-[#5F6368] px-2 py-0.5 rounded-md">
                    {item.scope === 'event' && item.eventId ? item.eventId : 'General'}
                  </span>
                </div>
                {item.updatedAt && (
                  <span className="text-[11px] text-[#9AA0A6]">
                    {new Date(item.updatedAt).toLocaleDateString('en-IN', {
                      day: 'numeric',
                      month: 'short',
                      year: 'numeric',
                    })}
                  </span>
                )}
              </div>
              <h3 className="text-sm font-bold text-[#1A1A2E]">{item.title}</h3>
              <p className="text-xs text-[#5F6368] whitespace-pre-line leading-relaxed">
                {item.body}
              </p>
            </article>
          ))}
        </div>
      )}
    </section>
  );
};
