import express, { type NextFunction, type Request, type Response } from "express";
import { randomUUID } from "node:crypto";
import { execFile, spawn, type ChildProcess } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { promisify } from "node:util";
import { z, type ZodTypeAny } from "zod";

import { renderDashboard } from "../frontend/dashboard.js";
import type { FrontendCliToolStatus, FrontendState } from "../frontend/types.js";
import type { DraftTopic, PostStatus, TodayDraft } from "../shared/types.js";
import { createBriefingArchive, type PersistedBriefing } from "./services/briefingArchive.js";
import { buildDashboardSummary } from "./services/dashboard.js";
import { runComplianceChecks } from "./services/compliance.js";
import {
  crawlAndDraftTodayPost as crawlAndDraftTodayPostDefault,
  type AiGenerationConfig,
  type CrawlProgressUpdate
} from "./services/crawler.js";
import { evaluateClaimEvidence } from "./services/evidence.js";
import { createAppSettingsStore } from "./services/settingsStore.js";
import {
  DEFAULT_LINK_BOUNDS,
  recommendInternalLinks
} from "./services/internalLinks.js";
import { applyTakedownTransition, createTakedownCase } from "./services/takedown.js";
import { createPostFromTemplate } from "./services/templates.js";
import {
  decodeCustomTopic,
  encodeCustomTopic,
  DEFAULT_TOPIC,
  isCustomTopic,
  isValidTopic,
  listTopicCategories,
  resolveTopic
} from "./services/topicCatalog.js";
import { InMemoryStore } from "./store.js";
const execFileAsync = promisify(execFile);
const parseBody = <TSchema extends ZodTypeAny>(
  schema: TSchema,
  req: Request,
  res: Response
): z.infer<TSchema> | undefined => {
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      code: "BAD_REQUEST",
      message: parsed.error.issues[0]?.message ?? "Invalid request"
    });
    return undefined;
  }
  return parsed.data;
};

const asyncRoute = (
  handler: (req: Request, res: Response, next: NextFunction) => Promise<void>
) => {
  return (req: Request, res: Response, next: NextFunction): void => {
    Promise.resolve(handler(req, res, next)).catch(next);
  };
};

interface BuildAppOptions {
  crawlAndDraftTodayPost?: (
    topic: DraftTopic,
    context?: {
      openAiConfig?: AiGenerationConfig;
      sourceLimit?: number;
      onProgress?: (update: CrawlProgressUpdate) => void;
    }
  ) => Promise<TodayDraft>;
  archiveDir?: string;
  settingsFilePath?: string;
}

type DraftJobPhase =
  | "queued"
  | "loading_settings"
  | "fetching_rss"
  | "parsing_rss"
  | "fetching_articles"
  | "summarizing"
  | "selecting_entries"
  | "generating_title"
  | "persisting"
  | "completed"
  | "failed";

interface DraftGenerationJob {
  id: string;
  status: "running" | "completed" | "failed";
  phase: DraftJobPhase;
  percent: number;
  message: string;
  startedAt: string;
  finishedAt?: string;
  topic: string;
  modelKey?: string;
  sourceLimit: number;
  completed?: number;
  total?: number;
  succeeded?: number;
  result?: {
    title: string;
    postId: string;
    briefingId: string;
  };
  error?: string;
}

type BriefingProviderKey = "codex" | "gemini";
type AuthProviderKey = "codex" | "gemini" | "claude";

interface ConnectedModelOption {
  key: string;
  label: string;
  provider: BriefingProviderKey;
  model: string;
  connected: boolean;
  disabledReason?: string;
}

interface ToolProbeState {
  geminiInstalled: boolean;
  geminiVersion?: string;
  geminiConnected: boolean;
  geminiModel?: string;
  claudeInstalled: boolean;
  claudeVersion?: string;
  claudeConnected: boolean;
  claudeModel?: string;
  codexInstalled: boolean;
  codexVersion?: string;
  codexConnected: boolean;
}

interface ProviderLoginState {
  provider: AuthProviderKey;
  mode: "browser" | "device";
  url?: string;
  code?: string;
  message?: string;
  capturedAt: string;
  active?: boolean;
}

interface PendingProviderConfig {
  provider: AuthProviderKey;
  model: string;
}

const CLAUDE_CANDIDATE_MODELS = ["claude-sonnet-4-5", "claude-opus-4-1"];

const CODEX_CANDIDATE_MODELS = [
  "gpt-5.4",
  "gpt-5.3-codex",
  "gpt-5.3-codex-spark",
  "gpt-5.2-codex",
  "gpt-5.2",
  "gpt-5.1-codex-max",
  "gpt-5.1",
  "gpt-5.1-codex",
  "gpt-5-codex",
  "gpt-5-codex-mini",
  "gpt-5"
];
const GEMINI_CANDIDATE_MODELS = ["gemini-2.5-flash", "gemini-2.5-pro", "gemini-2.0-flash"];

const uniqueStrings = (values: Array<string | undefined>): string[] =>
  [...new Set(values.map((value) => value?.trim()).filter((value): value is string => Boolean(value)))];

const topicSchema = z.string().refine((value) => isValidTopic(value), {
  message: "invalid topic"
});

const CODEX_HOME_DIR = resolve(process.cwd(), "data", "codex-home");

const ensureCodexHome = async (): Promise<string> => {
  await mkdir(CODEX_HOME_DIR, { recursive: true });
  const configPath = resolve(CODEX_HOME_DIR, "config.toml");
  let current = "";
  try {
    current = await readFile(configPath, "utf8");
  } catch {}

  if (!current.includes('cli_auth_credentials_store = "file"')) {
    const prefix = current.trimEnd();
    const next = `${prefix}${prefix ? "\n" : ""}cli_auth_credentials_store = "file"\n`;
    await writeFile(configPath, next, "utf8");
  }

  return CODEX_HOME_DIR;
};

