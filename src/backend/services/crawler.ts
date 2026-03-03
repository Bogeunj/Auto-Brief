import type { CrawledNewsItem, DraftTopic, TodayDraft } from "../../shared/types.js";
import { resolveTopic } from "./topicCatalog.js";

type DraftEntry = TodayDraft["entries"][number];
type EnrichedNewsItem = CrawledNewsItem & { articleText?: string };

export interface SummarizerInput {
  topic: DraftTopic;
  item: EnrichedNewsItem;
}

export interface SummarizerOutput {
  sourceTitle: string;
  bullets: [string, string, string];
  conclusion: string;
}

export interface DraftTitleInput {
  topic: DraftTopic;
  date: string;
  items: {
    title: string;
    snippet?: string;
    articleText?: string;
  }[];
}

export interface CrawlDraftOptions {
  articleFetcher?: (url: string) => Promise<string | undefined>;
  summarizer?: (input: SummarizerInput) => Promise<SummarizerOutput>;
  draftTitleGenerator?: (input: DraftTitleInput) => Promise<string | undefined>;
  openAiConfig?: {
    apiKey: string;
    model: string;
  };
}

interface OpenAiResponse {
  choices?: {
    message?: {
      content?: string | null;
    };
  }[];
}

const decodeXml = (value: string): string =>
  value
    .replaceAll("&amp;", "&")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'");

const stripHtml = (value: string): string => value.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

const stripCdata = (value: string): string => {
  const trimmed = value.trim();
  if (trimmed.startsWith("<![CDATA[") && trimmed.endsWith("]]>") && trimmed.length > 12) {
    return trimmed.slice(9, -3).trim();
  }

  return trimmed;
};

const extractTag = (block: string, tag: string): string => {
  const match = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\/${tag}>`, "i").exec(block);
  if (!match) {
    return "";
  }

  return decodeXml(stripCdata(match[1]));
};

const toIsoDate = (value: string): string => {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return "";
  }

  return parsed.toISOString();
};

const normalizeHeadline = (title: string): string =>
  title
    .replace(/\s+-\s+[^-]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();

const toSentences = (value: string): string[] =>
  value
    .split(/(?<=[.!?])\s+|(?<=다\.)\s+/)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence.length > 14);

const sanitizePrefix = (value: string): string =>
  value
    .replace(/^\s*(핵심\s*이슈|확인된\s*내용|체크\s*포인트)\s*:\s*/i, "")
    .replace(/^\s*[-*]\s*/, "")
    .replace(/^\s*\d+\.\s*/, "")
    .replace(/\s+/g, " ")
    .trim();

const fallbackBody = (): string =>
  [
    "## [제목] 요약 가능한 기사 없음",
    "- 오늘 수집된 기사가 충분하지 않아 자동 요약 항목이 제한됩니다.",
    "- 주요 매체 업데이트를 재확인한 뒤 다시 생성하세요.",
    "- 필요 시 주제를 변경해 추가 생성할 수 있습니다.",
    "결론: 후속 기사와 공식 발표가 확보되면 더 정확한 브리핑이 가능합니다."
  ].join("\n");

const asBulletTuple = (
  bullets: string[] | [string, string, string],
  fallback: [string, string, string]
): [string, string, string] => {
  const normalized = [0, 1, 2].map((index) => {
    const source = bullets[index] ?? fallback[index];
    const cleaned = sanitizePrefix(source);
    return cleaned.length > 0 ? cleaned : fallback[index];
  });

  return [normalized[0], normalized[1], normalized[2]];
};

const buildDefaultBullets = (item: EnrichedNewsItem): [string, string, string] => {
  const sentencePool = [
    ...toSentences(item.articleText ?? ""),
    ...toSentences(item.snippet ?? "")
  ];
  const title = normalizeHeadline(item.title);

  const bulletOne = sanitizePrefix(sentencePool[0] ?? title);
  const bulletTwo = sanitizePrefix(
    sentencePool[1] ?? `${title}와 연결된 핵심 수치와 공식 발언을 함께 확인합니다.`
  );
  const bulletThree = sanitizePrefix(
    sentencePool[2] ?? "후속 발표 일정과 시장 반응 변화를 이어서 점검합니다."
  );

  return [bulletOne, bulletTwo, bulletThree];
};

const buildDefaultConclusion = (item: EnrichedNewsItem, bullets: [string, string, string]): string => {
  const title = normalizeHeadline(item.title);
  const basis = bullets[1] || bullets[0] || title;
  return `${basis} 흐름이 이어지는지 ${item.source} 후속 보도를 추가 확인할 필요가 있습니다.`;
};

const toSummaryEntry = (item: EnrichedNewsItem): DraftEntry => {
  const sourceTitle = normalizeHeadline(item.title);
  const bullets = buildDefaultBullets(item);

  return {
    sourceTitle,
    sourceUrl: item.url,
    sourceName: item.source,
    publishedAt: item.publishedAt,
    bullets,
    conclusion: buildDefaultConclusion(item, bullets)
  };
};

const renderBody = (entries: DraftEntry[]): string =>
  entries
    .map(
      (entry, index) =>
        [
          `## ${index + 1}. [제목] ${entry.sourceTitle}`,
          `- ${entry.bullets[0]}`,
          `- ${entry.bullets[1]}`,
          `- ${entry.bullets[2]}`,
          `결론: ${entry.conclusion}`,
          `출처: ${entry.sourceUrl}`
        ].join("\n")
    )
    .join("\n\n");

