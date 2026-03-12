import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

export interface CodexConnection {
  accountLabel: string;
  apiKey?: string;
  model: string;
  connectedAt: string;
  updatedAt: string;
}

export interface GeminiConnection {
  model: string;
  connectedAt: string;
  updatedAt: string;
}

export interface ClaudeConnection {
  model: string;
  connectedAt: string;
  updatedAt: string;
}

export interface BriefingPreferences {
  modelKey?: string;
  sourceLimit: number;
}

export interface UiPreferences {
  themeMode: "light" | "dark";
}

export interface AppSettings {
  codexConnection?: CodexConnection;
  geminiConnection?: GeminiConnection;
  claudeConnection?: ClaudeConnection;
  briefingPreferences?: BriefingPreferences;
  uiPreferences?: UiPreferences;
}

const normalize = (input: unknown): AppSettings => {
  if (!input || typeof input !== "object") {
    return {};
  }

  const maybe = input as {
    codexConnection?: {
      accountLabel?: unknown;
      apiKey?: unknown;
      model?: unknown;
      connectedAt?: unknown;
      updatedAt?: unknown;
    };
    geminiConnection?: {
      model?: unknown;
      connectedAt?: unknown;
      updatedAt?: unknown;
    };
    claudeConnection?: {
      model?: unknown;
      connectedAt?: unknown;
      updatedAt?: unknown;
    };
    briefingPreferences?: {
      modelKey?: unknown;
      sourceLimit?: unknown;
    };
    uiPreferences?: {
      themeMode?: unknown;
    };
  };

  const codex = maybe.codexConnection;
  const normalizedCodex =
    codex &&
    typeof codex.model === "string" &&
    typeof codex.connectedAt === "string" &&
    typeof codex.updatedAt === "string"
      ? {
          accountLabel: typeof codex.accountLabel === "string" ? codex.accountLabel : "codex-main",
          apiKey: typeof codex.apiKey === "string" ? codex.apiKey : undefined,
          model: codex.model,
          connectedAt: codex.connectedAt,
          updatedAt: codex.updatedAt
        }
      : undefined;

  const gemini = maybe.geminiConnection;
  const normalizedGemini =
    gemini &&
    typeof gemini.model === "string" &&
    typeof gemini.connectedAt === "string" &&
    typeof gemini.updatedAt === "string"
      ? {
          model: gemini.model,
          connectedAt: gemini.connectedAt,
          updatedAt: gemini.updatedAt
        }
      : undefined;

  const claude = maybe.claudeConnection;
  const normalizedClaude =
    claude &&
    typeof claude.model === "string" &&
    typeof claude.connectedAt === "string" &&
    typeof claude.updatedAt === "string"
      ? {
          model: claude.model,
          connectedAt: claude.connectedAt,
          updatedAt: claude.updatedAt
        }
      : undefined;

  const preferences = maybe.briefingPreferences;
  const uiPreferences = maybe.uiPreferences;
  const sourceLimit =
    preferences && typeof preferences.sourceLimit === "number" && preferences.sourceLimit >= 1
      ? Math.min(20, Math.max(1, Math.trunc(preferences.sourceLimit)))
      : 6;

  return {
    codexConnection: normalizedCodex,
    geminiConnection: normalizedGemini,
    claudeConnection: normalizedClaude,
    briefingPreferences: {
      modelKey: typeof preferences?.modelKey === "string" ? preferences.modelKey : undefined,
      sourceLimit
    },
    uiPreferences: {
      themeMode: uiPreferences?.themeMode === "dark" ? "dark" : "light"
    }
  };
};

export const createAppSettingsStore = (filePath: string) => {
  const resolvedPath = resolve(filePath);

  const ensureDir = async (): Promise<void> => {
    await mkdir(dirname(resolvedPath), { recursive: true });
  };

  const read = async (): Promise<AppSettings> => {
    await ensureDir();
    try {
      const raw = await readFile(resolvedPath, "utf8");
      return normalize(JSON.parse(raw));
    } catch {
      return {};
    }
  };

  const save = async (settings: AppSettings): Promise<AppSettings> => {
    await ensureDir();
    await writeFile(resolvedPath, JSON.stringify(settings, null, 2), "utf8");
    return settings;
  };

  const connectCodex = async (input: {
    accountLabel: string;
    model: string;
  }): Promise<AppSettings> => {
    const existing = await read();
    const nowIso = new Date().toISOString();

    return save({
      ...existing,
        codexConnection: {
          accountLabel: input.accountLabel,
          model: input.model,
        connectedAt: existing.codexConnection?.connectedAt ?? nowIso,
        updatedAt: nowIso
      }
    });
  };

  const disconnectCodex = async (): Promise<AppSettings> => {
    const existing = await read();
    const next: AppSettings = {
      ...existing
    };
    delete next.codexConnection;
    return save(next);
  };

  const connectGemini = async (input: { model: string }): Promise<AppSettings> => {
    const existing = await read();
    const nowIso = new Date().toISOString();

    return save({
      ...existing,
      geminiConnection: {
        model: input.model,
        connectedAt: existing.geminiConnection?.connectedAt ?? nowIso,
        updatedAt: nowIso
      }
    });
  };

  const disconnectGemini = async (): Promise<AppSettings> => {
    const existing = await read();
    const next: AppSettings = {
      ...existing
    };
    delete next.geminiConnection;
    return save(next);
  };

  const connectClaude = async (input: { model: string }): Promise<AppSettings> => {
    const existing = await read();
    const nowIso = new Date().toISOString();

    return save({
      ...existing,
      claudeConnection: {
        model: input.model,
        connectedAt: existing.claudeConnection?.connectedAt ?? nowIso,
        updatedAt: nowIso
      }
    });
  };

  const disconnectClaude = async (): Promise<AppSettings> => {
    const existing = await read();
    const next: AppSettings = {
      ...existing
    };
    delete next.claudeConnection;
    return save(next);
  };

  const updateBriefingPreferences = async (input: {
    modelKey?: string;
    sourceLimit: number;
  }): Promise<AppSettings> => {
    const existing = await read();
    return save({
      ...existing,
      briefingPreferences: {
        modelKey: input.modelKey,
        sourceLimit: Math.min(20, Math.max(1, Math.trunc(input.sourceLimit)))
      }
    });
  };

  const updateUiPreferences = async (input: UiPreferences): Promise<AppSettings> => {
    const existing = await read();
    return save({
      ...existing,
      uiPreferences: {
        themeMode: input.themeMode === "dark" ? "dark" : "light"
      }
    });
  };

  return {
    filePath: resolvedPath,
    read,
    save,
    connectCodex,
    disconnectCodex,
    connectGemini,
    disconnectGemini,
    connectClaude,
    disconnectClaude,
    updateBriefingPreferences,
    updateUiPreferences
  };
};
