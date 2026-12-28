import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { Search, SlidersHorizontal, X, AlertCircle, RefreshCw, Database } from 'lucide-react';
import {
  eventCatalogService,
  filterEvents,
  getEventType,
  type EventDataSource,
} from '../services/eventCatalogService';
import type { Event, EventCategory, EventMode, EventStatus, EventTab, EventType } from '../types';
import { Input, Button } from '../components/ui';
import { EventGrid, CategoryFilter } from '../components/events/EventGrid';
import { cn } from '../utils';
import { SEO } from '../components/SEO';

const TABS: { id: EventTab; label: string }[] = [
  { id: 'upcoming', label: 'Upcoming' },
  { id: 'open', label: 'Open Registrations' },
  { id: 'closed', label: 'Closed' },
  { id: 'past', label: 'Past' },
  { id: 'all', label: 'All Events' },
];

const TYPE_FILTERS: { id: 'all' | EventType; label: string }[] = [
  { id: 'all', label: 'All Programs' },
  { id: 'hackathon', label: 'Hackathons' },
  { id: 'event', label: 'Bootcamps & Workshops' },
];

const LOCATION_OPTIONS = [
  'All Locations',
  'Online',
  'Andhra Pradesh',
  'Telangana',
  'Karnataka',
  'Tamil Nadu',
  'Kerala',
  'Maharashtra',
];

const MODE_OPTIONS: { value: 'all' | EventMode; label: string }[] = [
  { value: 'all', label: 'All Modes' },
  { value: 'online', label: 'Online' },
  { value: 'offline', label: 'In-Person' },
  { value: 'hybrid', label: 'Hybrid' },
];

const DATE_OPTIONS = [
  { value: 'all', label: 'Any Date' },
  { value: 'this-week', label: 'This Week' },
  { value: 'this-month', label: 'This Month' },
  { value: 'next-month', label: 'Next Month' },
];

const STATUS_OPTIONS: Array<EventStatus | 'All'> = ['All', 'Open', 'Waitlist', 'Closed', 'Coming Soon'];

