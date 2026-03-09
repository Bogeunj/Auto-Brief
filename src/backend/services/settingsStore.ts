import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

export interface CodexConnection {
  accountLabel: string;
  apiKey: string;
  model: string;
  connectedAt: string;
  updatedAt: string;
}

export interface BriefingPreferences {
  modelKey?: string;
  sourceLimit: number;
}

export interface AppSettings {
  codexConnection?: CodexConnection;
  briefingPreferences?: BriefingPreferences;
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
    briefingPreferences?: {
      modelKey?: unknown;
      sourceLimit?: unknown;
    };
  };

  const codex = maybe.codexConnection;
  const normalizedCodex =
    codex &&
    typeof codex.accountLabel === "string" &&
    typeof codex.apiKey === "string" &&
    typeof codex.model === "string" &&
    typeof codex.connectedAt === "string" &&
    typeof codex.updatedAt === "string"
      ? {
          accountLabel: codex.accountLabel,
          apiKey: codex.apiKey,
          model: codex.model,
          connectedAt: codex.connectedAt,
          updatedAt: codex.updatedAt
        }
      : undefined;

  const preferences = maybe.briefingPreferences;
  const sourceLimit =
    preferences && typeof preferences.sourceLimit === "number" && preferences.sourceLimit >= 1
      ? Math.min(20, Math.max(1, Math.trunc(preferences.sourceLimit)))
      : 6;

  return {
    codexConnection: normalizedCodex,
    briefingPreferences: {
      modelKey: typeof preferences?.modelKey === "string" ? preferences.modelKey : undefined,
      sourceLimit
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
    apiKey: string;
    model: string;
  }): Promise<AppSettings> => {
    const existing = await read();
    const nowIso = new Date().toISOString();

    return save({
      ...existing,
      codexConnection: {
        accountLabel: input.accountLabel,
        apiKey: input.apiKey,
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

  return {
    filePath: resolvedPath,
    read,
    save,
    connectCodex,
    disconnectCodex,
    updateBriefingPreferences
  };
};
