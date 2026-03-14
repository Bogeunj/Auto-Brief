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

export interface FrontendCliToolStatus {
  name: string;
  provider: "claude" | "codex" | "gemini" | "opencode";
  version: string;
  installStatus: string;
  authStatus: string;
  modelStatus: string;
}

export interface FrontendModelOption {
  key: string;
  label: string;
  provider: "codex" | "gemini";
  model: string;
  connected: boolean;
  disabledReason?: string;
}

export interface FrontendProviderAuthPanel {
  provider: "codex" | "gemini" | "claude";
  title: string;
  description: string;
  connected: boolean;
  model?: string;
  loginActive?: boolean;
  loginMode?: "browser" | "device";
  loginUrl?: string;
  deviceCode?: string;
  loginMessage?: string;
  canDisconnect: boolean;
}

export interface FrontendSettingsState {
  codexConnected: boolean;
  codexAccountLabel?: string;
  codexModel?: string;
  codexMaskedKey?: string;
  codexLoginUrl?: string;
  codexDeviceCode?: string;
  codexLoginMode?: "browser" | "device";
  codexLoginMessage?: string;
  codexLoginActive?: boolean;
  geminiConnected: boolean;
  geminiModel?: string;
  themeMode: "light" | "dark";
  activeBriefingModelKey?: string;
  activeBriefingModelLabel?: string;
  briefingModelOptions: FrontendModelOption[];
  providerAuthPanels: FrontendProviderAuthPanel[];
  sourceLimit: number;
  cliTools: FrontendCliToolStatus[];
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
  customTopicText?: string;
  complianceTargetPostTitle?: string;
  channelLogs: string[];
  todayBriefingId?: string;
  todayDraft?: TodayDraft;
  settings: FrontendSettingsState;
}
