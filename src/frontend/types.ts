import type {
  ComplianceStatus,
  PostStatus,
  TodayDraft
} from "../shared/types.js";

export interface FrontendCompliance {
  gate: string;
  status: ComplianceStatus;
  reasons: string[];
}

export interface FrontendRecentPost {
  id: string;
  briefingId: string;
  title: string;
  topic: string;
  topicLabel: string;
  categoryLabel: string;
  status: PostStatus;
  updatedAt: string;
}

export interface FrontendTopicGroup {
  categoryKey: string;
  categoryLabel: string;
  topics: {
    key: string;
    label: string;
  }[];
}

export interface FrontendState {
  pipelineCounts: {
    draft: number;
    scheduled: number;
    published: number;
    blocked: number;
    removed: number;
  };
  compliance: FrontendCompliance[];
  recentPosts: FrontendRecentPost[];
  topicGroups: FrontendTopicGroup[];
  selectedTopic: string;
  complianceTargetPostTitle?: string;
  todayDraft?: TodayDraft;
}
