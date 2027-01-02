// ============================================================
// KQE — TypeScript Interfaces
// All domain types are defined here centrally.
// ============================================================

export type EventCategory =
  | 'All'
  | 'Bootcamp'
  | 'Workshop'
  | 'Tech Talk'
  | 'Conference'
  | 'Hackathon'
  | 'Career'
  | 'AI'
  | 'Cloud'
  | 'Git & Open Source';

export type EventStatus = 'Open' | 'Closed' | 'Waitlist' | 'Coming Soon';
export type EventTab = 'upcoming' | 'open' | 'closed' | 'past' | 'all';
export type EventType = 'event' | 'hackathon';
export type EventMode = 'online' | 'offline' | 'hybrid';

export interface HackathonConfig {
  minTeamSize: number;
  maxTeamSize: number;
  allowSolo?: boolean;
  prizePool?: string;
  themes?: string[];
  registrationDeadline?: string;
  submissionDeadline?: string;
}

export interface ScheduleItem {
  time: string;
  title: string;
  description?: string;
  type?: 'break' | 'session' | 'keynote';
}

export interface Speaker {
  id: string;
  name: string;
  designation: string;
  company: string;
  bio: string;
  imageUrl: string;
  linkedin?: string;
  twitter?: string;
}

export interface OrganizerProfile {
  id: string;
  name: string;
  company: string;
  role: string;
  imageUrl: string;
  bio: string;
  linkedin?: string;
  twitter?: string;
}

export interface Partner {
  id: string;
  name: string;
  type: 'Community' | 'Tech' | 'Education' | 'Media' | 'Sponsor' | 'Skill Trainer' | 'Event Organizer';
  logoUrl: string;
  website?: string;
}

export interface Venue {
  name: string;
  address: string;
  city: string;
  state: string;
  pincode?: string;
  mapPlaceholder?: string;
}

export interface Discussion {
  id: string;
  author: {
    name: string;
    avatarUrl: string;
  };
  message: string;
  timestamp: string;
  likes: number;
  replies: number;
}

export interface EventTask {
  id: string;
  title: string;
  description: string;
  link: string;
}

export interface Event {
  id: string;
  type?: EventType;
  mode?: EventMode;
  published?: boolean;
  title: string;
  shortDescription: string;
  description: string;
  category: EventCategory;
  status: EventStatus;
  date: string;          // ISO string
  endDate?: string;      // ISO string
  time: string;
  endTime?: string;
  city: string;
  state: string;
  imageUrl: string;
  bannerUrl: string;
  organizers: OrganizerProfile[];
  speakers: Speaker[];
  schedule: ScheduleItem[];
  partners: Partner[];
  venue: Venue;
  discussions: Discussion[];
  tasks?: EventTask[];
  whatYoullLearn: string[];
  whatsIncluded: string[];
  tags: string[];
  registrationUrl?: string;
  whatsappGroupUrl?: string;
  whatsappQrCodeUrl?: string;
  maxAttendees?: number;
  currentAttendees?: number;
  originalPrice?: number;
  price?: number;
  isPaid?: boolean;
  hackathonConfig?: HackathonConfig;
  faqs?: { question: string; answer: string }[];
  createdBy?: string;
  updatedAt?: string;
}

export interface Community {
  id: string;
  name: string;
  shortName: string;
  city: string;
  state: string;
  description: string;
  imageUrl: string;
  memberCount: number;
  eventCount: number;
  tags: string[];
}

export interface SearchFilters {
  query: string;
  category: EventCategory;
  location: string;
  dateRange: 'all' | 'this-week' | 'this-month' | 'next-month';
  status: EventStatus | 'All';
  tab: EventTab;
  eventType?: 'all' | EventType;
  mode?: 'all' | EventMode;
}

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  photoURL?: string;
  authProvider: 'google' | 'email';
  college?: string;
  branch?: string;
  phone?: string;
  year?: string;
  createdAt: string;
}

export type TeamStatus = 'forming' | 'locked' | 'submitted';

export interface TeamMember {
  uid: string;
  displayName: string;
  email: string;
  role: 'leader' | 'member';
  joinedAt: string;
}

export interface TeamRecord {
  teamId: string;
  eventId: string;
  eventTitle: string;
  teamName: string;
  track?: string;
  leaderUid: string;
  memberUids: string[];
  members: TeamMember[];
  minSize: number;
  maxSize: number;
  status: TeamStatus;
  inviteCode?: string;
  submissionId?: string;
  createdAt: string;
  updatedAt: string;
}

export type SubmissionStatus = 'draft' | 'final';

export interface HackathonSubmission {
  submissionId: string;
  eventId: string;
  teamId: string;
  teamName: string;
  leaderUid: string;
  memberUids: string[];
  title: string;
  tagline: string;
  description: string;
  track?: string;
  repoUrl: string;
  demoUrl?: string;
  videoUrl?: string;
  deckUrl?: string;
  submissionStatus?: SubmissionStatus;
  isPublic?: boolean;
  locked?: boolean;
  lockedAt?: string | null;
  reopened?: boolean;
  reopenedAt?: string | null;
  finalizedAt?: string | null;
  submittedAt: string;
  updatedAt: string;
  flagged?: boolean;
}

export type AnnouncementScope = 'general' | 'event';
export type AnnouncementPriority = 'normal' | 'important';

export interface AnnouncementRecord {
  id: string;
  title: string;
  body: string;
  scope: AnnouncementScope;
  eventId: string | null;
  priority: AnnouncementPriority;
  pinned: boolean;
  published?: boolean;
  createdAt?: string;
  updatedAt: string;
}

export interface OpenTeamSummary {
  teamId: string;
  eventId: string;
  teamName: string;
  track?: string;
  leaderName: string;
  memberCount: number;
  minSize: number;
  maxSize: number;
  isFull: boolean;
}

export type TeamJoinRequestStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';

export interface TeamJoinRequest {
  requestId: string;
  teamId: string;
  teamName: string;
  eventId: string;
  requesterUid: string;
  requesterName: string;
  requesterEmail: string;
  message?: string;
  status: TeamJoinRequestStatus;
  createdAt: string;
  reviewedAt?: string;
}