const defaultDraftTitle = (topic: DraftTopic, nowIso: string): string => {
  const resolved = resolveTopic(topic);
  const date = nowIso.slice(0, 10);
  return `[${date}] ${resolved.topic.label} 데일리 브리핑`;
};

const composeTodayDraft = (
  topic: DraftTopic,
  items: CrawledNewsItem[],
  entries: DraftEntry[],
  nowIso: string,
  title: string
): TodayDraft => {
  const resolved = resolveTopic(topic);
  if (entries.length === 0) {
    return {
      topic,
      categoryKey: resolved.category.key,
      categoryLabel: resolved.category.label,
      topicLabel: resolved.topic.label,
      title,
      body: fallbackBody(),
      sources: [],
      entries: [],
      createdAt: nowIso
    };
  }

  return {
    topic,
    categoryKey: resolved.category.key,
    categoryLabel: resolved.category.label,
    topicLabel: resolved.topic.label,
    title,
    body: renderBody(entries),
    sources: items,
    entries,
    createdAt: nowIso
  };
};

const isSkippableArticleHost = (url: string): boolean => {
  try {
    const hostname = new URL(url).hostname.toLowerCase();
    return (
      hostname === "localhost" ||
      hostname === "127.0.0.1" ||
      hostname === "example.com" ||
      hostname.endsWith(".example")
    );
  } catch {
    return true;
  }
};

const extractArticleText = (html: string): string =>
  html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const defaultArticleFetcher = async (url: string): Promise<string | undefined> => {
  if (isSkippableArticleHost(url)) {
    return undefined;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);

  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; BriefingBot/1.0; +https://local.dev)"
      }
    });

    if (!response.ok) {
      return undefined;
    }

    const html = await response.text();
    const text = extractArticleText(html).slice(0, 7000);
    if (text.length < 120) {
      return undefined;
    }

    return text;
  } catch {
    return undefined;
  } finally {
    clearTimeout(timeout);
  }
};

const requestOpenAiJson = async <T>(
  systemPrompt: string,
  userPayload: unknown,
  openAiConfig?: {
    apiKey: string;
    model: string;
  }
): Promise<T | undefined> => {
  const apiKey = openAiConfig?.apiKey ?? process.env.OPENAI_API_KEY;
  if (!apiKey) {
    return undefined;
  }

  const model = openAiConfig?.model ?? process.env.OPENAI_MODEL ?? "gpt-4o-mini";
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 7000);

  try {
    const response = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content: systemPrompt
          },
          {
            role: "user",
            content: JSON.stringify(userPayload)
          }
        ]
      })
    });

    if (!response.ok) {
      return undefined;
    }

    const payload = (await response.json()) as OpenAiResponse;
    const content = payload.choices?.[0]?.message?.content;
    if (!content) {
      return undefined;
    }

    return JSON.parse(content) as T;
  } catch {
    return undefined;
  } finally {
    clearTimeout(timeout);
  }
};

