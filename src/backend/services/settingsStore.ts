import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

export interface CodexConnection {
  accountLabel: string;
  apiKey: string;
  model: string;
  connectedAt: string;
  updatedAt: string;
}

export interface AppSettings {
  codexConnection?: CodexConnection;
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
  };

  const codex = maybe.codexConnection;
  if (
    !codex ||
    typeof codex.accountLabel !== "string" ||
    typeof codex.apiKey !== "string" ||
    typeof codex.model !== "string" ||
    typeof codex.connectedAt !== "string" ||
    typeof codex.updatedAt !== "string"
  ) {
    return {};
  }

  return {
    codexConnection: {
      accountLabel: codex.accountLabel,
      apiKey: codex.apiKey,
      model: codex.model,
      connectedAt: codex.connectedAt,
      updatedAt: codex.updatedAt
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

  return {
    filePath: resolvedPath,
    read,
    save,
    connectCodex,
    disconnectCodex
  };
};