export const buildApp = (options: BuildAppOptions = {}) => {
  const app = express();
  const store = new InMemoryStore();
  const crawlAndDraft =
    options.crawlAndDraftTodayPost ??
    ((topic: DraftTopic, context) =>
      crawlAndDraftTodayPostDefault(topic, undefined, undefined, {
        openAiConfig: context?.openAiConfig,
        sourceLimit: context?.sourceLimit,
        onProgress: context?.onProgress
      }));
  const archive = createBriefingArchive(
    options.archiveDir ?? resolve(process.cwd(), "data", "briefings")
  );
  const settingsStore = createAppSettingsStore(
    options.settingsFilePath ??
      (options.archiveDir
        ? `${options.archiveDir.replace(/\/+$/, "")}-settings.json`
        : resolve(process.cwd(), "data", "settings.json"))
  );
  let latestTodayDraft: TodayDraft | undefined;
  let latestDraftPostId: string | undefined;
  let latestBriefingId: string | undefined;
  let latestSelectedTopic: DraftTopic = DEFAULT_TOPIC;
  const draftJobs = new Map<string, DraftGenerationJob>();
  let toolProbeCache: { value: ToolProbeState; checkedAt: number } | undefined;
  const latestProviderLoginState: Partial<Record<AuthProviderKey, ProviderLoginState>> = {};
  const activeProviderLoginProcess: Partial<Record<AuthProviderKey, ChildProcess>> = {};
  const pendingProviderConfig: Partial<Record<AuthProviderKey, PendingProviderConfig>> = {};
  const channelLogs: string[] = [];

  const pushChannelLog = (message: string): void => {
    channelLogs.unshift(`[${new Date().toISOString()}] ${message}`);
    if (channelLogs.length > 80) {
      channelLogs.length = 80;
    }
  };

  const parseCodexLoginState = (output: string, mode: "browser" | "device"): ProviderLoginState => {
    const urlMatch = output.match(/https:\/\/[^\s]+/);
    const deviceCodeMatch =
      mode === "device"
        ? output.match(/Enter this one-time code[^\n]*\n\s*([A-Z0-9-]{6,})/i)
        : undefined;

    return {
      provider: "codex",
      mode,
      url: urlMatch?.[0],
      code: deviceCodeMatch?.[1],
      message: output.replace(/\u001b\[[0-9;]*m/g, "").trim(),
      capturedAt: new Date().toISOString()
    };
  };

  const stopActiveProviderLogin = (provider: AuthProviderKey): void => {
    const active = activeProviderLoginProcess[provider];
    if (!active || active.killed) {
      delete activeProviderLoginProcess[provider];
      return;
    }

    try {
      active.kill("SIGTERM");
    } catch {}
    delete activeProviderLoginProcess[provider];
  };

  const startCodexLogin = async (mode: "browser" | "device"): Promise<ProviderLoginState> => {
    stopActiveProviderLogin("codex");
    const codexHome = await ensureCodexHome();

    const args = ["login"];
    if (mode === "device") {
      args.push("--device-auth");
    }

    const child = spawn("codex", args, {
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        ...process.env,
        CODEX_HOME: codexHome
      }
    });
    activeProviderLoginProcess.codex = child;

    let combinedOutput = "";

    const updateState = (): ProviderLoginState => {
      const parsed = parseCodexLoginState(combinedOutput, mode);
      latestProviderLoginState.codex = {
        ...parsed,
        active: child.exitCode === null
      };
      return latestProviderLoginState.codex;
    };

    return await new Promise<ProviderLoginState>((resolve) => {
      let settled = false;

      const settle = (state: ProviderLoginState): void => {
        if (settled) {
          return;
        }
        settled = true;
        resolve(state);
      };

      const maybeSettle = (): void => {
        const state = updateState();
        if ((mode === "browser" && state.url) || (mode === "device" && state.url && state.code)) {
          settle(state);
        }
      };

      const handleChunk = (chunk: string | Buffer): void => {
        combinedOutput += String(chunk);
        maybeSettle();
      };

      child.stdout.on("data", handleChunk);
      child.stderr.on("data", handleChunk);

      child.on("error", () => {
        const state = updateState();
        settle({
          ...state,
          active: false,
          message:
            state.message ||
            "Codex 로그인 안내를 가져오지 못했습니다. 터미널에서 codex login 또는 codex login --device-auth 를 실행해 주세요."
        });
      });

      child.on("exit", async () => {
        const finalState = {
          ...updateState(),
          active: false
        };
        delete activeProviderLoginProcess.codex;
        const refreshedTools = await probeTools(true);
        latestProviderLoginState.codex = {
          ...finalState,
          active: false,
          message: finalState.message || (refreshedTools.codexConnected ? "Successfully logged in" : finalState.message)
        };
        if (refreshedTools.codexConnected) {
          const currentSettings = await settingsStore.read();
          const nextConfig = pendingProviderConfig.codex ?? {
            model: currentSettings.codexConnection?.model ?? CODEX_CANDIDATE_MODELS[0]
          };
          await settingsStore.connectCodex({
            accountLabel: currentSettings.codexConnection?.accountLabel ?? "codex-main",
            model: nextConfig.model
          });
          pushChannelLog("Codex CLI 로그인 완료가 감지되었습니다.");
        }
        delete pendingProviderConfig.codex;
        settle(latestProviderLoginState.codex);
      });

      setTimeout(() => {
        settle(updateState());
      }, 2500);
    });
  };

  const probeTools = async (forceRefresh = false): Promise<ToolProbeState> => {
    if (process.env.NODE_ENV === "test") {
      return {
        geminiInstalled: false,
        geminiConnected: false,
        claudeInstalled: false,
        claudeConnected: false,
        codexInstalled: true,
        codexVersion: "codex-cli 0.106.0",
        codexConnected: true
      };
    }

    if (!forceRefresh && toolProbeCache && Date.now() - toolProbeCache.checkedAt < 5000) {
      return toolProbeCache.value;
    }

    const nextState: ToolProbeState = {
      geminiInstalled: false,
      geminiConnected: false,
      claudeInstalled: false,
      claudeConnected: false,
      codexInstalled: false,
      codexConnected: false
    };

    try {
      const { stdout } = await execFileAsync("gemini", ["--version"], { timeout: 5000 });
      nextState.geminiInstalled = true;
      nextState.geminiVersion = stdout.trim() || "gemini-cli";
    } catch {
      nextState.geminiInstalled = false;
    }

    if (nextState.geminiInstalled) {
      try {
        const geminiProbeModel = process.env.GEMINI_MODEL ?? "gemini-2.5-flash";
        await execFileAsync(
          "gemini",
          [
            "-p",
            "Reply with READY only.",
            "-m",
            geminiProbeModel
          ],
          { timeout: 15000, maxBuffer: 1024 * 1024 }
        );
        nextState.geminiConnected = true;
        nextState.geminiModel = geminiProbeModel;
      } catch {
        nextState.geminiConnected = false;
      }
    }

    try {
      const { stdout, stderr } = await execFileAsync("claude", ["--version"], { timeout: 5000 });
      nextState.claudeInstalled = true;
      nextState.claudeVersion = stdout.trim() || stderr.trim() || "claude";
    } catch {
      nextState.claudeInstalled = false;
    }

    if (nextState.claudeInstalled) {
      try {
        const { stdout, stderr } = await execFileAsync("claude", ["auth", "status"], {
          timeout: 8000,
          maxBuffer: 1024 * 1024
        });
        const combined = `${stdout}\n${stderr}`;
        nextState.claudeConnected = /logged in|authenticated|signed in/i.test(combined);
        nextState.claudeModel = CLAUDE_CANDIDATE_MODELS[0];
      } catch {
        nextState.claudeConnected = false;
      }
    }

    try {
      const { stdout } = await execFileAsync("codex", ["--version"], { timeout: 5000 });
      nextState.codexInstalled = true;
      nextState.codexVersion = stdout.trim() || "codex-cli";
    } catch {
      nextState.codexInstalled = false;
    }

    if (nextState.codexInstalled) {
      try {
        const codexHome = await ensureCodexHome();
        const { stdout, stderr } = await execFileAsync("codex", ["login", "status"], {
          timeout: 5000,
          env: {
            ...process.env,
            CODEX_HOME: codexHome
          }
        });
        const statusText = `${stdout}\n${stderr}`;
        nextState.codexConnected = !/not logged in/i.test(statusText) && /logged in/i.test(statusText);
      } catch {
        nextState.codexConnected = false;
      }
    }

    toolProbeCache = {
      value: nextState,
      checkedAt: Date.now()
    };

    return nextState;
  };

  const buildModelOptions = (
    appSettings: Awaited<ReturnType<typeof settingsStore.read>>,
    toolState: ToolProbeState
  ): ConnectedModelOption[] => {
    const codexConnected = Boolean(appSettings.codexConnection) && toolState.codexInstalled && toolState.codexConnected;
    const geminiConnected = Boolean(appSettings.geminiConnection) && toolState.geminiInstalled && toolState.geminiConnected;
    const codexModels = uniqueStrings([
      appSettings.codexConnection?.model,
      ...CODEX_CANDIDATE_MODELS
    ]);
    const geminiModels = uniqueStrings([
      appSettings.geminiConnection?.model,
      toolState.geminiModel,
      ...GEMINI_CANDIDATE_MODELS
    ]);

    return [
      ...codexModels.map((model) => ({
        key: `codex:${model}`,
        label: `Codex CLI · ${model}`,
        provider: "codex" as const,
        model,
        connected: codexConnected,
        disabledReason: codexConnected ? undefined : "Codex CLI 로그인 필요"
      })),
      ...geminiModels.map((model) => ({
        key: `gemini:${model}`,
        label: `Gemini CLI · ${model}`,
        provider: "gemini" as const,
        model,
        connected: geminiConnected,
        disabledReason: toolState.geminiInstalled ? "Gemini OAuth 미확인" : "Gemini CLI 미설치"
      }))
    ];
  };

  const resolveActiveModelOption = (
    modelOptions: ConnectedModelOption[],
    requestedKey?: string
  ): ConnectedModelOption | undefined => {
    const requested = modelOptions.find((option) => option.key === requestedKey && option.connected);
    if (requested) {
      return requested;
    }

    return modelOptions.find((option) => option.connected);
  };

  app.use(express.json());
  app.use(express.urlencoded({ extended: true }));

  const generateTodayDraft = async (
    topic: DraftTopic,
    requestedModelKey?: string,
    requestedSourceLimit?: number,
    onProgress?: (update: { phase: DraftJobPhase; percent: number; message: string; completed?: number; total?: number; succeeded?: number }) => void
  ): Promise<{ draft: TodayDraft; postId: string; briefingId: string }> => {
    const resolvedTopic = resolveTopic(topic);
    onProgress?.({
      phase: "loading_settings",
      percent: 5,
      message: `모델과 생성 조건을 불러오는 중입니다.`
    });
    const appSettings = await settingsStore.read();
    const toolState = await probeTools();
    const modelOptions = buildModelOptions(appSettings, toolState);
    const activeModel = resolveActiveModelOption(modelOptions, requestedModelKey ?? appSettings.briefingPreferences?.modelKey);
    const sourceLimit = Math.min(
      20,
      Math.max(1, Math.trunc(requestedSourceLimit ?? appSettings.briefingPreferences?.sourceLimit ?? 6))
    );

    await settingsStore.updateBriefingPreferences({
      modelKey: activeModel?.key,
      sourceLimit
    });
    pushChannelLog(
      `브리핑 생성 시작 - 주제: ${resolvedTopic.topic.label}, 모델: ${activeModel?.label ?? "없음"}, 기사 수: ${sourceLimit}`
    );

    const openAiConfig =
      activeModel?.provider === "codex"
        ? {
            provider: "codex" as const,
            model: activeModel.model
          }
        : activeModel?.provider === "gemini"
          ? {
              provider: "gemini" as const,
              model: activeModel.model
            }
          : undefined;

    const crawledDraft = await crawlAndDraft(topic, {
      openAiConfig,
      sourceLimit,
      onProgress: (update) => {
        onProgress?.(update);
      }
    });
    const draft: TodayDraft = {
      ...crawledDraft,
      topic,
      categoryKey: crawledDraft.categoryKey ?? resolvedTopic.category.key,
      categoryLabel: crawledDraft.categoryLabel ?? resolvedTopic.category.label,
      topicLabel: crawledDraft.topicLabel ?? resolvedTopic.topic.label
    };
    latestTodayDraft = draft;

    const createdPost = store.createPost(
      createPostFromTemplate({
        title: draft.title,
        topic: draft.topic,
        templateType: "daily",
        contentKind: "daily",
        body: draft.body
      })
    );
    latestDraftPostId = createdPost.id;

    const briefingId = `bf_${randomUUID().replaceAll("-", "")}`;
    const nowIso = new Date().toISOString();
    onProgress?.({
      phase: "persisting",
      percent: 98,
      message: `브리핑 결과를 저장하는 중입니다.`
    });
    const archivedBriefing: PersistedBriefing = {
      id: briefingId,
      title: draft.title,
      categoryKey: draft.categoryKey,
      categoryLabel: draft.categoryLabel,
      topic: draft.topic,
      topicLabel: draft.topicLabel,
      createdAt: draft.createdAt,
      updatedAt: nowIso,
      status: "draft",
      postId: createdPost.id,
      draft
    };
    await archive.save(archivedBriefing);
    latestBriefingId = briefingId;
    latestSelectedTopic = topic;
    pushChannelLog(`브리핑 생성 완료 - 제목: ${draft.title}`);
    onProgress?.({
      phase: "completed",
      percent: 100,
      message: `브리핑 생성을 마쳤습니다.`
    });

    return {
      draft,
      postId: createdPost.id,
      briefingId
    };
  };

  const syncBriefingStatusByPostId = async (postId: string, status: PostStatus): Promise<void> => {
    const archivedBriefings = await archive.list();
    const target = archivedBriefings.find((briefing) => briefing.postId === postId);
    if (!target) {
      return;
    }

    await archive.save({
      ...target,
      status,
      updatedAt: new Date().toISOString()
    });
  };

  const maskApiKey = (apiKey?: string): string => {
    if (!apiKey) {
      return "CLI 로그인 사용";
    }
    if (apiKey.length <= 10) {
      return "********";
    }
    return `${apiKey.slice(0, 6)}...${apiKey.slice(-4)}`;
  };

  const buildCliTools = (
    codexModel: string | undefined,
    claudeModel: string | undefined,
    toolState: ToolProbeState
  ): FrontendCliToolStatus[] => [
    {
      name: "Claude Code",
      provider: "claude",
      version: toolState.claudeVersion ?? "미설치",
      installStatus: toolState.claudeInstalled ? "설치됨" : "미설치",
      authStatus: toolState.claudeInstalled
        ? toolState.claudeConnected
          ? "연결됨"
          : "미연결"
        : "미설치",
      modelStatus: claudeModel ?? toolState.claudeModel ?? "모델 목록 없음"
    },
    {
      name: "Codex CLI",
      provider: "codex",
      version: toolState.codexVersion ?? "미설치",
      installStatus: toolState.codexInstalled ? "설치됨" : "미설치",
      authStatus: toolState.codexInstalled ? (toolState.codexConnected ? "연결됨" : "미연결") : "미설치",
      modelStatus: codexModel ?? "모델 목록 없음"
    },
    {
      name: "Gemini CLI",
      provider: "gemini",
      version: toolState.geminiVersion ?? "미설치",
      installStatus: toolState.geminiInstalled ? "설치됨" : "미설치",
      authStatus: toolState.geminiInstalled
        ? toolState.geminiConnected
          ? "연결됨"
          : "미연결"
        : "미설치",
      modelStatus: toolState.geminiModel ?? "모델 목록 없음"
    },
    {
      name: "OpenCode",
      provider: "opencode",
      version: "1.2.15",
      installStatus: "설치됨",
      authStatus: "인증됨",
      modelStatus: "모델 목록 없음"
    }
  ];

  const buildLiveCliStatus = async (forceRefresh = false) => {
    const appSettings = await settingsStore.read();
    const codexConnection = appSettings.codexConnection;
    const shouldForceProbe =
      forceRefresh || ["codex", "gemini", "claude"].some((provider) => Boolean(latestProviderLoginState[provider as AuthProviderKey]?.active));
    const toolState = await probeTools(shouldForceProbe);
    const codexConnected = Boolean(appSettings.codexConnection) && toolState.codexInstalled && toolState.codexConnected;
    const visibleCodexLoginState =
      codexConnected && !latestProviderLoginState.codex?.active
        ? /Successfully logged in/i.test(latestProviderLoginState.codex?.message ?? "")
          ? {
              ...latestProviderLoginState.codex,
              url: undefined,
              code: undefined,
              message: "Codex CLI 로그인 세션이 확인되었습니다.",
              active: false
            }
          : undefined
        : latestProviderLoginState.codex;
    const visibleGeminiLoginState = latestProviderLoginState.gemini;
    const visibleClaudeLoginState = latestProviderLoginState.claude;
    const geminiConnected = Boolean(appSettings.geminiConnection) && toolState.geminiInstalled && toolState.geminiConnected;
    const claudeConnected = Boolean(appSettings.claudeConnection) && toolState.claudeInstalled && toolState.claudeConnected;
    const claudeModel = appSettings.claudeConnection?.model ?? toolState.claudeModel ?? CLAUDE_CANDIDATE_MODELS[0];
    const providerAuthPanels = [
      {
        provider: "codex" as const,
        title: "Codex CLI 로그인 연결",
        description: "Codex는 로그인 완료 시 자동으로 연결됩니다. 원하는 로그인 방식만 시작하면 됩니다.",
        connected: codexConnected,
        model: codexConnection?.model ?? CODEX_CANDIDATE_MODELS[0],
        loginActive: visibleCodexLoginState?.active,
        loginMode: visibleCodexLoginState?.mode,
        loginUrl: visibleCodexLoginState?.url,
        deviceCode: visibleCodexLoginState?.code,
        loginMessage: visibleCodexLoginState?.message,
        canDisconnect: true
      },
      {
        provider: "gemini" as const,
        title: "Gemini CLI 로그인 연결",
        description:
          "Gemini는 Codex와 같은 패널 흐름으로 연결되며, 로그인 시작 시 현재 CLI 인증 세션을 점검하고 성공하면 자동으로 연결합니다.",
        connected: geminiConnected,
        model: appSettings.geminiConnection?.model ?? toolState.geminiModel ?? GEMINI_CANDIDATE_MODELS[0],
        loginActive: visibleGeminiLoginState?.active,
        loginMode: visibleGeminiLoginState?.mode,
        loginUrl: visibleGeminiLoginState?.url,
        deviceCode: visibleGeminiLoginState?.code,
        loginMessage: visibleGeminiLoginState?.message,
        canDisconnect: true
      },
      {
        provider: "claude" as const,
        title: "Claude Code 로그인 연결",
        description:
          "Claude도 같은 패널 구조를 사용합니다. 현재는 설치 여부와 인증 상태를 점검해 연결 가능 여부를 안내합니다.",
        connected: claudeConnected,
        model: claudeModel,
        loginActive: visibleClaudeLoginState?.active,
        loginMode: visibleClaudeLoginState?.mode,
        loginUrl: visibleClaudeLoginState?.url,
        deviceCode: visibleClaudeLoginState?.code,
        loginMessage: visibleClaudeLoginState?.message,
        canDisconnect: true
      }
    ];

    return {
      appSettings,
      codexConnection,
      toolState,
      codexConnected,
      geminiConnected,
      claudeConnected,
      claudeModel,
      visibleCodexLoginState,
      cliTools: buildCliTools(codexConnection?.model, claudeModel, toolState),
      providerAuthPanels
    };
  };

  const buildFrontendState = async (): Promise<FrontendState> => {
    const archivedBriefings = await archive.list();
    const {
      appSettings,
      codexConnection,
      toolState,
      codexConnected,
      geminiConnected,
      claudeConnected,
      claudeModel,
      visibleCodexLoginState,
      cliTools,
      providerAuthPanels
    } = await buildLiveCliStatus(false);
    const modelOptions = buildModelOptions(appSettings, toolState);
    const activeModel = resolveActiveModelOption(modelOptions, appSettings.briefingPreferences?.modelKey);

    if (archivedBriefings.length > 0 && !latestBriefingId) {
      latestBriefingId = archivedBriefings[0].id;
      latestTodayDraft = archivedBriefings[0].draft;
      latestDraftPostId = archivedBriefings[0].postId;
      latestSelectedTopic = archivedBriefings[0].topic;
    }

    const currentTopicKey = String(latestSelectedTopic);
    if (!isValidTopic(currentTopicKey) && !isCustomTopic(currentTopicKey)) {
      latestSelectedTopic = DEFAULT_TOPIC;
    }

    const posts = store.listPosts();

    const postsByUpdated = [...posts].sort((left, right) =>
      right.updatedAt.localeCompare(left.updatedAt)
    );
    const complianceByGate = new Map<string, { gate: string; status: "pass" | "fail" | "manual_review"; reasons: string[] }>();
    for (const post of postsByUpdated) {
      for (const entry of post.compliance?.results ?? []) {
        if (!complianceByGate.has(entry.gate)) {
          complianceByGate.set(entry.gate, {
            gate: entry.gate,
            status: entry.status,
            reasons: entry.reasons
          });
        }
      }
    }

    const recentPosts = archivedBriefings.map((briefing) => ({
      id: briefing.id,
      briefingId: briefing.id,
      title: briefing.title,
      topic: briefing.topic,
      topicLabel: briefing.topicLabel,
      categoryLabel: briefing.categoryLabel,
      status: briefing.status,
      updatedAt: briefing.updatedAt
    }));

    const pipelineCounts = {
      draft: archivedBriefings.filter((briefing) => briefing.status === "draft").length,
      scheduled: archivedBriefings.filter((briefing) => briefing.status === "scheduled").length,
      published: archivedBriefings.filter((briefing) => briefing.status === "published").length,
      blocked: archivedBriefings.filter((briefing) => briefing.status === "blocked").length,
      removed: archivedBriefings.filter((briefing) => briefing.status === "removed").length
    };

    const complianceTargetPostTitle = latestDraftPostId
      ? store.getPost(latestDraftPostId)?.title
      : undefined;

    return {
      pipelineCounts,
      compliance: [...complianceByGate.values()],
      recentPosts,
      topicGroups: listTopicCategories().map((category) => ({
        categoryKey: category.key,
        categoryLabel: category.label,
        topics: category.topics.map((topic) => ({
          key: topic.key,
          label: topic.label
        }))
      })),
      selectedTopic: latestSelectedTopic,
      customTopicText: decodeCustomTopic(latestSelectedTopic),
      complianceTargetPostTitle,
      channelLogs,
      todayDraft: latestTodayDraft,
      settings: {
        codexConnected,
        codexAccountLabel: codexConnection?.accountLabel,
        codexModel: codexConnection?.model ?? CODEX_CANDIDATE_MODELS[0],
        codexMaskedKey: codexConnection ? maskApiKey(codexConnection.apiKey) : undefined,
        codexLoginUrl: visibleCodexLoginState?.url,
        codexDeviceCode: visibleCodexLoginState?.code,
        codexLoginMode: visibleCodexLoginState?.mode,
        codexLoginMessage: visibleCodexLoginState?.message,
        codexLoginActive: visibleCodexLoginState?.active,
        geminiConnected,
        geminiModel: appSettings.geminiConnection?.model ?? toolState.geminiModel ?? GEMINI_CANDIDATE_MODELS[0],
        themeMode: appSettings.uiPreferences?.themeMode ?? "light",
        activeBriefingModelKey: activeModel?.key,
        activeBriefingModelLabel: activeModel?.label,
        briefingModelOptions: modelOptions,
        providerAuthPanels,
        sourceLimit: appSettings.briefingPreferences?.sourceLimit ?? 6,
        cliTools
      }
    };
  };

  const updateDraftJob = (jobId: string, patch: Partial<DraftGenerationJob>): DraftGenerationJob | undefined => {
    const existing = draftJobs.get(jobId);
    if (!existing) {
      return undefined;
    }
    const next: DraftGenerationJob = {
      ...existing,
      ...patch
    };
    draftJobs.set(jobId, next);
    return next;
  };

  const serializeDraftJob = (job: DraftGenerationJob) => ({
    ...job,
    elapsedMs: (job.finishedAt ? new Date(job.finishedAt).getTime() : Date.now()) - new Date(job.startedAt).getTime()
  });

  const resolveDraftTopicInput = (body: {
    topic: string;
    customTopic?: string;
    topicMode?: "preset" | "custom";
  }): { topicForDraft: DraftTopic; customTopic?: string } | undefined => {
    const customTopic = body.customTopic?.trim();
    const wantsCustomTopic = body.topicMode === "custom" && Boolean(customTopic);
    const resolvedTopicInput = wantsCustomTopic ? encodeCustomTopic(customTopic as string) : body.topic;
    const parsed = topicSchema.safeParse(resolvedTopicInput);
    if (!parsed.success && !wantsCustomTopic) {
      return undefined;
    }

    return {
      topicForDraft: wantsCustomTopic ? encodeCustomTopic(customTopic as string) : parsed.success ? parsed.data : DEFAULT_TOPIC,
      customTopic: wantsCustomTopic ? customTopic : undefined
    };
  };

  app.get("/", asyncRoute(async (_req, res) => {
    const html = renderDashboard(await buildFrontendState());
    res
      .type("html")
      .send(`<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head><body>${html}</body></html>`);
  }));

  app.get("/api/settings/tool-status", asyncRoute(async (_req, res) => {
    const snapshot = await buildLiveCliStatus(false);
    res.json({
      cliTools: snapshot.cliTools,
      providerAuthPanels: snapshot.providerAuthPanels,
      checkedAt: new Date().toISOString()
    });
  }));

  app.post("/api/today-draft/jobs", asyncRoute(async (req, res) => {
    const body = parseBody(
      z.object({
        topic: z.string().min(1),
        customTopic: z.string().optional(),
        topicMode: z.enum(["preset", "custom"]).optional(),
        modelKey: z.string().optional(),
        sourceLimit: z.coerce.number().int().min(1).max(20).optional()
      }),
      req,
      res
    );
    if (!body) {
      return;
    }

    const resolved = resolveDraftTopicInput(body);
    if (!resolved) {
      res.status(400).json({ code: "BAD_REQUEST", message: "invalid topic" });
      return;
    }
    const topicForDraft = resolved.topicForDraft;
    const jobId = `job_${randomUUID().replaceAll("-", "")}`;
    const startedAt = new Date().toISOString();
    const sourceLimit = Math.min(20, Math.max(1, Math.trunc(body.sourceLimit ?? 6)));
    draftJobs.set(jobId, {
      id: jobId,
      status: "running",
      phase: "queued",
      percent: 0,
      message: "브리핑 생성을 대기열에 올렸습니다.",
      startedAt,
      topic: topicForDraft,
      modelKey: body.modelKey,
      sourceLimit
    });

    void generateTodayDraft(topicForDraft, body.modelKey, body.sourceLimit, (update) => {
      updateDraftJob(jobId, {
        phase: update.phase,
        percent: update.percent,
        message: update.message,
        completed: update.completed,
        total: update.total,
        succeeded: update.succeeded
      });
    })
      .then((result) => {
        updateDraftJob(jobId, {
          status: "completed",
          phase: "completed",
          percent: 100,
          message: "브리핑 생성을 마쳤습니다.",
          finishedAt: new Date().toISOString(),
          result: {
            title: result.draft.title,
            postId: result.postId,
            briefingId: result.briefingId
          }
        });
      })
      .catch((error) => {
        updateDraftJob(jobId, {
          status: "failed",
          phase: "failed",
          percent: 100,
          message: "브리핑 생성에 실패했습니다.",
          finishedAt: new Date().toISOString(),
          error: (error as Error).message
        });
      });

    const job = draftJobs.get(jobId);
    res.status(202).json(job ? serializeDraftJob(job) : { id: jobId });
  }));

  app.get("/api/today-draft/jobs/:jobId", asyncRoute(async (req, res) => {
    const job = draftJobs.get(String(req.params.jobId));
    if (!job) {
      res.status(404).json({ code: "NOT_FOUND", message: "draft job not found" });
      return;
    }
    res.json(serializeDraftJob(job));
  }));

  app.post("/today-draft", asyncRoute(async (req, res) => {
    const body = parseBody(
      z.object({
        topic: z.string().min(1),
        customTopic: z.string().optional(),
        topicMode: z.enum(["preset", "custom"]).optional(),
        modelKey: z.string().optional(),
        sourceLimit: z.coerce.number().int().min(1).max(20).optional()
      }),
      req,
      res
    );
    if (!body) {
      return;
    }

    const resolved = resolveDraftTopicInput(body);
    if (!resolved) {
      res.status(400).send("invalid topic");
      return;
    }
    const topicForDraft = resolved.topicForDraft;

    try {
      await generateTodayDraft(topicForDraft, body.modelKey, body.sourceLimit);
      res.redirect(303, "/#today-draft-generator");
    } catch (error) {
      res.status(502).send((error as Error).message);
    }
  }));

  app.post("/compliance/run-latest", asyncRoute(async (_req, res) => {
    if (!latestDraftPostId) {
      res.redirect(303, "/#compliance-panel");
      return;
    }

    const post = store.getPost(latestDraftPostId);
    if (!post) {
      res.redirect(303, "/#compliance-panel");
      return;
    }

    const report = runComplianceChecks(store, post.id);
    const nextStatus: PostStatus =
      report.overall === "fail" ? "blocked" : post.status === "blocked" ? "draft" : post.status;

    if (nextStatus !== post.status) {
      store.updatePost(post.id, { status: nextStatus });
    }

    await syncBriefingStatusByPostId(post.id, nextStatus);

    res.redirect(303, "/#compliance-panel");
  }));

  const setProviderLoginState = (provider: AuthProviderKey, state: Omit<ProviderLoginState, "provider">): void => {
    latestProviderLoginState[provider] = {
      provider,
      ...state
    };
  };

  const connectGeminiFromSession = async (model: string): Promise<boolean> => {
    const toolState = await probeTools(true);
    if (!(toolState.geminiInstalled && toolState.geminiConnected)) {
      return false;
    }
    await settingsStore.connectGemini({ model });
    return true;
  };

  const connectClaudeFromSession = async (model: string): Promise<boolean> => {
    const toolState = await probeTools(true);
    if (!(toolState.claudeInstalled && toolState.claudeConnected)) {
      return false;
    }
    await settingsStore.connectClaude({ model });
    return true;
  };

  app.post("/settings/codex/connect", asyncRoute(async (req, res) => {
    const body = parseBody(
      z.object({
        accountLabel: z.string().trim().optional(),
        model: z.string().min(1)
      }),
      req,
      res
    );
    if (!body) {
      return;
    }

    const toolState = await probeTools(true);
    if (!(toolState.codexInstalled && toolState.codexConnected)) {
      pushChannelLog("Codex CLI 연결 실패 - codex login 세션이 확인되지 않았습니다.");
      res.redirect(303, "/#settings-panel");
      return;
    }

    await settingsStore.connectCodex({
      accountLabel: body.accountLabel || "codex-main",
      model: body.model
    });
    pushChannelLog(`Codex CLI 연결 저장 - 모델: ${body.model}`);

    res.redirect(303, "/#settings-panel");
  }));

  app.post("/settings/codex/login/start", asyncRoute(async (req, res) => {
    const body = parseBody(
      z.object({
        mode: z.enum(["browser", "device"]).default("device"),
        model: z.string().optional()
      }),
      req,
      res
    );
    if (!body) {
      return;
    }

    pendingProviderConfig.codex = {
      provider: "codex",
      model: body.model?.trim() || (await settingsStore.read()).codexConnection?.model || CODEX_CANDIDATE_MODELS[0]
    };
    const selectedCodexModel = pendingProviderConfig.codex.model;

    const currentToolState = await probeTools(true);
    if (currentToolState.codexInstalled && currentToolState.codexConnected) {
      await settingsStore.connectCodex({
        accountLabel: "codex-main",
        model: selectedCodexModel
      });
      delete pendingProviderConfig.codex;
      pushChannelLog(`Codex CLI가 이미 로그인되어 있어 바로 연결했습니다. 모델: ${selectedCodexModel}`);
      res.redirect(303, "/#settings-panel");
      return;
    }

    latestProviderLoginState.codex = await startCodexLogin(body.mode);
    pushChannelLog(
      body.mode === "device"
        ? "Codex CLI 디바이스 코드 로그인을 시작했습니다. 설정 패널의 코드와 링크를 확인하세요."
        : "Codex CLI 브라우저 로그인을 시작했습니다. 설정 패널의 로그인 링크를 확인하세요."
    );
    await probeTools(true);
    res.redirect(303, "/#settings-panel");
  }));

  app.post("/settings/codex/login/cancel", asyncRoute(async (_req, res) => {
    stopActiveProviderLogin("codex");
    delete pendingProviderConfig.codex;
    if (latestProviderLoginState.codex) {
      latestProviderLoginState.codex = {
        ...latestProviderLoginState.codex,
        active: false,
        message: "Codex 로그인 대기를 취소했습니다."
      };
    }
    pushChannelLog("Codex CLI 로그인 대기를 취소했습니다.");
    res.redirect(303, "/#settings-panel");
  }));

  app.post("/settings/codex/disconnect", asyncRoute(async (_req, res) => {
    stopActiveProviderLogin("codex");
    delete pendingProviderConfig.codex;
    delete latestProviderLoginState.codex;
    try {
      const codexHome = await ensureCodexHome();
      await execFileAsync("codex", ["logout"], {
        timeout: 10000,
        env: {
          ...process.env,
          CODEX_HOME: codexHome
        }
      });
    } catch {}
    await settingsStore.disconnectCodex();
    await probeTools(true);
    pushChannelLog("Codex CLI 연결 해제 요청 처리");
    res.redirect(303, "/#settings-panel");
  }));

  app.post("/settings/gemini/connect", asyncRoute(async (req, res) => {
    const body = parseBody(
      z.object({
        model: z.string().min(1)
      }),
      req,
      res
    );
    if (!body) {
      return;
    }

    if (!(await connectGeminiFromSession(body.model))) {
      pushChannelLog("Gemini CLI 연결 실패 - Gemini OAuth 세션이 확인되지 않았습니다.");
      res.redirect(303, "/#settings-panel");
      return;
    }

    setProviderLoginState("gemini", {
      mode: "browser",
      active: false,
      message: "Gemini CLI 인증 세션이 확인되었습니다.",
      capturedAt: new Date().toISOString()
    });
    pushChannelLog(`Gemini CLI 연결 저장 - 모델: ${body.model}`);
    res.redirect(303, "/#settings-panel");
  }));

  app.post("/settings/gemini/login/start", asyncRoute(async (req, res) => {
    const body = parseBody(
      z.object({
        mode: z.enum(["browser", "device"]).default("browser"),
        model: z.string().optional()
      }),
      req,
      res
    );
    if (!body) {
      return;
    }

    const selectedModel = body.model?.trim() || (await settingsStore.read()).geminiConnection?.model || GEMINI_CANDIDATE_MODELS[0];
    pendingProviderConfig.gemini = {
      provider: "gemini",
      model: selectedModel
    };
    setProviderLoginState("gemini", {
      mode: body.mode,
      active: true,
      message: "Gemini CLI 인증 세션을 점검하고 있습니다.",
      capturedAt: new Date().toISOString()
    });

    if (await connectGeminiFromSession(selectedModel)) {
      setProviderLoginState("gemini", {
        mode: body.mode,
        active: false,
        message: "Gemini CLI 인증 세션이 확인되었습니다.",
        capturedAt: new Date().toISOString()
      });
      delete pendingProviderConfig.gemini;
      pushChannelLog(`Gemini CLI 인증 세션 확인 후 바로 연결했습니다. 모델: ${selectedModel}`);
    } else {
      setProviderLoginState("gemini", {
        mode: body.mode,
        active: false,
        message:
          "Gemini CLI는 웹에서 직접 OAuth를 시작할 수 없습니다. 터미널에서 `gemini`를 실행한 뒤 `/auth login`을 완료하고 다시 로그인 시작을 눌러 주세요.",
        capturedAt: new Date().toISOString()
      });
      delete pendingProviderConfig.gemini;
      pushChannelLog("Gemini CLI 로그인 확인 실패 - 터미널에서 /auth login 완료가 필요합니다.");
    }

    await probeTools(true);
    res.redirect(303, "/#settings-panel");
  }));

  app.post("/settings/gemini/login/cancel", asyncRoute(async (_req, res) => {
    stopActiveProviderLogin("gemini");
    delete pendingProviderConfig.gemini;
    setProviderLoginState("gemini", {
      mode: "browser",
      active: false,
      message: "Gemini 로그인 확인 대기를 취소했습니다.",
      capturedAt: new Date().toISOString()
    });
    pushChannelLog("Gemini CLI 로그인 확인 대기를 취소했습니다.");
    res.redirect(303, "/#settings-panel");
  }));

  app.post("/settings/gemini/disconnect", asyncRoute(async (_req, res) => {
    await settingsStore.disconnectGemini();
    delete latestProviderLoginState.gemini;
    pushChannelLog("Gemini CLI 연결 해제 - 앱에서 Gemini 선택을 제거했습니다.");
    res.redirect(303, "/#settings-panel");
  }));

  app.post("/settings/claude/login/start", asyncRoute(async (req, res) => {
    const body = parseBody(
      z.object({
        mode: z.enum(["browser", "device"]).default("browser"),
        model: z.string().optional()
      }),
      req,
      res
    );
    if (!body) {
      return;
    }

    const selectedModel = body.model?.trim() || (await settingsStore.read()).claudeConnection?.model || CLAUDE_CANDIDATE_MODELS[0];
    pendingProviderConfig.claude = {
      provider: "claude",
      model: selectedModel
    };
    const toolState = await probeTools(true);
    if (!toolState.claudeInstalled) {
      delete pendingProviderConfig.claude;
      setProviderLoginState("claude", {
        mode: body.mode,
        active: false,
        message: "Claude Code CLI가 설치되어 있지 않습니다. 설치 후 다시 로그인 시작을 눌러 주세요.",
        capturedAt: new Date().toISOString()
      });
      pushChannelLog("Claude Code 로그인 시작 실패 - CLI가 설치되어 있지 않습니다.");
      res.redirect(303, "/#settings-panel");
      return;
    }

    if (await connectClaudeFromSession(selectedModel)) {
      setProviderLoginState("claude", {
        mode: body.mode,
        active: false,
        message: "Claude Code 인증 세션이 확인되었습니다.",
        capturedAt: new Date().toISOString()
      });
      delete pendingProviderConfig.claude;
      pushChannelLog(`Claude Code 인증 세션 확인 후 연결했습니다. 모델: ${selectedModel}`);
    } else {
      setProviderLoginState("claude", {
        mode: body.mode,
        active: false,
        message: "Claude Code CLI의 인증 상태를 자동 확인하지 못했습니다. 터미널에서 Claude 인증을 완료한 뒤 다시 로그인 시작을 눌러 주세요.",
        capturedAt: new Date().toISOString()
      });
      delete pendingProviderConfig.claude;
      pushChannelLog("Claude Code 로그인 확인 실패 - 수동 인증 확인이 필요합니다.");
    }

    res.redirect(303, "/#settings-panel");
  }));

  app.post("/settings/claude/login/cancel", asyncRoute(async (_req, res) => {
    stopActiveProviderLogin("claude");
    delete pendingProviderConfig.claude;
    setProviderLoginState("claude", {
      mode: "browser",
      active: false,
      message: "Claude 로그인 확인 대기를 취소했습니다.",
      capturedAt: new Date().toISOString()
    });
    pushChannelLog("Claude Code 로그인 확인 대기를 취소했습니다.");
    res.redirect(303, "/#settings-panel");
  }));

  app.post("/settings/claude/disconnect", asyncRoute(async (_req, res) => {
    await settingsStore.disconnectClaude();
    delete latestProviderLoginState.claude;
    pushChannelLog("Claude Code 연결 해제 - 앱에서 Claude 선택을 제거했습니다.");
    res.redirect(303, "/#settings-panel");
  }));

  app.post("/settings/tools/refresh", asyncRoute(async (_req, res) => {
    await probeTools(true);
    res.redirect(303, "/#settings-panel");
  }));

  app.post("/settings/briefing-preferences", asyncRoute(async (req, res) => {
    const body = parseBody(
      z.object({
        modelKey: z.string().optional(),
        sourceLimitPreset: z.coerce.number().int().min(1).max(20).optional(),
        sourceLimit: z.coerce.number().int().min(1).max(20)
      }),
      req,
      res
    );
    if (!body) {
      return;
    }

    const appSettings = await settingsStore.read();
    const toolState = await probeTools();
    const modelOptions = buildModelOptions(appSettings, toolState);
    const activeModel = resolveActiveModelOption(modelOptions, body.modelKey);

    await settingsStore.updateBriefingPreferences({
      modelKey: activeModel?.key,
      sourceLimit: body.sourceLimit || body.sourceLimitPreset || 6
    });

    res.redirect(303, "/#today-draft-generator");
  }));

  app.post("/settings/ui", asyncRoute(async (req, res) => {
    const body = parseBody(
      z.object({
        themeMode: z.enum(["light", "dark"])
      }),
      req,
      res
    );
    if (!body) {
      return;
    }

    await settingsStore.updateUiPreferences({ themeMode: body.themeMode });
    pushChannelLog(`일반 설정 변경 - 테마: ${body.themeMode === "dark" ? "다크모드" : "일반 모드"}`);
    res.redirect(303, "/#settings-panel");
  }));

  app.post("/api/drafts/today", asyncRoute(async (req, res) => {
    const body = parseBody(
      z.object({
        topic: z.string().min(1),
        customTopic: z.string().optional(),
        topicMode: z.enum(["preset", "custom"]).optional(),
        modelKey: z.string().optional(),
        sourceLimit: z.coerce.number().int().min(1).max(20).optional()
      }),
      req,
      res
    );
    if (!body) {
      return;
    }

    const resolved = resolveDraftTopicInput(body);
    if (!resolved) {
      res.status(400).json({ code: "INVALID_TOPIC", message: "invalid topic" });
      return;
    }

    try {
      const generated = await generateTodayDraft(resolved.topicForDraft, body.modelKey, body.sourceLimit);
      res.json({ ...generated.draft, postId: generated.postId, briefingId: generated.briefingId });
    } catch (error) {
      res.status(502).json({ code: "CRAWL_FAILED", message: (error as Error).message });
    }
  }));

  app.get("/api/briefings", asyncRoute(async (_req, res) => {
    const listed = await archive.list();
    res.json(listed);
  }));

  app.post("/briefings/:briefingId/delete", asyncRoute(async (req, res) => {
    const briefingId = String(req.params.briefingId);
    const existing = await archive.read(briefingId);
    if (existing?.postId) {
      store.deletePost(existing.postId);
    }

    await archive.remove(briefingId);

    if (latestBriefingId === briefingId) {
      const remaining = await archive.list();
      if (remaining[0]) {
        latestBriefingId = remaining[0].id;
        latestTodayDraft = remaining[0].draft;
        latestDraftPostId = remaining[0].postId;
        latestSelectedTopic = remaining[0].topic;
      } else {
        latestBriefingId = undefined;
        latestTodayDraft = undefined;
        latestDraftPostId = undefined;
        latestSelectedTopic = DEFAULT_TOPIC;
      }
    }

    res.redirect(303, "/#recent-drafts");
  }));

  app.post("/api/sources", (req, res) => {
    const body = parseBody(
      z.object({
        domain: z.string().min(1),
        url: z.string().url(),
        title: z.string().min(1),
        grade: z.enum(["S", "A", "B", "F"]),
        independenceGroup: z.string().min(1),
        allowedUse: z.enum(["link_only", "summary", "short_quote", "reuse"]).optional(),
        robotsAllowed: z.boolean().optional(),
        licenseNote: z.string().optional(),
        riskFlags: z.array(z.string()).optional()
      }),
      req,
      res
    );
    if (!body) {
      return;
    }

    const source = store.createSource(body);
    res.status(201).json(source);
  });

  app.get("/api/sources", (_req, res) => {
    res.json(store.listSources());
  });

  app.post("/api/posts", (req, res) => {
    const body = parseBody(
      z.object({
        title: z.string().min(1),
        topic: z.string().min(1),
        templateType: z.enum(["daily", "weekly", "monthly"]),
        contentKind: z.enum(["hub", "cluster", "daily"]),
        body: z.string().optional()
      }),
      req,
      res
    );
    if (!body) {
      return;
    }

    const postDraft = createPostFromTemplate(body);
    const post = store.createPost(postDraft);
    res.status(201).json(post);
  });

  app.get("/api/posts/:postId", (req, res) => {
    const post = store.getPost(req.params.postId);
    if (!post) {
      res.status(404).json({ code: "NOT_FOUND", message: "Post not found" });
      return;
    }

    res.json(post);
  });

  app.post("/api/posts/:postId/claims", (req, res) => {
    const body = parseBody(
      z.object({
        text: z.string().min(1),
        severity: z.enum(["critical", "major", "minor"])
      }),
      req,
      res
    );
    if (!body) {
      return;
    }

    try {
      const claim = store.createClaim(req.params.postId, body);
      res.status(201).json(claim);
    } catch (error) {
      res.status(404).json({ code: "NOT_FOUND", message: (error as Error).message });
    }
  });

  app.post("/api/claims/:claimId/citations", (req, res) => {
    const body = parseBody(
      z.object({
        sourceId: z.string().min(1),
        url: z.string().url(),
        excerpt: z.string().optional()
      }),
      req,
      res
    );
    if (!body) {
      return;
    }

    try {
      const citation = store.createCitation(req.params.claimId, body);
      res.status(201).json(citation);
    } catch (error) {
      res.status(400).json({ code: "CITATION_REJECTED", message: (error as Error).message });
    }
  });

  app.get("/api/claims/:claimId/evidence-status", (req, res) => {
    try {
      const evidence = evaluateClaimEvidence(store, req.params.claimId);
      res.json(evidence);
    } catch (error) {
      res.status(404).json({ code: "NOT_FOUND", message: (error as Error).message });
    }
  });

  app.post("/api/posts/:postId/compliance/run", (req, res) => {
    try {
      const report = runComplianceChecks(store, req.params.postId);
      res.json(report);
    } catch (error) {
      res.status(404).json({ code: "NOT_FOUND", message: (error as Error).message });
    }
  });

  app.post("/api/posts/:postId/internal-links/recommend", (req, res) => {
    const body = parseBody(
      z
        .object({
          bounds: z
            .object({
              minHub: z.number().int().nonnegative(),
              maxHub: z.number().int().nonnegative(),
              minCluster: z.number().int().nonnegative(),
              maxCluster: z.number().int().nonnegative(),
              maxDaily: z.number().int().nonnegative()
            })
            .refine((value) => value.minHub <= value.maxHub, {
              message: "minHub must be <= maxHub"
            })
            .refine((value) => value.minCluster <= value.maxCluster, {
              message: "minCluster must be <= maxCluster"
            })
            .optional()
        })
        .optional(),
      req,
      res
    );

    if (body === undefined && req.body !== undefined) {
      return;
    }

    try {
      const recommendation = recommendInternalLinks(
        store,
        req.params.postId,
        body?.bounds ?? DEFAULT_LINK_BOUNDS
      );
      res.json(recommendation);
    } catch (error) {
      const message = (error as Error).message;
      const statusCode = message === "Invalid link bounds" ? 400 : 404;
      res.status(statusCode).json({ code: statusCode === 400 ? "BAD_REQUEST" : "NOT_FOUND", message });
    }
  });

  app.post("/api/posts/:postId/schedule", asyncRoute(async (req, res) => {
    const body = parseBody(
      z.object({
        timezone: z.string().min(1),
        scheduledAt: z.string().datetime(),
        cadence: z.enum(["daily", "weekly", "monthly"]),
        priority: z.number().int().min(1).max(5)
      }),
      req,
      res
    );
    if (!body) {
      return;
    }

    try {
      const post = store.setPostSchedule(String(req.params.postId), body);
      await syncBriefingStatusByPostId(post.id, post.status);
      res.json(post);
    } catch (error) {
      res.status(404).json({ code: "NOT_FOUND", message: (error as Error).message });
    }
  }));

  app.post("/api/posts/:postId/publish", asyncRoute(async (req, res) => {
    const post = store.getPost(String(req.params.postId));
    if (!post) {
      res.status(404).json({ code: "NOT_FOUND", message: "Post not found" });
      return;
    }

    if (!post.schedule) {
      res.status(409).json({ code: "NOT_SCHEDULED", message: "Post schedule is required" });
      return;
    }

    if (post.status === "blocked" || post.status === "removed") {
      res.status(409).json({
        code: "NOT_PUBLISHABLE",
        message: "Post is under takedown control"
      });
      return;
    }

    const scheduledAt = new Date(post.schedule.scheduledAt).getTime();
    if (scheduledAt > Date.now()) {
      res.status(409).json({ code: "NOT_DUE", message: "Post schedule time has not arrived" });
      return;
    }

    const claims = store.listClaimsByPost(post.id);
    const failedClaims = claims
      .map((claim) => evaluateClaimEvidence(store, claim.id))
      .filter((entry) => !entry.passes);

    if (failedClaims.length > 0) {
      res.status(409).json({
        code: "EVIDENCE_FAILED",
        failingClaimIds: failedClaims.map((entry) => entry.claimId)
      });
      return;
    }

    const compliance = runComplianceChecks(store, post.id);
    if (compliance.overall !== "pass") {
      res.status(409).json({ code: "COMPLIANCE_FAILED", compliance });
      return;
    }

    const published = store.updatePost(post.id, { status: "published" });
    await syncBriefingStatusByPostId(post.id, published.status);
    res.json(published);
  }));

  app.post("/api/posts/:postId/takedown", asyncRoute(async (req, res) => {
    const body = parseBody(
      z.object({
        reason: z.string().min(1)
      }),
      req,
      res
    );
    if (!body) {
      return;
    }

    const post = store.getPost(String(req.params.postId));
    if (!post) {
      res.status(404).json({ code: "NOT_FOUND", message: "Post not found" });
      return;
    }

    const takedown = store.saveTakedown(createTakedownCase(post.id, body.reason, post.status));
    store.updatePost(post.id, { status: "blocked" });
    await syncBriefingStatusByPostId(post.id, "blocked");
    res.status(201).json(takedown);
  }));

  app.patch("/api/takedowns/:takedownId/state", asyncRoute(async (req, res) => {
    const body = parseBody(
      z.object({
        state: z.enum(["requested", "in_review", "approved", "rejected", "removed"])
      }),
      req,
      res
    );
    if (!body) {
      return;
    }

    const takedown = store.getTakedown(String(req.params.takedownId));
    if (!takedown) {
      res.status(404).json({ code: "NOT_FOUND", message: "Takedown not found" });
      return;
    }

    try {
      const next = applyTakedownTransition(takedown, body.state);
      store.saveTakedown(next);
      if (next.state === "removed") {
        store.updatePost(next.postId, { status: "removed" });
        await syncBriefingStatusByPostId(next.postId, "removed");
      }
      if (next.state === "rejected") {
        store.updatePost(next.postId, { status: next.previousStatus });
        await syncBriefingStatusByPostId(next.postId, next.previousStatus);
      }
      res.json(next);
    } catch (error) {
      res.status(409).json({ code: "INVALID_TRANSITION", message: (error as Error).message });
    }
  }));

  app.use((error: unknown, req: Request, res: Response, _next: NextFunction) => {
    const message = error instanceof Error ? error.message : "Internal server error";
    process.stderr.write(`[express] ${req.method} ${req.path} - ${message}\n`);

    if (res.headersSent) {
      return;
    }

    if (req.path.startsWith("/api/")) {
      res.status(500).json({ code: "INTERNAL_ERROR", message });
      return;
    }

    res.status(500).type("text").send(message);
  });

  app.get("/api/dashboard/summary", (_req, res) => {
    res.json(buildDashboardSummary(store));
  });

  return { app, store };
};
