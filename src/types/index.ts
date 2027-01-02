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
  techStack?: string[];
  imageUrl?: string;
  showcaseApproved?: boolean;
  featured?: boolean;
  showcaseApprovedAt?: string | null;
}

// ============================================================
// STAGE 2B — Resources & Mentor Support
// ============================================================

export type ResourceCategory =
  | 'guide'
  | 'pdf'
  | 'video'
  | 'documentation'
  | 'template'
  | 'dataset'
  | 'other';

export interface EventResource {
  id: string;
  eventId: string;
  title: string;
  description: string;
  category: ResourceCategory;
  url: string;
  tags?: string[];
  published: boolean;
  pinned?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface MentorProfile {
  id: string;
  uid?: string | null;
  name: string;
  role: string;
  company: string;
  bio: string;
  expertise: string[];
  availability: string;
  imageUrl?: string;
  linkedin?: string;
  eventIds: string[];
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export type MentorRequestStatus = 'pending' | 'approved' | 'rejected' | 'resolved';

export interface MentorRequestReply {
  id: string;
  authorUid: string;
  authorName: string;
  authorRole: 'student' | 'mentor' | 'admin';
  message: string;
  createdAt: string;
}

export interface MentorRequest {
  id: string;
  eventId: string;
  mentorId: string;
  mentorName: string;
  teamId?: string | null;
  teamName?: string | null;
  studentUid: string;
  studentName: string;
  topic: string;
  message: string;
  preferredSlot?: string;
  status: MentorRequestStatus;
  replies: MentorRequestReply[];
  createdAt: string;
  updatedAt: string;
}

// ============================================================
// STAGE 2C — Public Project Showcase
// ============================================================

export interface PublicProjectSummary {
  submissionId: string;
  eventId: string;
  eventTitle?: string;
  teamName: string;
  title: string;
  tagline: string;
  description: string;
  track?: string;
  techStack: string[];
  imageUrl?: string;
  repoUrl: string;
  demoUrl?: string;
  videoUrl?: string;
  deckUrl?: string;
  featured: boolean;
  memberNames: string[];
  finalizedAt?: string | null;
}

// ============================================================
// STAGE 2D — Judge Management & Scoring
// ============================================================

export interface JudgingCriterion {
  id: string;
  label: string;
  description?: string;
  maxScore: number;
  weight: number; // relative positive weight
}

export interface JudgeAssignment {
  id: string; // `${eventId}_${judgeUid}`
  eventId: string;
  eventTitle?: string;
  judgeUid: string;
  judgeEmail: string;
  judgeName: string;
  active: boolean;
  assignedAt: string;
  updatedAt: string;
}

export type ScoreStatus = 'draft' | 'final';

export interface JudgeScoreRecord {
  id: string; // `${eventId}_${submissionId}_${judgeUid}`
  eventId: string;
  submissionId: string;
  teamId: string;
  judgeUid: string;
  judgeName: string;
  criteriaScores: Record<string, number>;
  weightedTotal: number; // normalized 0–100 scale
  rawTotal: number;
  maxPossibleRaw: number;
  feedback: string;
  status: ScoreStatus;
  submittedAt?: string | null;
  updatedAt: string;
}

// ============================================================
// STAGE 2E — Leaderboard & Results
// ============================================================

export type WinnerPlacement = 'winner' | 'runner_up' | 'second_runner_up' | 'honorable_mention' | null;

export interface LeaderboardEntry {
  rank: number;
  submissionId: string;
  eventId: string;
  teamId: string;
  teamName: string;
  title: string;
  tagline: string;
  track?: string;
  judgeCount: number;
  averageScore: number; // 0–100
  criterionAverages: Record<string, number>;
  placement: WinnerPlacement;
  tieBrokenBy?: string | null;
  isPublic: boolean;
}

export interface EventResultsRecord {
  eventId: string;
  resultsPublished: boolean;
  approved: boolean;
  publishedAt?: string | null;
  entries: LeaderboardEntry[];
  criteria: JudgingCriterion[];
  updatedAt: string;
}

// ============================================================
// STAGE 3 — Certificate Management
// ============================================================

export type CertificateType = 'participation' | 'winner' | 'runner_up';

export interface IssuedCertificate {
  certificateId: string;
  eventId: string;
  eventTitle: string;
  uid: string;
  recipientName: string;
  recipientEmail?: string;
  type: CertificateType;
  placementLabel?: string;
  template: 'classic' | 'modern' | 'winner_gold';
  issuedAt: string;
  issuedBy?: string;
  revoked: boolean;
  revokedAt?: string | null;
  verificationUrl: string;
}

// ============================================================
// STAGE 4 — In-App Notification System
// ============================================================

export type NotificationCategory =
  | 'registration'
  | 'deadline'
  | 'team'
  | 'mentor'
  | 'judge'
  | 'results'
  | 'certificate'
  | 'announcement';

export interface NotificationRecord {
  id: string;
  uid: string;
  title: string;
  message: string;
  category: NotificationCategory;
  link?: string | null;
  read: boolean;
  createdAt: string;
  readAt?: string | null;
}

export interface NotificationPreferences {
  uid: string;
  registration: boolean;
  deadline: boolean;
  team: boolean;
  mentor: boolean;
  judge: boolean;
  results: boolean;
  certificate: boolean;
  announcement: boolean;
  updatedAt: string;
}

// ============================================================
// STAGE 5 — Live Platform Analytics
// ============================================================

export interface AnalyticsOverview {
  totals: {
    users: number;
    activeStudents: number;
    events: number;
    registrations: number;
    teams: number;
    submissions: number;
    draftSubmissions: number;
    finalSubmissions: number;
    judges: number;
    scores: number;
    publishedResultsEvents: number;
    certificates: number;
    mentors: number;
    resources: number;
  };
  eventBreakdown: {
    eventId: string;
    title: string;
    type: string;
    registrations: number;
    teams: number;
    submissions: number;
    finalSubmissions: number;
    scores: number;
    certificates: number;
    resultsPublished: boolean;
  }[];
  registrationTrend: { date: string; count: number }[];
  generatedAt: string;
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