const summarizeWithAi = async (
  input: SummarizerInput,
  openAiConfig?: {
    apiKey: string;
    model: string;
  }
): Promise<SummarizerOutput | undefined> => {
  const material = input.item.articleText ?? input.item.snippet ?? input.item.title;
  if (material.trim().length === 0) {
    return undefined;
  }

  const result = await requestOpenAiJson<{
    sourceTitle?: string;
    bullets?: string[];
    conclusion?: string;
  }>(
    "너는 한국어 뉴스 브리핑 편집자다. 입력된 원문을 바탕으로 JSON만 반환한다. schema: {sourceTitle:string, bullets:string[3], conclusion:string}",
    {
      topic: input.topic,
      sourceName: input.item.source,
      sourceUrl: input.item.url,
      publishedAt: input.item.publishedAt,
      articleText: material
    },
    openAiConfig
  );

  if (!result?.sourceTitle || !Array.isArray(result.bullets) || !result.conclusion) {
    return undefined;
  }

  const bulletCandidate = result.bullets.slice(0, 3).map((entry) => String(entry));
  if (bulletCandidate.length < 3) {
    return undefined;
  }

  return {
    sourceTitle: sanitizePrefix(result.sourceTitle),
    bullets: [bulletCandidate[0], bulletCandidate[1], bulletCandidate[2]],
    conclusion: sanitizePrefix(result.conclusion)
  };
};

const defaultSummarizer = async (
  input: SummarizerInput,
  openAiConfig?: {
    apiKey: string;
    model: string;
  }
): Promise<SummarizerOutput> => {
  const ai = await summarizeWithAi(input, openAiConfig);
  if (ai) {
    return ai;
  }

  const fallback = toSummaryEntry(input.item);
  return {
    sourceTitle: fallback.sourceTitle,
    bullets: fallback.bullets,
    conclusion: fallback.conclusion
  };
};

const generateAiDraftTitle = async (
  input: DraftTitleInput,
  openAiConfig?: {
    apiKey: string;
    model: string;
  }
): Promise<string | undefined> => {
  const compactItems = input.items
    .slice(0, 6)
    .map((item) => (item.articleText ?? item.snippet ?? item.title).slice(0, 600))
    .filter((entry) => entry.length > 0);

  if (compactItems.length === 0) {
    return undefined;
  }

  const result = await requestOpenAiJson<{ title?: string }>(
    "너는 데일리 뉴스 브리핑 제목을 만드는 편집자다. 입력 원문을 읽고 중복 표현 없이 28자 내외의 한국어 제목을 JSON으로 반환한다. schema: {title:string}",
    {
      topic: input.topic,
      date: input.date,
      sourceTexts: compactItems
    },
    openAiConfig
  );

  const title = result?.title?.trim();
  if (!title) {
    return undefined;
  }

  return title.replace(/^\[\d{4}-\d{2}-\d{2}\]\s*/, "").trim();
};

const resolveEntry = async (
  topic: DraftTopic,
  item: EnrichedNewsItem,
  summarizer: (input: SummarizerInput) => Promise<SummarizerOutput>
): Promise<DraftEntry> => {
  const fallback = toSummaryEntry(item);

  try {
    const generated = await summarizer({ topic, item });
    return {
      sourceTitle: sanitizePrefix(generated.sourceTitle) || fallback.sourceTitle,
      sourceUrl: item.url,
      sourceName: item.source,
      publishedAt: item.publishedAt,
      bullets: asBulletTuple(generated.bullets, fallback.bullets),
      conclusion: sanitizePrefix(generated.conclusion) || fallback.conclusion
    };
  } catch {
    return fallback;
  }
};