const EventsPage: React.FC = () => {
  const [allEvents, setAllEvents] = useState<Event[]>([]);
  const [dataSource, setDataSource] = useState<EventDataSource>('config-fallback');
  const [firestoreCount, setFirestoreCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<EventCategory>('All');
  const [eventType, setEventType] = useState<'all' | EventType>('all');
  const [mode, setMode] = useState<'all' | EventMode>('all');
  const [location, setLocation] = useState('All Locations');
  const [dateRange, setDateRange] = useState<'all' | 'this-week' | 'this-month' | 'next-month'>('all');
  const [status, setStatus] = useState<EventStatus | 'All'>('All');
  const [tab, setTab] = useState<EventTab>('upcoming');
  const [showFilters, setShowFilters] = useState(false);
  const [page, setPage] = useState(1);
  const PER_PAGE = 12;

  const loadCatalog = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    const result = await eventCatalogService.loadPublishedEvents();
    setAllEvents(result.events);
    setDataSource(result.source);
    setFirestoreCount(result.firestoreCount);
    setLoadError(result.error);
    setLoading(false);
  }, []);

  useEffect(() => {
    let active = true;
    eventCatalogService.loadPublishedEvents().then((result) => {
      if (!active) return;
      setAllEvents(result.events);
      setDataSource(result.source);
      setFirestoreCount(result.firestoreCount);
      setLoadError(result.error);
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, []);

  const filteredEvents = useMemo(
    () =>
      filterEvents(allEvents, {
        query,
        category,
        eventType,
        mode,
        location: location === 'All Locations' ? '' : location,
        dateRange,
        status,
        tab,
      }),
    [allEvents, query, category, eventType, mode, location, dateRange, status, tab]
  );

  const summaryCounts = useMemo(() => {
    return {
      total: allEvents.length,
      open: allEvents.filter((e) => e.status === 'Open').length,
      hackathons: allEvents.filter((e) => getEventType(e) === 'hackathon').length,
      closed: allEvents.filter((e) => e.status === 'Closed').length,
    };
  }, [allEvents]);

  const clearFilters = () => {
    setQuery('');
    setCategory('All');
    setEventType('all');
    setMode('all');
    setLocation('All Locations');
    setDateRange('all');
    setStatus('All');
    setPage(1);
  };

  const hasFilters =
    Boolean(query) ||
    category !== 'All' ||
    eventType !== 'all' ||
    mode !== 'all' ||
    location !== 'All Locations' ||
    dateRange !== 'all' ||
    status !== 'All';

  const paginatedEvents = filteredEvents.slice(0, page * PER_PAGE);
  const hasMore = paginatedEvents.length < filteredEvents.length;

  return (
    <div className="fade-in min-h-screen bg-white">
      <SEO
        title="Hackathons, Tech Events & Bootcamps | Kaizen Q Events"
        description="Discover upcoming hackathons, technology events, coding bootcamps, and developer workshops. Filter by online/in-person mode, status, and register today."
        canonical="/events"
      />

      {/* Page Header */}
      <div className="bg-[#F8F9FA] border-b border-[#E8EAED] py-10 sm:py-12">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div>
              <h1 className="text-3xl sm:text-4xl font-extrabold text-[#1A1A2E] mb-2">
                Explore Hackathons & Tech Events
              </h1>
              <p className="text-[#5F6368] text-base max-w-2xl">
                Discover live hackathons, coding bootcamps, and hands-on workshops across India and online.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                leftIcon={<RefreshCw size={14} className={loading ? 'animate-spin' : ''} />}
                onClick={loadCatalog}
                disabled={loading}
                id="refresh-events-btn"
              >
                Refresh
              </Button>
            </div>
          </div>

          {/* Quick Summary Strip */}
          {!loading && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="bg-white border border-[#E8EAED] rounded-xl px-4 py-3">
                <p className="text-xl font-extrabold text-[#1A1A2E]">{summaryCounts.total}</p>
                <p className="text-xs font-medium text-[#5F6368]">Total Events</p>
              </div>
              <div className="bg-white border border-[#E8EAED] rounded-xl px-4 py-3">
                <p className="text-xl font-extrabold text-[#2E7D32]">{summaryCounts.open}</p>
                <p className="text-xs font-medium text-[#5F6368]">Open Registrations</p>
              </div>
              <div className="bg-white border border-[#E8EAED] rounded-xl px-4 py-3">
                <p className="text-xl font-extrabold text-[#4285F4]">{summaryCounts.hackathons}</p>
                <p className="text-xs font-medium text-[#5F6368]">Hackathons</p>
              </div>
              <div className="bg-white border border-[#E8EAED] rounded-xl px-4 py-3">
                <p className="text-xl font-extrabold text-[#C62828]">{summaryCounts.closed}</p>
                <p className="text-xs font-medium text-[#5F6368]">Closed Events</p>
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
        {/* Firestore Connection / Error Notice */}
        {loadError && (
          <div
            role="alert"
            className="bg-[#FFEBEE] border border-[#FFCDD2] text-[#C62828] rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-sm"
          >
            <div className="flex items-start gap-2.5">
              <AlertCircle size={18} className="shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">Could not sync live events from Firestore</p>
                <p className="text-xs mt-0.5 text-[#B71C1C]">
                  {loadError} Showing existing catalog events instead.
                </p>
              </div>
            </div>
            <Button variant="outline" size="sm" onClick={loadCatalog} className="shrink-0">
              Retry Sync
            </Button>
          </div>
        )}

        {/* Data Source Indicator (subtle, transparent) */}
        {!loading && !loadError && (
          <div className="flex items-center gap-2 text-xs text-[#5F6368]">
            <Database size={13} className={firestoreCount > 0 ? 'text-[#34A853]' : 'text-[#9AA0A6]'} />
            <span>
              {dataSource === 'firestore'
                ? `Loaded ${firestoreCount} live event${firestoreCount !== 1 ? 's' : ''} from Cloud Firestore.`
                : dataSource === 'merged'
                ? `Showing ${firestoreCount} live Firestore event${firestoreCount !== 1 ? 's' : ''} merged with existing catalog events.`
                : 'No published events found in Firestore yet — displaying existing catalog configuration.'}
            </span>
          </div>
        )}

        {/* Program Type Toggle (All / Hackathons / Bootcamps & Workshops) */}
        <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1" role="group" aria-label="Filter by program type">
          {TYPE_FILTERS.map((tf) => (
            <button
              key={tf.id}
              type="button"
              onClick={() => setEventType(tf.id)}
              aria-pressed={eventType === tf.id}
              id={`type-filter-${tf.id}`}
              className={cn(
                'px-4 py-2 rounded-xl text-sm font-semibold border transition-all whitespace-nowrap cursor-pointer',
                eventType === tf.id
                  ? 'bg-[#0F172A] text-white border-[#0F172A]'
                  : 'bg-white text-[#5F6368] border-[#E8EAED] hover:border-[#4285F4] hover:text-[#1A1A2E]'
              )}
            >
              {tf.label}
            </button>
          ))}
        </div>

        {/* Search row */}
        <div className="flex gap-3">
          <Input
            id="events-search"
            type="search"
            placeholder="Search hackathons, bootcamps, categories, cities…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            leftIcon={<Search size={18} />}
            className="py-3 text-base"
          />
          <Button
            variant={showFilters ? 'secondary' : 'outline'}
            size="md"
            leftIcon={<SlidersHorizontal size={16} />}
            onClick={() => setShowFilters(!showFilters)}
            id="toggle-filters-btn"
            className="shrink-0"
          >
            <span className="hidden sm:inline">Filters</span>
            {hasFilters && <span className="w-2 h-2 bg-[#EA4335] rounded-full" />}
          </Button>
        </div>

        {/* Category chips */}
        <CategoryFilter value={category} onChange={setCategory} />

        {/* Advanced filters panel */}
        {showFilters && (
          <div className="bg-[#F8F9FA] border border-[#E8EAED] rounded-xl p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {/* Mode */}
            <div>
              <label htmlFor="filter-mode" className="block text-xs font-semibold text-[#5F6368] mb-2 uppercase tracking-wide">
                Mode
              </label>
              <select
                value={mode}
                onChange={(e) => setMode(e.target.value as 'all' | EventMode)}
                className="w-full rounded-lg border border-[#E8EAED] bg-white py-2.5 px-3 text-sm text-[#1A1A2E] focus:outline-none focus:ring-2 focus:ring-[#4285F4]"
                id="filter-mode"
              >
                {MODE_OPTIONS.map((m) => (
                  <option key={m.value} value={m.value}>{m.label}</option>
                ))}
              </select>
            </div>

            {/* Location */}
            <div>
              <label htmlFor="filter-location" className="block text-xs font-semibold text-[#5F6368] mb-2 uppercase tracking-wide">
                Location
              </label>
              <select
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                className="w-full rounded-lg border border-[#E8EAED] bg-white py-2.5 px-3 text-sm text-[#1A1A2E] focus:outline-none focus:ring-2 focus:ring-[#4285F4]"
                id="filter-location"
              >
                {LOCATION_OPTIONS.map((l) => (
                  <option key={l}>{l}</option>
                ))}
              </select>
            </div>

            {/* Date */}
            <div>
              <label htmlFor="filter-date" className="block text-xs font-semibold text-[#5F6368] mb-2 uppercase tracking-wide">
                Date
              </label>
              <select
                value={dateRange}
                onChange={(e) => setDateRange(e.target.value as typeof dateRange)}
                className="w-full rounded-lg border border-[#E8EAED] bg-white py-2.5 px-3 text-sm text-[#1A1A2E] focus:outline-none focus:ring-2 focus:ring-[#4285F4]"
                id="filter-date"
              >
                {DATE_OPTIONS.map((d) => (
                  <option key={d.value} value={d.value}>{d.label}</option>
                ))}
              </select>
            </div>

            {/* Status */}
            <div>
              <label htmlFor="filter-status" className="block text-xs font-semibold text-[#5F6368] mb-2 uppercase tracking-wide">
                Status
              </label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as typeof status)}
                className="w-full rounded-lg border border-[#E8EAED] bg-white py-2.5 px-3 text-sm text-[#1A1A2E] focus:outline-none focus:ring-2 focus:ring-[#4285F4]"
                id="filter-status"
              >
                {STATUS_OPTIONS.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </div>

            {hasFilters && (
              <div className="sm:col-span-2 lg:col-span-4">
                <Button variant="ghost" size="sm" leftIcon={<X size={14} />} onClick={clearFilters} id="clear-filters-btn">
                  Clear all filters
                </Button>
              </div>
            )}
          </div>
        )}

        {/* Tabs */}
        <div className="flex gap-1 border-b border-[#E8EAED] overflow-x-auto no-scrollbar" role="tablist" aria-label="Event status filter">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => setTab(t.id)}
              className={cn(
                'px-4 sm:px-5 py-3 text-sm font-semibold border-b-2 -mb-px transition-all whitespace-nowrap cursor-pointer',
                tab === t.id
                  ? 'text-[#4285F4] border-[#4285F4]'
                  : 'text-[#5F6368] border-transparent hover:text-[#1A1A2E]'
              )}
              id={`tab-${t.id}`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Results count */}
        {!loading && (
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <p className="text-sm text-[#5F6368]">
              {filteredEvents.length === 0
                ? 'No matching events found'
                : `${filteredEvents.length} event${filteredEvents.length !== 1 ? 's' : ''} found`}
            </p>
            {hasFilters && (
              <button
                type="button"
                onClick={clearFilters}
                className="text-xs font-semibold text-[#4285F4] hover:underline cursor-pointer"
              >
                Reset filters
              </button>
            )}
          </div>
        )}

        {/* Grid */}
        <EventGrid events={paginatedEvents} loading={loading} />

        {/* Empty state clear action helper */}
        {!loading && filteredEvents.length === 0 && hasFilters && (
          <div className="flex justify-center">
            <Button variant="outline" size="sm" onClick={clearFilters}>
              Clear Filters & Show All
            </Button>
          </div>
        )}

        {/* Load more */}
        {hasMore && !loading && (
          <div className="flex justify-center pt-4">
            <Button variant="outline" size="md" onClick={() => setPage((p) => p + 1)} id="load-more-btn">
              Load More Events
            </Button>
          </div>
        )}
      </div>
    </div>
  );
};

export default EventsPage;
