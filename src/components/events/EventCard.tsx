import React from 'react';
import { useNavigate } from 'react-router-dom';
import { MapPin, Calendar, Clock, ArrowRight, Globe, Users, AlertTriangle } from 'lucide-react';
import type { Event } from '../../types';
import { Badge, StatusBadge, Button } from '../ui';
import { formatDateRange, truncate, cn } from '../../utils';
import { useAuth } from '../../context/AuthContext';
import {
  getEventDurationLabel,
  getEventMode,
  getEventType,
  isEventPriceValid,
} from '../../services/eventCatalogService';

interface EventCardProps {
  event: Event;
  className?: string;
}

export const EventCard: React.FC<EventCardProps> = ({ event, className }) => {
  const navigate = useNavigate();
  const { isLoggedIn, openAuthModal } = useAuth();

  const categoryColorMap: Record<string, 'blue' | 'red' | 'yellow' | 'green' | 'gray'> = {
    'Bootcamp': 'blue',
    'Workshop': 'green',
    'Tech Talk': 'yellow',
    'Conference': 'red',
    'Hackathon': 'red',
    'Career': 'green',
    'AI': 'blue',
    'Cloud': 'blue',
    'Git & Open Source': 'yellow',
    'All': 'gray',
  };

  const badgeColor = categoryColorMap[event.category] || 'blue';
  const eventType = getEventType(event);
  const eventMode = getEventMode(event);
  const durationLabel = getEventDurationLabel(event);
  const priceValid = isEventPriceValid(event);
  const isClosed = event.status === 'Closed';
  const isHackathon = eventType === 'hackathon';
  const registerDisabled = isClosed || (event.isPaid && !priceValid);

  const modeConfig = {
    online: { label: 'Online', className: 'bg-[#E8F5E9] text-[#2E7D32] border-[#C8E6C9]' },
    offline: { label: 'In-Person', className: 'bg-[#EBF3FF] text-[#1D4ED8] border-[#BFDBFE]' },
    hybrid: { label: 'Hybrid', className: 'bg-[#FFF8E1] text-[#B78103] border-[#FFE082]' },
  }[eventMode];

  const handleJoinBootcamp = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (registerDisabled) return;
    if (!isLoggedIn) {
      openAuthModal('login', `/events/${event.id}/register`);
      return;
    }
    navigate(`/events/${event.id}/register`);
  };

  const ctaLabel = isClosed
    ? 'Closed'
    : event.isPaid && !priceValid
    ? 'Unavailable'
    : event.status === 'Waitlist'
    ? 'Join Waitlist'
    : event.status === 'Coming Soon'
    ? 'View Details'
    : event.isPaid
    ? 'Register Now'
    : isHackathon
    ? 'Register Team'
    : 'Register Free';

  return (
    <article
      className={cn(
        'bg-white border border-[#E8EAED] rounded-2xl overflow-hidden card-hover flex flex-col',
        className
      )}
      aria-label={`${isHackathon ? 'Hackathon' : 'Event'}: ${event.title}`}
    >
      {/* Event Banner */}
      <button
        type="button"
        onClick={() => navigate(`/events/${event.id}`)}
        className="relative overflow-hidden aspect-[16/9] w-full text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4285F4] bg-[#F1F3F4]"
        aria-label={`View details for ${event.title}`}
      >
        <img
          src={event.bannerUrl || event.imageUrl}
          alt={`${event.title} banner`}
          width="480"
          height="270"
          className="w-full h-full object-cover transition-transform duration-300 hover:scale-105"
          loading="lazy"
          decoding="async"
        />
        {/* Type badge (Hackathon) on top-left */}
        {isHackathon && (
          <div className="absolute top-3 left-3">
            <span className="inline-flex items-center gap-1 text-[11px] font-bold bg-[#0F172A]/90 text-white px-2.5 py-1 rounded-full shadow-sm">
              Hackathon
            </span>
          </div>
        )}
        {/* Status badge on top-right */}
        <div className="absolute top-3 right-3">
          <StatusBadge status={event.status} />
        </div>
      </button>

      {/* Card body */}
      <div className="p-5 flex flex-col flex-1 gap-3">
        {/* Category, Duration & Mode */}
        <div className="flex items-center gap-2 flex-wrap">
          <Badge label={event.category} variant={badgeColor} />
          <span className="text-[10px] font-bold bg-[#F8F9FA] text-[#5F6368] px-2 py-0.5 rounded-md border border-[#E8EAED]">
            {durationLabel}
          </span>
          <span className={cn('inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-md border', modeConfig.className)}>
            {eventMode === 'online' ? <Globe size={10} /> : <MapPin size={10} />}
            {modeConfig.label}
          </span>
        </div>

        {/* Title */}
        <h3 className="text-base font-bold text-[#1A1A2E] leading-snug line-clamp-2">
          <button
            type="button"
            onClick={() => navigate(`/events/${event.id}`)}
            className="text-left hover:text-[#4285F4] transition-colors cursor-pointer"
          >
            {event.title}
          </button>
        </h3>

        {/* Short description */}
        <p className="text-sm text-[#5F6368] leading-relaxed line-clamp-2 flex-1">
          {truncate(event.shortDescription, 100)}
        </p>

        {/* Instructor or Hackathon Team Config */}
        {isHackathon && event.hackathonConfig ? (
          <div className="flex items-center gap-2 pt-1 border-t border-[#F1F3F4] text-xs text-[#5F6368]">
            <Users size={13} className="text-[#4285F4] shrink-0" />
            <span className="font-semibold text-[#1A1A2E]">
              Team: {event.hackathonConfig.minTeamSize}–{event.hackathonConfig.maxTeamSize} members
            </span>
            {event.hackathonConfig.prizePool && (
              <span className="ml-auto font-bold text-[#D97706]">{event.hackathonConfig.prizePool}</span>
            )}
          </div>
        ) : event.speakers && event.speakers.length > 0 ? (
          <div className="flex items-center gap-2 pt-1 border-t border-[#F1F3F4] text-xs">
            <span className="text-[#9AA0A6] font-medium">Instructor:</span>
            <span className="font-bold text-[#1A1A2E] truncate">{event.speakers[0].name}</span>
          </div>
        ) : null}

        {/* Meta info */}
        <div className="space-y-1.5 text-xs text-[#5F6368]">
          <div className="flex items-center gap-1.5">
            {eventMode === 'online' ? (
              <Globe size={12} className="shrink-0 text-[#34A853]" />
            ) : (
              <MapPin size={12} className="shrink-0 text-[#4285F4]" />
            )}
            <span className="font-medium text-[#1A1A2E] truncate">
              {eventMode === 'online'
                ? 'Online Live Session'
                : [event.city, event.state].filter(Boolean).join(', ')}
            </span>
          </div>
          {event.date && (
            <div className="flex items-center gap-1.5">
              <Calendar size={12} className="shrink-0 text-[#4285F4]" />
              <span className="font-medium text-[#1A1A2E]">{formatDateRange(event.date, event.endDate)}</span>
            </div>
          )}
          {event.time && (
            <div className="flex items-center gap-1.5">
              <Clock size={12} className="shrink-0 text-[#EA4335]" />
              <span>{event.time}{event.endTime ? ` – ${event.endTime}` : ''}</span>
            </div>
          )}
        </div>

        {/* Pricing */}
        <div className="pt-1">
          {event.isPaid ? (
            priceValid ? (
              <div className="flex items-center gap-2">
                <span className="text-lg font-bold text-[#1A1A2E]">₹{event.price}</span>
                {event.originalPrice && event.originalPrice > (event.price || 0) && (
                  <span className="text-sm font-medium text-[#9AA0A6] line-through">₹{event.originalPrice}</span>
                )}
              </div>
            ) : (
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#C62828] bg-[#FFEBEE] border border-[#FFCDD2] px-2.5 py-1 rounded-lg">
                <AlertTriangle size={12} />
                Pricing not configured
              </div>
            )
          ) : (
            <span className="text-xs font-bold text-[#2E7D32]">Free Entry</span>
          )}
        </div>

        {/* CTAs */}
        <div className="pt-2 border-t border-[#F1F3F4] flex items-center gap-2 mt-auto">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => navigate(`/events/${event.id}`)}
            id={`view-event-${event.id}`}
            className="text-xs"
          >
            Details
          </Button>
          <Button
            variant={registerDisabled ? 'secondary' : 'primary'}
            size="sm"
            disabled={registerDisabled}
            onClick={event.status === 'Coming Soon' ? () => navigate(`/events/${event.id}`) : handleJoinBootcamp}
            id={`join-event-${event.id}`}
            className="flex-1 text-xs font-bold"
            rightIcon={!registerDisabled ? <ArrowRight size={13} /> : undefined}
          >
            {ctaLabel}
          </Button>
        </div>
      </div>
    </article>
  );
};