const resolveDraftTitle = async (
  topic: DraftTopic,
  nowIso: string,
  items: EnrichedNewsItem[],
  draftTitleGenerator: (input: DraftTitleInput) => Promise<string | undefined>
): Promise<string> => {
  const date = nowIso.slice(0, 10);
  const baseTitle = defaultDraftTitle(topic, nowIso);

  try {
    const generatedRaw = await draftTitleGenerator({
      topic,
      date,
      items: items.map((item) => ({
        title: item.title,
        snippet: item.snippet,
        articleText: item.articleText
      }))
    });
    const generated = sanitizePrefix(generatedRaw ?? "");

    if (generated.length === 0) {
      return baseTitle;
    }

    return `[${date}] ${generated}`;
  } catch {
    return baseTitle;
  }
};

export const topicToRssUrl = (topic: DraftTopic): string => {
  const resolved = resolveTopic(topic);
  const encoded = encodeURIComponent(`${resolved.topic.query} when:1d`);
  return `https://news.google.com/rss/search?q=${encoded}&hl=ko&gl=KR&ceid=KR:ko`;
};

export const parseRssItems = (rssXml: string): CrawledNewsItem[] => {
  const itemBlocks = rssXml.match(/<item>[\s\S]*?<\/item>/gi) ?? [];

  const parsedItems = itemBlocks.map((block): CrawledNewsItem | undefined => {
    const title = normalizeHeadline(extractTag(block, "title"));
    const url = extractTag(block, "link");
    const publishedAt = toIsoDate(extractTag(block, "pubDate"));
    const snippet = stripHtml(extractTag(block, "description"));
    let source = extractTag(block, "source");

    if (!source && url) {
      try {
        source = new URL(url).hostname;
      } catch {
        source = "";
      }
    }

    if (!title || !url || !publishedAt || !source) {
      return undefined;
    }

    const baseItem: CrawledNewsItem = {
      title,
      url,
      publishedAt,
      source
    };

    if (snippet) {
      return {
        ...baseItem,
        snippet
      };
    }

    return baseItem;
  });

  return parsedItems.filter((item): item is CrawledNewsItem => item !== undefined).slice(0, 10);
};

export const buildTodayDraft = (
  topic: DraftTopic,
  items: CrawledNewsItem[],
  nowIso: string = new Date().toISOString()
): TodayDraft => {
  if (items.length === 0) {
    return composeTodayDraft(topic, [], [], nowIso, defaultDraftTitle(topic, nowIso));
  }

  const entries = items.slice(0, 8).map((item) => toSummaryEntry(item));
  return composeTodayDraft(topic, items, entries, nowIso, defaultDraftTitle(topic, nowIso));
};

const defaultFetcher = async (url: string): Promise<string> => {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`RSS request failed: ${response.status}`);
  }

  return response.text();
};

export const crawlAndDraftTodayPost = async (
  topic: DraftTopic,
  fetcher: (url: string) => Promise<string> = defaultFetcher,
  nowIso: string = new Date().toISOString(),
  options: CrawlDraftOptions = {}
): Promise<TodayDraft> => {
  const rssUrl = topicToRssUrl(topic);
  const rssXml = await fetcher(rssUrl);
  const items = parseRssItems(rssXml);

  if (items.length === 0) {
    return buildTodayDraft(topic, [], nowIso);
  }

  const limitedItems = items.slice(0, 8);
  const articleFetcher = options.articleFetcher ?? defaultArticleFetcher;
  const summarizer =
    options.summarizer ?? ((input: SummarizerInput) => defaultSummarizer(input, options.openAiConfig));
  const draftTitleGenerator =
    options.draftTitleGenerator ??
    ((input: DraftTitleInput) => generateAiDraftTitle(input, options.openAiConfig));

  const enrichedItems = await Promise.all(
    limitedItems.map(async (item): Promise<EnrichedNewsItem> => {
      try {
        const articleText = await articleFetcher(item.url);
        if (articleText && articleText.trim().length > 0) {
          return {
            ...item,
            articleText
          };
        }
      } catch {
        return item;
      }

      return item;
    })
  );

  const entries = await Promise.all(enrichedItems.map((item) => resolveEntry(topic, item, summarizer)));
  const title = await resolveDraftTitle(topic, nowIso, enrichedItems, draftTitleGenerator);

  return composeTodayDraft(topic, enrichedItems, entries, nowIso, title);
};
