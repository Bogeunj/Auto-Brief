import express, { type Request, type Response } from "express";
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
  type AiGenerationConfig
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

interface BuildAppOptions {
  crawlAndDraftTodayPost?: (
    topic: DraftTopic,
    context?: {
      openAiConfig?: AiGenerationConfig;
      sourceLimit?: number;
    }
  ) => Promise<TodayDraft>;
  archiveDir?: string;
  settingsFilePath?: string;
}

type BriefingProviderKey = "codex" | "gemini";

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
  codexInstalled: boolean;
  codexVersion?: string;
  codexConnected: boolean;
}

interface CodexLoginState {
  mode: "browser" | "device";
  url?: string;
  code?: string;
  message?: string;
  capturedAt: string;
  active?: boolean;
}

interface PendingCodexConfig {
  model: string;
}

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

const parseJsonFence = <T>(raw: string): T | undefined => {
  const cleaned = raw.replace(/^```json\s*/i, "").replace(/```$/i, "").trim();
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    return undefined;
  }
};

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
        sourceLimit: context?.sourceLimit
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
  let toolProbeCache: { value: ToolProbeState; checkedAt: number } | undefined;
  let latestCodexLoginState: CodexLoginState | undefined;
  let activeCodexLoginProcess: ChildProcess | undefined;
  let pendingCodexConfig: PendingCodexConfig | undefined;
  const channelLogs: string[] = [];

  const pushChannelLog = (message: string): void => {
    channelLogs.unshift(`[${new Date().toISOString()}] ${message}`);
    if (channelLogs.length > 80) {
      channelLogs.length = 80;
    }
  };

  const parseCodexLoginState = (output: string, mode: "browser" | "device"): CodexLoginState => {
    const urlMatch = output.match(/https:\/\/[^\s]+/);
    const deviceCodeMatch =
      mode === "device"
        ? output.match(/Enter this one-time code[^\n]*\n\s*([A-Z0-9-]{6,})/i)
        : undefined;

    return {
      mode,
      url: urlMatch?.[0],
      code: deviceCodeMatch?.[1],
      message: output.replace(/\u001b\[[0-9;]*m/g, "").trim(),
      capturedAt: new Date().toISOString()
    };
  };

  const stopActiveCodexLogin = (): void => {
    if (!activeCodexLoginProcess || activeCodexLoginProcess.killed) {
      activeCodexLoginProcess = undefined;
      return;
    }

    try {
      activeCodexLoginProcess.kill("SIGTERM");
    } catch {}
    activeCodexLoginProcess = undefined;
  };

  const startCodexLogin = async (mode: "browser" | "device"): Promise<CodexLoginState> => {
    stopActiveCodexLogin();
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
    activeCodexLoginProcess = child;

    let combinedOutput = "";

    const updateState = (): CodexLoginState => {
      const parsed = parseCodexLoginState(combinedOutput, mode);
      latestCodexLoginState = {
        ...parsed,
        active: child.exitCode === null
      };
      return latestCodexLoginState;
    };

    return await new Promise<CodexLoginState>((resolve) => {
      let settled = false;

      const settle = (state: CodexLoginState): void => {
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
        activeCodexLoginProcess = undefined;
        const refreshedTools = await probeTools(true);
        latestCodexLoginState = {
          ...finalState,
          active: false,
          message: finalState.message || (refreshedTools.codexConnected ? "Successfully logged in" : finalState.message)
        };
        if (refreshedTools.codexConnected) {
          const currentSettings = await settingsStore.read();
          const nextConfig = pendingCodexConfig ?? {
            model: currentSettings.codexConnection?.model ?? CODEX_CANDIDATE_MODELS[0]
          };
          await settingsStore.connectCodex({
            accountLabel: currentSettings.codexConnection?.accountLabel ?? "codex-main",
            model: nextConfig.model
          });
          pushChannelLog("Codex CLI 로그인 완료가 감지되었습니다.");
        }
        pendingCodexConfig = undefined;
        settle(latestCodexLoginState);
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
        codexInstalled: true,
        codexVersion: "codex-cli 0.106.0",
        codexConnected: true
      };
    }

    if (!forceRefresh && toolProbeCache && Date.now() - toolProbeCache.checkedAt < 30000) {
      return toolProbeCache.value;
    }

    const nextState: ToolProbeState = {
      geminiInstalled: false,
      geminiConnected: false,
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
        const { stdout } = await execFileAsync(
          "gemini",
          [
            "-p",
            'Return only JSON: {"ok":true}',
            "--output-format",
            "json",
            "-m",
            process.env.GEMINI_MODEL ?? "gemini-2.5-flash"
          ],
          { timeout: 15000, maxBuffer: 1024 * 1024 }
        );
        const parsed = JSON.parse(stdout) as { response?: string };
        const result = parseJsonFence<{ ok?: boolean }>(parsed.response ?? "");
        nextState.geminiConnected = Boolean(result?.ok);
        nextState.geminiModel = process.env.GEMINI_MODEL ?? "gemini-2.5-flash";
      } catch {
        nextState.geminiConnected = false;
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
        nextState.codexConnected = /logged in/i.test(`${stdout}\n${stderr}`);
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
    const codexConnected = toolState.codexInstalled && toolState.codexConnected;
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
        connected: toolState.geminiInstalled && toolState.geminiConnected,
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
    requestedSourceLimit?: number
  ): Promise<{ draft: TodayDraft; postId: string; briefingId: string }> => {
    const resolvedTopic = resolveTopic(topic);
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

    const crawledDraft = await crawlAndDraft(topic, { openAiConfig, sourceLimit });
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
    codexConnected: boolean,
    codexModel: string | undefined,
    toolState: ToolProbeState
  ): FrontendCliToolStatus[] => [
    {
      name: "Claude Code",
      provider: "claude",
      version: "미설치",
      installStatus: "미설치",
      authStatus: "미설치",
      modelStatus: "모델 목록 없음"
    },
    {
      name: "Codex CLI",
      provider: "codex",
      version: toolState.codexVersion ?? "미설치",
      installStatus: toolState.codexInstalled ? "설치됨" : "미설치",
      authStatus: codexConnected ? "연결됨" : "미연결",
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

  const buildFrontendState = async (): Promise<FrontendState> => {
    const archivedBriefings = await archive.list();
    const appSettings = await settingsStore.read();
    const codexConnection = appSettings.codexConnection;
    const shouldForceProbe = Boolean(latestCodexLoginState?.active) || /Successfully logged in/i.test(latestCodexLoginState?.message ?? "");
    const toolState = await probeTools(shouldForceProbe);
    const codexConnected = toolState.codexInstalled && toolState.codexConnected;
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
        codexLoginUrl: latestCodexLoginState?.url,
        codexDeviceCode: latestCodexLoginState?.code,
        codexLoginMode: latestCodexLoginState?.mode,
        codexLoginMessage: latestCodexLoginState?.message,
        codexLoginActive: latestCodexLoginState?.active,
        geminiConnected: toolState.geminiInstalled && toolState.geminiConnected,
        geminiModel: appSettings.geminiConnection?.model ?? toolState.geminiModel ?? GEMINI_CANDIDATE_MODELS[0],
        themeMode: appSettings.uiPreferences?.themeMode ?? "light",
        activeBriefingModelKey: activeModel?.key,
        activeBriefingModelLabel: activeModel?.label,
        briefingModelOptions: modelOptions,
        sourceLimit: appSettings.briefingPreferences?.sourceLimit ?? 6,
        cliTools: buildCliTools(codexConnected, codexConnection?.model, toolState)
      }
    };
  };

  app.get("/", async (_req, res) => {
    const html = renderDashboard(await buildFrontendState());
    res
      .type("html")
      .send(`<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head><body>${html}</body></html>`);
  });

  app.post("/today-draft", async (req, res) => {
    const body = parseBody(
      z.object({
        topic: z.string().min(1),
        customTopic: z.string().optional(),
        modelKey: z.string().optional(),
        sourceLimit: z.coerce.number().int().min(1).max(20).optional()
      }),
      req,
      res
    );
    if (!body) {
      return;
    }

    const resolvedTopicInput = body.customTopic?.trim()
      ? encodeCustomTopic(body.customTopic)
      : body.topic;
    const parsed = topicSchema.safeParse(resolvedTopicInput);
    const customTopic = body.customTopic?.trim();
    if (!parsed.success && !customTopic) {
      res.status(400).send("invalid topic");
      return;
    }

    const topicForDraft = customTopic
      ? encodeCustomTopic(customTopic)
      : parsed.success
        ? parsed.data
        : DEFAULT_TOPIC;

    try {
      await generateTodayDraft(topicForDraft, body.modelKey, body.sourceLimit);
      res.redirect(303, "/#today-draft-generator");
    } catch (error) {
      res.status(502).send((error as Error).message);
    }
  });

  app.post("/compliance/run-latest", async (_req, res) => {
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
  });

  app.post("/settings/codex/connect", async (req, res) => {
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
  });

  app.post("/settings/codex/login/start", async (req, res) => {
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

    pendingCodexConfig = {
      model: body.model?.trim() || (await settingsStore.read()).codexConnection?.model || CODEX_CANDIDATE_MODELS[0]
    };
    const selectedCodexModel = pendingCodexConfig.model;

    const currentToolState = await probeTools(true);
    if (currentToolState.codexInstalled && currentToolState.codexConnected) {
      await settingsStore.connectCodex({
        accountLabel: "codex-main",
        model: selectedCodexModel
      });
      pendingCodexConfig = undefined;
      pushChannelLog(`Codex CLI가 이미 로그인되어 있어 바로 연결했습니다. 모델: ${selectedCodexModel}`);
      res.redirect(303, "/#settings-panel");
      return;
    }

    latestCodexLoginState = await startCodexLogin(body.mode);
    pushChannelLog(
      body.mode === "device"
        ? "Codex CLI 디바이스 코드 로그인을 시작했습니다. 설정 패널의 코드와 링크를 확인하세요."
        : "Codex CLI 브라우저 로그인을 시작했습니다. 설정 패널의 로그인 링크를 확인하세요."
    );
    await probeTools(true);
    res.redirect(303, "/#settings-panel");
  });

  app.post("/settings/codex/login/cancel", async (_req, res) => {
    stopActiveCodexLogin();
    pendingCodexConfig = undefined;
    if (latestCodexLoginState) {
      latestCodexLoginState = {
        ...latestCodexLoginState,
        active: false,
        message: "Codex 로그인 대기를 취소했습니다."
      };
    }
    pushChannelLog("Codex CLI 로그인 대기를 취소했습니다.");
    res.redirect(303, "/#settings-panel");
  });

  app.post("/settings/codex/disconnect", async (_req, res) => {
    stopActiveCodexLogin();
    pendingCodexConfig = undefined;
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
  });

  app.post("/settings/gemini/connect", async (req, res) => {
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

    const toolState = await probeTools(true);
    if (!(toolState.geminiInstalled && toolState.geminiConnected)) {
      pushChannelLog("Gemini CLI 연결 실패 - Gemini OAuth 세션이 확인되지 않았습니다.");
      res.redirect(303, "/#settings-panel");
      return;
    }

    await settingsStore.connectGemini({ model: body.model });
    pushChannelLog(`Gemini CLI 연결 저장 - 모델: ${body.model}`);
    res.redirect(303, "/#settings-panel");
  });

  app.post("/settings/gemini/disconnect", async (_req, res) => {
    await settingsStore.disconnectGemini();
    pushChannelLog("Gemini CLI 연결 해제 - 앱에서 Gemini 선택을 제거했습니다.");
    res.redirect(303, "/#settings-panel");
  });

  app.post("/settings/tools/refresh", async (_req, res) => {
    await probeTools(true);
    res.redirect(303, "/#settings-panel");
  });

  app.post("/settings/briefing-preferences", async (req, res) => {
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
  });

  app.post("/settings/ui", async (req, res) => {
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
  });

  app.post("/api/drafts/today", async (req, res) => {
    const body = parseBody(
      z.object({
        topic: z.string().min(1),
        customTopic: z.string().optional(),
        modelKey: z.string().optional(),
        sourceLimit: z.coerce.number().int().min(1).max(20).optional()
      }),
      req,
      res
    );
    if (!body) {
      return;
    }

    const customTopic = body.customTopic?.trim();
    const resolvedTopicInput = customTopic ? encodeCustomTopic(customTopic) : body.topic;
    if (!isValidTopic(resolvedTopicInput) && !customTopic) {
      res.status(400).json({ code: "INVALID_TOPIC", message: "invalid topic" });
      return;
    }

    try {
      const generated = await generateTodayDraft(resolvedTopicInput, body.modelKey, body.sourceLimit);
      res.json({ ...generated.draft, postId: generated.postId, briefingId: generated.briefingId });
    } catch (error) {
      res.status(502).json({ code: "CRAWL_FAILED", message: (error as Error).message });
    }
  });

  app.get("/api/briefings", async (_req, res) => {
    const listed = await archive.list();
    res.json(listed);
  });

  app.post("/briefings/:briefingId/delete", async (req, res) => {
    const briefingId = req.params.briefingId;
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
  });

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

  app.post("/api/posts/:postId/schedule", async (req, res) => {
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
      const post = store.setPostSchedule(req.params.postId, body);
      await syncBriefingStatusByPostId(post.id, post.status);
      res.json(post);
    } catch (error) {
      res.status(404).json({ code: "NOT_FOUND", message: (error as Error).message });
    }
  });

  app.post("/api/posts/:postId/publish", async (req, res) => {
    const post = store.getPost(req.params.postId);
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
  });

  app.post("/api/posts/:postId/takedown", async (req, res) => {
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

    const post = store.getPost(req.params.postId);
    if (!post) {
      res.status(404).json({ code: "NOT_FOUND", message: "Post not found" });
      return;
    }

    const takedown = store.saveTakedown(createTakedownCase(post.id, body.reason, post.status));
    store.updatePost(post.id, { status: "blocked" });
    await syncBriefingStatusByPostId(post.id, "blocked");
    res.status(201).json(takedown);
  });

  app.patch("/api/takedowns/:takedownId/state", async (req, res) => {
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

    const takedown = store.getTakedown(req.params.takedownId);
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
  });

  app.get("/api/dashboard/summary", (_req, res) => {
    res.json(buildDashboardSummary(store));
  });

  return { app, store };
};
