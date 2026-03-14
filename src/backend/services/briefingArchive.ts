import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

import type { PostStatus, TodayDraft } from "../../shared/types.js";

export interface PersistedBriefing {
  id: string;
  title: string;
  categoryKey: string;
  categoryLabel: string;
  topic: string;
  topicLabel: string;
  createdAt: string;
  updatedAt: string;
  status: PostStatus;
  postId?: string;
  draft: TodayDraft;
}

const parseBriefingFile = (raw: string, fileName: string): PersistedBriefing | undefined => {
  try {
    return JSON.parse(raw) as PersistedBriefing;
  } catch {
    return undefined;
  }
};

const ensureSafeId = (id: string): string => {
  if (!/^[a-zA-Z0-9_-]+$/.test(id)) {
    throw new Error("Invalid briefing id");
  }
  return id;
};

export const createBriefingArchive = (directoryPath: string) => {
  const baseDir = resolve(directoryPath);

  const ensureDir = async (): Promise<void> => {
    await mkdir(baseDir, { recursive: true });
  };

  const toFilePath = (id: string): string => `${baseDir}/${ensureSafeId(id)}.json`;

  const save = async (briefing: PersistedBriefing): Promise<PersistedBriefing> => {
    await ensureDir();
    await writeFile(toFilePath(briefing.id), JSON.stringify(briefing, null, 2), "utf8");
    return briefing;
  };

  const read = async (id: string): Promise<PersistedBriefing | undefined> => {
    await ensureDir();
    try {
      const raw = await readFile(toFilePath(id), "utf8");
      return parseBriefingFile(raw, `${ensureSafeId(id)}.json`);
    } catch {
      return undefined;
    }
  };

  const list = async (): Promise<PersistedBriefing[]> => {
    await ensureDir();
    const entries = await readdir(baseDir, { withFileTypes: true });
    const jsonNames = entries
      .filter((entry) => entry.isFile() && entry.name.endsWith(".json"))
      .map((entry) => entry.name);

    const items = await Promise.all(
      jsonNames.map(async (name) => {
        const raw = await readFile(`${baseDir}/${name}`, "utf8");
        return parseBriefingFile(raw, name);
      })
    );

    return items
      .filter((item): item is PersistedBriefing => Boolean(item))
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
  };

  const remove = async (id: string): Promise<void> => {
    await ensureDir();
    await rm(toFilePath(id), { force: true });
  };

  return {
    baseDir,
    save,
    read,
    list,
    remove
  };
};
