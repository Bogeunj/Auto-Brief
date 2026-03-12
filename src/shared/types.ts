export type SourceGrade = "S" | "A" | "B" | "F";
export type SourceAllowedUse = "link_only" | "summary" | "short_quote" | "reuse";
export type ClaimSeverity = "critical" | "major" | "minor";
export type TemplateType = "daily" | "weekly" | "monthly";
export type ContentKind = "hub" | "cluster" | "daily";
export type PostStatus = "draft" | "scheduled" | "published" | "blocked" | "removed";
export type ComplianceGate =
  | "copyright"
  | "defamation"
  | "privacy"
  | "platform_ads"
  | "investment";
export type ComplianceStatus = "pass" | "fail" | "manual_review";
export type ComplianceOverall = "pass" | "fail" | "manual_review";
export type TakedownState = "requested" | "in_review" | "approved" | "rejected" | "removed";
export type DraftTopic = string;

export interface CrawledNewsItem {
  title: string;
  url: string;
  publishedAt: string;
  source: string;
  snippet?: string;
}

export interface TodayDraft {
  topic: DraftTopic;
  categoryKey: string;
  categoryLabel: string;
  topicLabel: string;
  title: string;
  tags?: string[];
  body: string;
  sources: CrawledNewsItem[];
  entries: {
    sourceTitle: string;
    sourceUrl: string;
    sourceName: string;
    publishedAt: string;
    bullets: [string, string, string];
    conclusion: string;
  }[];
  createdAt: string;
}

export interface SourceCard {
  id: string;
  domain: string;
  url: string;
  title: string;
  grade: SourceGrade;
  independenceGroup: string;
  allowedUse: SourceAllowedUse;
  robotsAllowed: boolean;
  licenseNote: string;
  riskFlags: string[];
  createdAt: string;
}

export interface PostSection {
  heading: string;
  content: string;
}

export interface ScheduleMetadata {
  timezone: string;
  scheduledAt: string;
  cadence: TemplateType;
  priority: number;
}

export interface ComplianceResult {
  gate: ComplianceGate;
  status: ComplianceStatus;
  reasons: string[];
}

export interface ComplianceReport {
  postId: string;
  overall: ComplianceOverall;
  results: ComplianceResult[];
  checkedAt: string;
}

export interface InternalLink {
  targetPostId: string;
  targetTitle: string;
  type: ContentKind;
  anchor: string;
}

export interface Post {
  id: string;
  title: string;
  topic: string;
  templateType: TemplateType;
  contentKind: ContentKind;
  sections: PostSection[];
  body: string;
  status: PostStatus;
  claimIds: string[];
  internalLinks: InternalLink[];
  schedule?: ScheduleMetadata;
  compliance?: ComplianceReport;
  createdAt: string;
  updatedAt: string;
}

export interface Claim {
  id: string;
  postId: string;
  text: string;
  severity: ClaimSeverity;
  createdAt: string;
}

export interface Citation {
  id: string;
  claimId: string;
  sourceId: string;
  url: string;
  excerpt?: string;
  createdAt: string;
}

export interface TakedownCase {
  id: string;
  postId: string;
  reason: string;
  previousStatus: PostStatus;
  state: TakedownState;
  createdAt: string;
  updatedAt: string;
}

export interface EvidenceStatus {
  claimId: string;
  severity: ClaimSeverity;
  requiredIndependentSources: number;
  foundIndependentSources: number;
  missingIndependentSources: number;
  passes: boolean;
}

export interface DashboardSummary {
  posts: Record<PostStatus, number>;
  sourcesByGrade: Record<SourceGrade, number>;
  evidence: {
    criticalClaims: number;
    criticalClaimsPassing: number;
    passRate: number;
  };
  compliance: {
    pass: number;
    fail: number;
    manual_review: number;
  };
  takedowns: {
    requested: number;
    in_review: number;
    approved: number;
    rejected: number;
    removed: number;
  };
}
