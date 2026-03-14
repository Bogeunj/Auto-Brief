import type { CrawledNewsItem, DraftTopic, TodayDraft } from "../../shared/types.js";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { resolveTopic } from "./topicCatalog.js";

type DraftEntry = TodayDraft["entries"][number];
type EnrichedNewsItem = CrawledNewsItem & { articleText?: string };
const execFileAsync = promisify(execFile);
const getCodexEnv = (): NodeJS.ProcessEnv =>
  process.env.CODEX_HOME ? { ...process.env, CODEX_HOME: process.env.CODEX_HOME } : process.env;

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
  openAiConfig?: AiGenerationConfig;
  sourceLimit?: number;
  onProgress?: (update: CrawlProgressUpdate) => void;
}

export interface AiGenerationConfig {
  provider?: "codex" | "gemini";
  apiKey?: string;
  model: string;
}

export interface CrawlProgressUpdate {
  phase:
    | "fetching_rss"
    | "parsing_rss"
    | "fetching_articles"
    | "summarizing"
    | "selecting_entries"
    | "generating_title";
  percent: number;
  message: string;
  completed?: number;
  total?: number;
  succeeded?: number;
}

interface OpenAiResponse {
  choices?: {
    message?: {
      content?: string | null;
    };
  }[];
}

interface GeminiCliResponse {
  response?: string;
}

const parseJsonFence = <T>(raw: string): T | undefined => {
  const cleaned = raw.replace(/^```json\s*/i, "").replace(/```$/i, "").trim();
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    return undefined;
  }
};

const uniqueStrings = (values: string[]): string[] => {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values) {
    const normalized = value.replace(/\s+/g, " ").trim();
    if (!normalized) {
      continue;
    }
    const key = normalized.toLowerCase();
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    result.push(normalized);
  }
  return result;
};

const createAsyncLimiter = (maxConcurrent: number) => {
  let activeCount = 0;
  const queue: Array<() => void> = [];

  const next = () => {
    activeCount -= 1;
    const run = queue.shift();
    if (run) {
      run();
    }
  };

  return async <T>(task: () => Promise<T>): Promise<T> => {
    if (activeCount >= maxConcurrent) {
      await new Promise<void>((resolve) => queue.push(resolve));
    }
    activeCount += 1;
    try {
      return await task();
    } finally {
      next();
    }
  };
};

const limitArticleFetch = createAsyncLimiter(10);
const limitAiSummary = createAsyncLimiter(4);

const decodeXml = (value: string): string =>
  value
    .replaceAll("&amp;", "&")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&nbsp;", " ")
    .replaceAll("&bull;", " ")
    .replaceAll("&middot;", " ")
    .replaceAll("&lsquo;", "'")
    .replaceAll("&rsquo;", "'")
    .replaceAll("&ldquo;", '"')
    .replaceAll("&rdquo;", '"')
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

const normalizeForSimilarity = (value: string): string =>
  value
    .toLowerCase()
    .replace(/\[[^\]]+\]/g, " ")
    .replace(/[^0-9a-zA-Z\u3131-\u318E\uAC00-\uD7A3]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const tokenizeKoreanText = (value: string): string[] =>
  normalizeForSimilarity(value)
    .split(" ")
    .map((token) => token.trim())
    .filter((token) => token.length >= 2);

const titleLooksCopied = (candidate: string, original: string): boolean => {
  const normalizedCandidate = normalizeForSimilarity(candidate);
  const normalizedOriginal = normalizeForSimilarity(original);

  if (!normalizedCandidate || !normalizedOriginal) {
    return false;
  }

  if (normalizedCandidate === normalizedOriginal) {
    return true;
  }

  if (
    normalizedCandidate.includes(normalizedOriginal) ||
    normalizedOriginal.includes(normalizedCandidate)
  ) {
    return true;
  }

  const originalTokens = new Set(tokenizeKoreanText(original));
  const candidateTokens = tokenizeKoreanText(candidate);
  if (candidateTokens.length === 0 || originalTokens.size === 0) {
    return false;
  }

  const overlapCount = candidateTokens.filter((token) => originalTokens.has(token)).length;
  return overlapCount / candidateTokens.length >= 0.8;
};

const sharesLeadingTitleSpan = (candidate: string, original: string): boolean => {
  const candidateTokens = tokenizeKoreanText(candidate);
  const originalTokens = tokenizeKoreanText(original);
  if (candidateTokens.length < 3 || originalTokens.length < 3) {
    return false;
  }

  return candidateTokens.slice(0, 3).join(" ") === originalTokens.slice(0, 3).join(" ");
};

const titleFeelsTooCloseToOriginal = (candidate: string, original: string): boolean =>
  titleLooksCopied(candidate, original) || sharesLeadingTitleSpan(candidate, original);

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

const sanitizeSentence = (value: string): string =>
  sanitizePrefix(value)
    .replace(/^['"“”‘’]+|['"“”‘’]+$/g, "")
    .replace(/\s*원문 보기\s*/gi, " ")
    .replace(/\s+/g, " ")
    .trim();

const ensureSentenceEnding = (value: string): string => {
  const trimmed = sanitizeSentence(value);
  if (!trimmed) {
    return "";
  }

  return /[.!?。]$|다\.$/.test(trimmed) ? trimmed : `${trimmed}.`;
};

const hasHonorificEnding = (value: string): boolean =>
  /(습니다|입니다|해요|인가요|일까요|군요|죠|랍니다|세요)([.!?])?$/.test(sanitizeSentence(value));

const textHash = (value: string): number =>
  Array.from(value).reduce((acc, char) => (acc * 31 + char.charCodeAt(0)) >>> 0, 7);

const rewriteCommaDrivenSentence = (value: string, mode: "title" | "conclusion"): string => {
  const cleaned = sanitizeSentence(value);
  if (!cleaned.includes(",")) {
    return cleaned;
  }

  if (mode === "title") {
    if ((cleaned.match(/,/g) ?? []).length <= 1) {
      return cleaned.trim();
    }
    return cleaned.replace(/\s*,\s*/g, " ").replace(/\s+/g, " ").trim();
  }

  const connectors = [" 그리고 ", " 그러니 ", " 여기서 ", " 결국은 ", " 다만 "];
  let offset = 0;
  const seed = textHash(cleaned);
  return cleaned
    .replace(/\s*,\s*/g, () => connectors[(seed + offset++) % connectors.length])
    .replace(/\s+/g, " ")
    .trim();
};

const normalizeTitleTone = (value: string): string =>
  rewriteCommaDrivenSentence(toPlainSpeech(sanitizePrefix(value)), "title")
    .replace(/[!?]{3,}/g, (match) => match.slice(0, 2))
    .replace(/\s+([!?])$/g, "$1")
    .trim();

const conclusionSoundsFormulaic = (value: string): boolean =>
  /(관전 포인트다|핵심 포인트다|중요한 포인트다|핵심으로 보인다|관건으로 보인다|지켜봐야 한다|지켜볼 필요가 있다)\.$/.test(
    sanitizeSentence(value)
  );

const toPlainSpeech = (value: string): string =>
  sanitizeSentence(value)
    .replace(/입니다([.!?])$/g, "다$1")
    .replace(/합니다([.!?])$/g, "한다$1")
    .replace(/됩니다([.!?])$/g, "된다$1")
    .replace(/해요([.!?])$/g, "한다$1")
    .replace(/인가요\?$/g, "일까?")
    .replace(/일까요\?$/g, "일까?")
    .replace(/군요([.!?])$/g, "다$1")
    .replace(/죠([.!?])$/g, "다$1")
    .replace(/랍니다([.!?])$/g, "다$1")
    .replace(/보입니다([.!?])$/g, "보인다$1")
    .replace(/느껴집니다([.!?])$/g, "느껴진다$1")
    .replace(/필요합니다([.!?])$/g, "필요하다$1")
    .replace(/중요합니다([.!?])$/g, "중요하다$1")
    .replace(/가능합니다([.!?])$/g, "가능하다$1")
    .replace(/이어집니다([.!?])$/g, "이어진다$1")
    .replace(/남습니다([.!?])$/g, "남는다$1")
    .replace(/보겠습니다([.!?])$/g, "보겠다$1")
    .replace(/같습니다([.!?])$/g, "같다$1");

const softenConclusionTone = (value: string): string =>
  toPlainSpeech(rewriteCommaDrivenSentence(value, "conclusion"))
    .replace(/관전 포인트다\.$/g, "아직 눈길이 한 번 더 갈 만한 장면이 남았다.")
    .replace(/핵심 포인트다\.$/g, "핵심은 생각보다 여기서 더 또렷해진다.")
    .replace(/중요한 포인트다\.$/g, "중요한 건 결국 이쪽으로 기운다.")
    .replace(/핵심으로 보인다\.$/g, "판은 여기서 은근히 갈릴 수도 있겠다.")
    .replace(/관건으로 보인다\.$/g, "결국 궁금증은 이 지점으로 다시 모인다.")
    .replace(/지켜봐야 한다\.$/g, "이제는 이 장면을 꽤 재밌게 볼 차례다.")
    .replace(/지켜볼 필요가 있다\.$/g, "이 대목은 한 번 더 보고 가는 쪽이 더 낫다.");

const canonicalizeSource = (value: string): string =>
  value
    .trim()
    .toLowerCase()
    .replace(/^www\./, "")
    .replace(/\s+/g, " ");

const selectDiverseItems = <T>(
  items: T[],
  limit: number,
  getSource: (item: T) => string
): T[] => {
  if (limit <= 0 || items.length === 0) {
    return [];
  }

  const selected: T[] = [];
  const seenSources = new Set<string>();

  for (const item of items) {
    const sourceKey = canonicalizeSource(getSource(item));
    if (!sourceKey || seenSources.has(sourceKey)) {
      continue;
    }
    selected.push(item);
    seenSources.add(sourceKey);
    if (selected.length >= limit) {
      return selected;
    }
  }

  for (const item of items) {
    if (selected.length >= limit) {
      break;
    }
    if (selected.includes(item)) {
      continue;
    }
    selected.push(item);
  }

  return selected;
};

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

  const deduped = sentencePool
    .map((sentence) => ensureSentenceEnding(sentence))
    .filter((sentence, index, array) => sentence.length > 18 && array.indexOf(sentence) === index);

  const bulletOne = deduped[0] ?? ensureSentenceEnding(item.snippet ?? title);
  const bulletTwo =
    deduped[1] ??
    ensureSentenceEnding(`${title}에서 확인해야 할 배경과 수급 흐름을 함께 정리합니다`);
  const bulletThree =
    deduped[2] ??
    ensureSentenceEnding("향후 변수와 시장 반응이 이어지는지 추가 확인이 필요합니다");

  return [bulletOne, bulletTwo, bulletThree];
};

const buildDefaultSourceTitle = (item: EnrichedNewsItem): string => {
  const sentencePool = [
    ...toSentences(item.articleText ?? ""),
    ...toSentences(item.snippet ?? "")
  ];
  const basis = sanitizeSentence(sentencePool[0] ?? item.snippet ?? item.title);
  const headline = normalizeHeadline(item.title);
  const headlineTokens = tokenizeKoreanText(headline).filter((token) => token.length >= 2);
  const keyword = headlineTokens[0] ?? item.source;
  const remixedTemplates = [
    `${keyword} 이번엔 왜 다시 뜨거울까?`,
    `${keyword} 얘기가 다시 커진 이유`,
    `${keyword} 판이 여기서 또 움직인다`,
    `${keyword} 이 장면이 은근히 재밌다!`
  ];
  const remixed = remixedTemplates[textHash(`${item.source}:${headline}`) % remixedTemplates.length].slice(0, 42).trim();

  if (!basis) {
    return remixed;
  }

  const candidate = basis.replace(/[.!?。]$/g, "").slice(0, 42).trim();
  if (candidate.length < 10 || titleLooksCopied(candidate, headline)) {
    return remixed;
  }

  return candidate;
};

const buildDefaultConclusion = (item: EnrichedNewsItem, bullets: [string, string, string]): string => {
  const title = buildDefaultSourceTitle(item);
  const basis = sanitizeSentence(bullets[1] || bullets[0] || title);
  const templates = [
    `${basis} 다음 숫자보다 다음 반응이 더 궁금해진다.`,
    `${basis} 여기선 결론을 서두르기보다 한 박자 더 두고 보는 편이 재밌다.`,
    `${basis} 이 흐름이 어디까지 힘을 붙일지 꽤 흥미롭게 남는다.`,
    `${basis} 결국 분위기를 바꿀 건 말보다 다음 움직임 쪽이다.`,
    `${basis} 여기서부터 시장 표정이 꽤 솔직하게 드러날지도 모른다.`,
    `${basis} 생각보다 이야기가 여기서 끝나지 않을 수도 있다...`,
    `${basis} 이번엔 숫자보다 다음 한 수가 더 재밌어 보인다!`,
    `${basis} 그래서 지금은 답을 단정하기보다 흐름이 어디로 튀는지 보는 쪽이 더 재밌다.`,
    `${basis} 이제 궁금증은 자연스럽게 다음 장면으로 넘어간다.`,
    `${basis} 이 장면 하나로 분위기가 또 바뀔 수도 있겠다?`
  ];
  const seed = `${item.source}:${item.title}`.length % templates.length;
  return templates[seed];
};

const TOPIC_QUERY_VARIANTS: Partial<Record<DraftTopic, string[]>> = {
  "market:stocks:korea": [
    "코스피 코스닥 수급",
    "국내 증시 코스피 코스닥 마감",
    "코스피 코스닥 외국인 기관",
    "국내 증시 장중 상승 하락",
    "코스피 코스닥 공매도 프로그램매매"
  ],
  "market:stocks:us": [
    "뉴욕증시 나스닥 S&P500",
    "미국 증시 다우 나스닥 마감",
    "뉴욕증시 연준 국채금리",
    "미국 증시 CPI PCE 고용",
    "나스닥 S&P500 빅테크 엔비디아"
  ],
  "market:fx": [
    "달러 원 환율 외환",
    "원 달러 환율 장중 마감",
    "외환시장 달러원 당국",
    "달러인덱스 미국채 환율",
    "엔화 위안화 달러원 환율"
  ],
  "tech:mobility": [
    "전기차 자율주행",
    "모빌리티 전기차 자율주행",
    "전기차 배터리 충전 인프라",
    "자율주행 로보택시 ADAS",
    "SDV 차량용 소프트웨어"
  ],
  "market:crypto:bitcoin": [
    "비트코인 가격 ETF 온체인",
    "비트코인 ETF 수급",
    "비트코인 온체인 고래",
    "비트코인 파생상품 옵션"
  ],
  "tech:ai": [
    "생성형 AI 모델 발표",
    "AI 모델 오픈AI 구글 메타",
    "생성형 AI 투자 데이터센터",
    "AI 서비스 출시 업데이트"
  ]
};

const buildTopicRssQueries = (topic: DraftTopic): string[] => {
  const resolved = resolveTopic(topic);
  const curated = TOPIC_QUERY_VARIANTS[topic] ?? [];
  const queryTokens = tokenizeKoreanText(resolved.topic.query).slice(0, 3);
  const generic = [
    resolved.topic.query,
    resolved.topic.label,
    `${resolved.topic.label} ${queryTokens.slice(0, 2).join(" ")}`,
    `${resolved.topic.label} ${queryTokens[0] ?? ""}`.trim()
  ];

  return uniqueStrings([...curated, ...generic]).slice(0, 6);
};

export const searchQueryToRssUrl = (query: string, days = 1): string => {
  const encoded = encodeURIComponent(`${query} when:${days}d`);
  return `https://news.google.com/rss/search?q=${encoded}&hl=ko&gl=KR&ceid=KR:ko`;
};

export const topicToRssUrls = (topic: DraftTopic): string[] => buildTopicRssQueries(topic).map((query) => searchQueryToRssUrl(query));

const topicToBackfillRssUrls = (topic: DraftTopic): string[] =>
  buildTopicRssQueries(topic).map((query) => searchQueryToRssUrl(query, 7));

const chunkItems = <T>(items: T[], size: number): T[][] => {
  const chunks: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    chunks.push(items.slice(index, index + size));
  }
  return chunks;
};

const dedupeCrawledItems = (items: CrawledNewsItem[]): CrawledNewsItem[] => {
  const seen = new Set<string>();
  const result: CrawledNewsItem[] = [];

  for (const item of items) {
    const key = `${item.url}|${normalizeForSimilarity(item.title)}|${canonicalizeSource(item.source)}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    result.push(item);
  }

  return result;
};

const toCrawledItemKey = (item: CrawledNewsItem): string =>
  `${item.url}|${normalizeForSimilarity(item.title)}|${canonicalizeSource(item.source)}`;

const toSummaryEntry = (item: EnrichedNewsItem): DraftEntry => {
  const sourceTitle = buildDefaultSourceTitle(item);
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
  return `[${date}] ${resolved.topic.label} 오늘 뭐가 제일 뜨거웠나?`;
};

const toTagLabel = (value: string): string =>
  value
    .replace(/#[^\s]+/g, " ")
    .replace(/[^0-9a-zA-Z\u3131-\u318E\uAC00-\uD7A3]+/g, " ")
    .replace(/\s+/g, "")
    .trim();

const extractTagKeywords = (value: string): string[] => {
  const normalized = value
    .replace(/[^0-9a-zA-Z\u3131-\u318E\uAC00-\uD7A3]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!normalized) {
    return [];
  }

  return normalized
    .split(" ")
    .map((token) => token.trim())
    .filter((token) => token.length >= 2);
};

const TAG_STOPWORDS = new Set([
  "직접입력",
  "브리핑",
  "뉴스",
  "이슈",
  "체크",
  "흐름",
  "전망",
  "핵심",
  "요약",
  "정리",
  "시장",
  "오늘의",
  "데일리",
  "리포트",
  "포인트",
  "워치",
  "인사이트",
  "업데이트",
  "한줄정리",
  "맥락읽기",
  "트렌드",
  "반도체브리핑",
  "비트코인브리핑"
]);

const isTagKeywordRelevant = (keyword: string): boolean => {
  if (TAG_STOPWORDS.has(keyword)) {
    return false;
  }
  if (/^[0-9]+$/.test(keyword)) {
    return false;
  }
  if (/^(www|http|https|com|kr|net)$/i.test(keyword)) {
    return false;
  }
  if (/브리핑$/.test(keyword) || /뉴스$/.test(keyword)) {
    return false;
  }
  return true;
};

const buildBriefingTags = (
  topic: DraftTopic,
  title: string,
  entries: DraftEntry[],
  items: CrawledNewsItem[],
  nowIso: string
): string[] => {
  const resolved = resolveTopic(topic);
  const tagSet = new Set<string>();
  const keywordCounts = new Map<string, number>();
  const pushTag = (value: string): void => {
    const label = toTagLabel(value);
    if (label.length < 2 || label.length > 24 || !isTagKeywordRelevant(label)) {
      return;
    }
    tagSet.add(label);
  };

  const contentTerms = [
    resolved.topic.label,
    title.replace(/^\[[^\]]+\]\s*/, ""),
    ...entries.map((entry) => entry.sourceTitle),
    ...items.map((item) => item.title)
  ];

  for (const term of contentTerms) {
    for (const keyword of extractTagKeywords(term)) {
      if (!isTagKeywordRelevant(keyword)) {
        continue;
      }
      keywordCounts.set(keyword, (keywordCounts.get(keyword) ?? 0) + 1);
    }
  }

  pushTag(resolved.topic.label);
  if (resolved.category.label !== "직접 입력") {
    pushTag(resolved.category.label);
    pushTag(`${resolved.category.label}${resolved.topic.label}`);
  }

  for (const term of contentTerms) {
    for (const keyword of extractTagKeywords(term)) {
      const count = keywordCounts.get(keyword) ?? 0;
      if (count < 2 && keyword !== resolved.topic.label) {
        continue;
      }
      pushTag(keyword);
      if (keyword !== resolved.topic.label) {
        pushTag(`${resolved.topic.label}${keyword}`);
      }
    }
  }

  const weightedTopicTags = [
    `${resolved.topic.label}이슈`,
    `${resolved.topic.label}흐름`,
    `${resolved.topic.label}전망`,
    `${resolved.topic.label}핵심`,
    `${resolved.topic.label}분석`,
    `${resolved.topic.label}동향`,
    `${resolved.topic.label}체크`,
    `${resolved.topic.label}업계`,
    `${resolved.topic.label}시장`,
    `${resolved.topic.label}투자`
  ];
  for (const tag of weightedTopicTags) {
    pushTag(tag);
  }

  return Array.from(tagSet).slice(0, 50);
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
      tags: buildBriefingTags(topic, title, [], [], nowIso),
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
    tags: buildBriefingTags(topic, title, entries, items, nowIso),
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
  (() => {
    const cleanedHtml = html
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ");

    const metaMatches = [
      ...cleanedHtml.matchAll(/<meta[^>]+(?:name|property)=["'](?:description|og:description)["'][^>]+content=["']([\s\S]*?)["'][^>]*>/gi)
    ];
    const paragraphMatches = [...cleanedHtml.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)];

    const rawCandidates = [
      ...metaMatches.map((match) => stripHtml(decodeXml(match[1]))),
      ...paragraphMatches.map((match) => stripHtml(decodeXml(match[1])))
    ];

    const blockedPatterns = [
      /로그인|회원가입|구독신청|광고문의|기사제보|댓글|본문 바로가기|전체메뉴|URL복사/i,
      /페이스북|카카오톡|네이버밴드|트위터|인쇄하기|저작권|무단 전재|재배포/i,
      /Internet Explorer|브라우저 사용을 권장|헤더 바로가기|푸터 바로가기|온에어|편성표/i
    ];

    const candidates = rawCandidates
      .map((candidate) => candidate.replace(/\s+/g, " ").trim())
      .filter((candidate) => candidate.length >= 40)
      .filter((candidate) => !blockedPatterns.some((pattern) => pattern.test(candidate)))
      .filter((candidate, index, array) => array.indexOf(candidate) === index);

    if (candidates.length > 0) {
      return candidates.slice(0, 12).join(" ");
    }

    return stripHtml(decodeXml(cleanedHtml)).replace(/\s+/g, " ").trim();
  })();

const decodeHtmlResponse = async (response: Response): Promise<string> => {
  const buffer = await response.arrayBuffer();
  const contentType = response.headers.get("content-type") ?? "";
  const charset = /charset=([^;]+)/i.exec(contentType)?.[1]?.trim().toLowerCase();

  const decodeWith = (label: string): string => {
    try {
      return new TextDecoder(label).decode(buffer);
    } catch {
      return "";
    }
  };

  const preferred = charset ? decodeWith(charset) : "";
  if (preferred && !preferred.includes("�")) {
    return preferred;
  }

  const utf8 = decodeWith("utf-8");
  if (!utf8.includes("�")) {
    return utf8;
  }

  const eucKr = decodeWith("euc-kr");
  if (eucKr && eucKr.split("�").length < utf8.split("�").length) {
    return eucKr;
  }

  return eucKr || utf8 || preferred;
};

const extractGoogleNewsArticleId = (url: string): string | undefined => {
  try {
    const parsed = new URL(url);
    if (parsed.hostname !== "news.google.com") {
      return undefined;
    }

    const parts = parsed.pathname.split("/").filter(Boolean);
    if (parts.length < 2 || parts[parts.length - 2] !== "articles") {
      return undefined;
    }

    return parts[parts.length - 1];
  } catch {
    return undefined;
  }
};

const decodeGoogleNewsUrl = async (url: string): Promise<string | undefined> => {
  const articleId = extractGoogleNewsArticleId(url);
  if (!articleId) {
    return undefined;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 7000);

  try {
    const detailResponse = await fetch(`https://news.google.com/rss/articles/${articleId}`, {
      signal: controller.signal,
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; BriefingBot/1.0; +https://local.dev)"
      }
    });

    if (!detailResponse.ok) {
      return undefined;
    }

    const detailHtml = await detailResponse.text();
    const tsMatch = /data-n-a-ts="([^"]+)"/.exec(detailHtml);
    const sgMatch = /data-n-a-sg="([^"]+)"/.exec(detailHtml);
    if (!tsMatch?.[1] || !sgMatch?.[1]) {
      return undefined;
    }

    const articlesReq = [
      "Fbv4je",
      `[
        \"garturlreq\",
        [[\"X\",\"X\",[\"X\",\"X\"],null,null,1,1,\"US:en\",null,1,null,null,null,null,null,0,1],\"X\",\"X\",1,[1,1,1],1,1,null,0,0,null,0],
        \"${articleId}\",
        ${tsMatch[1]},
        \"${sgMatch[1]}\"
      ]`.replace(/\s+/g, "")
    ];

    const decodeResponse = await fetch("https://news.google.com/_/DotsSplashUi/data/batchexecute", {
      method: "POST",
      signal: controller.signal,
      headers: {
        "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
        "User-Agent": "Mozilla/5.0 (compatible; BriefingBot/1.0; +https://local.dev)"
      },
      body: new URLSearchParams({
        "f.req": JSON.stringify([[articlesReq]])
      })
    });

    if (!decodeResponse.ok) {
      return undefined;
    }

    const text = await decodeResponse.text();
    const payload = text.split("\n\n")[1];
    if (!payload) {
      return undefined;
    }

    const rows = JSON.parse(payload) as [string, string, string][];
    const rawResult = rows.find((row) => row[0] === "wrb.fr" && row[1] === "Fbv4je")?.[2];
    if (!rawResult) {
      return undefined;
    }

    const decoded = (JSON.parse(rawResult) as [string, string])[1]?.trim();
    return decoded.startsWith("http") ? decoded : undefined;
  } catch {
    return undefined;
  } finally {
    clearTimeout(timeout);
  }
};

const defaultArticleFetcher = async (url: string): Promise<string | undefined> => {
  if (isSkippableArticleHost(url)) {
    return undefined;
  }

  const targetUrl = (await decodeGoogleNewsUrl(url)) ?? url;

  if (isSkippableArticleHost(targetUrl)) {
    return undefined;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);

  try {
    const response = await fetch(targetUrl, {
      signal: controller.signal,
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; BriefingBot/1.0; +https://local.dev)"
      }
    });

    if (!response.ok) {
      return undefined;
    }

    const html = await decodeHtmlResponse(response);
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
  openAiConfig?: AiGenerationConfig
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

const requestCodexCliJson = async <T>(
  systemPrompt: string,
  userPayload: unknown,
  model?: string
): Promise<T | undefined> => {
  if (process.env.NODE_ENV === "test") {
    return undefined;
  }

  const prompt = [
    systemPrompt,
    "반드시 JSON만 반환하고 markdown 코드펜스를 쓰지 마라.",
    JSON.stringify(userPayload)
  ].join("\n\n");

  const tempDir = await mkdtemp(join(tmpdir(), "codex-briefing-"));
  const outputPath = join(tempDir, "result.txt");

  try {
    await execFileAsync(
      "codex",
      [
        "exec",
        "--skip-git-repo-check",
        "--sandbox",
        "read-only",
        "--output-last-message",
        outputPath,
        "-m",
        model ?? process.env.CODEX_MODEL ?? "gpt-5.4",
        prompt
      ],
      {
        timeout: 30000,
        maxBuffer: 1024 * 1024,
        env: getCodexEnv()
      }
    );

    const rawResponse = (await readFile(outputPath, "utf8")).trim();
    if (!rawResponse) {
      return undefined;
    }

    return parseJsonFence<T>(rawResponse);
  } catch {
    return undefined;
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
};

const requestGeminiCliJson = async <T>(
  systemPrompt: string,
  userPayload: unknown,
  model?: string
): Promise<T | undefined> => {
  if (process.env.NODE_ENV === "test") {
    return undefined;
  }

  const prompt = [
    systemPrompt,
    "반드시 JSON만 반환하고 markdown 코드펜스를 쓰지 마라.",
    JSON.stringify(userPayload)
  ].join("\n\n");

  try {
    const { stdout } = await execFileAsync(
      "gemini",
      [
        "-p",
        prompt,
        "--output-format",
        "json",
        "-m",
        model ?? process.env.GEMINI_MODEL ?? "gemini-2.5-flash"
      ],
      {
        timeout: 30000,
        maxBuffer: 1024 * 1024
      }
    );

    const parsed = JSON.parse(stdout) as GeminiCliResponse;
    const rawResponse = parsed.response?.trim();
    if (!rawResponse) {
      return undefined;
    }

    const cleanedResponse = rawResponse.replace(/^```json\s*/i, "").replace(/```$/i, "").trim();
    return JSON.parse(cleanedResponse) as T;
  } catch {
    return undefined;
  }
};

const requestAiJson = async <T>(
  systemPrompt: string,
  userPayload: unknown,
  openAiConfig?: AiGenerationConfig
): Promise<T | undefined> => {
  if (openAiConfig?.provider === "codex") {
    return requestCodexCliJson<T>(systemPrompt, userPayload, openAiConfig.model);
  }

  if (openAiConfig?.provider === "gemini") {
    return requestGeminiCliJson<T>(systemPrompt, userPayload, openAiConfig.model);
  }

  const openAiResult = await requestOpenAiJson<T>(systemPrompt, userPayload, openAiConfig);
  if (openAiResult) {
    return openAiResult;
  }

  return requestGeminiCliJson<T>(systemPrompt, userPayload, openAiConfig?.model);
};

const summarizeWithAi = async (
  input: SummarizerInput,
  openAiConfig?: AiGenerationConfig
): Promise<SummarizerOutput | undefined> => {
  const material = input.item.articleText ?? input.item.snippet ?? input.item.title;
  if (material.trim().length === 0) {
    return undefined;
  }

  const result = await requestAiJson<{
    sourceTitle?: string;
    bullets?: string[];
    conclusion?: string;
  }>(
    [
      "너는 한국어로 제목과 한줄 코멘트를 재미있게 다시 쓰는 사람이다.",
      "기사 원문을 직접 읽고 원문 제목을 베껴 쓰지 말고 새 제목과 3줄 요약을 작성한다.",
      "sourceTitle은 대체로 18~48자 안팎의 한국어 제목이며, 원문 제목을 베끼지 말고 같은 내용을 더 살아 있고 더 읽히게 다시 붙인다.",
      "원문 제목의 첫 구절, 핵심 명사 배열, 어순을 그대로 따라 하지 말고 같은 사실을 다른 관점과 말맛으로 다시 쓴다.",
      "기사체 헤드라인처럼 딱딱하게 쓰기보다 사람이 읽고 직접 붙인 듯 유쾌하고 흥미롭게 쓴다.",
      "전체적으로 너무 진지하거나 기계적인 문장을 피하고, 독자가 스크롤을 멈출 정도로 읽는 맛과 약한 의견을 실어도 좋다.",
      "제목마다 문장 구조와 리듬을 바꿔 단조롭지 않게 쓴다. 짧게 툭 던져도 좋고 질문형, 반전형, 한 줄 감탄도 자연스러우면 괜찮다.",
      "제목과 conclusion은 항상 비존댓말로 쓰고, 뉴스 기사 문장처럼 점잖게만 흘러가지 않게 한다.",
      "물음표, 느낌표, 말줄임표('...'), 드문 이모티콘/기호도 어울릴 때는 자연스럽게 활용한다.",
      "bullets는 서로 겹치지 않는 3개의 완결형 문장이고 각 문장은 기사 사실에 근거해야 한다.",
      "conclusion은 대체로 24~80자 안팎의 한국어 한 문장으로, 딱딱한 해설보다 기사 끝에 붙는 짧고 재밌는 한마디처럼 쓴다.",
      "결론은 독자가 '아 그래서 이 포인트가 남는구나' 하고 기억할 만하게 쓰고, 기사마다 말끝과 리듬이 겹치지 않게 한다.",
      "살짝 웃음기, 긴장감, 궁금증, 의견이 느껴져도 좋다. 다만 사실을 벗어나거나 뜬금없는 과장은 하지 않는다.",
      "결론 문장에서도 물음표, 느낌표, 말줄임표('...'), 드문 이모티콘/기호를 어울릴 때 자연스럽게 활용할 수 있다.",
      "반드시 JSON만 반환한다. schema: {sourceTitle:string, bullets:string[3], conclusion:string}"
    ].join(" "),
    {
      topic: input.topic,
      originalTitle: input.item.title,
      sourceName: input.item.source,
      sourceUrl: input.item.url,
      publishedAt: input.item.publishedAt,
      articleText: material
    },
    openAiConfig
  );

  if (!result || !Array.isArray(result.bullets)) {
    return undefined;
  }

  const fallbackTitle = buildDefaultSourceTitle(input.item);
  const cleanedCandidateTitle = result.sourceTitle ? normalizeTitleTone(result.sourceTitle) : "";
  const cleanedTitle =
    cleanedCandidateTitle.length >= 8 && !titleFeelsTooCloseToOriginal(cleanedCandidateTitle, input.item.title)
      ? cleanedCandidateTitle
      : normalizeTitleTone(fallbackTitle);

  const bulletCandidate = result.bullets.slice(0, 3).map((entry) => String(entry));
  if (bulletCandidate.length < 3) {
    return undefined;
  }

  const cleanedBullets = bulletCandidate.map((entry) => ensureSentenceEnding(entry));
  if (cleanedBullets.some((entry) => entry.length < 12)) {
    return undefined;
  }

  const fallbackConclusion = buildDefaultConclusion(input.item, [cleanedBullets[0], cleanedBullets[1], cleanedBullets[2]]);
  const cleanedConclusion = result.conclusion ? ensureSentenceEnding(softenConclusionTone(result.conclusion)) : "";

  return {
    sourceTitle: cleanedTitle,
    bullets: [cleanedBullets[0], cleanedBullets[1], cleanedBullets[2]],
    conclusion:
      !cleanedConclusion || conclusionSoundsFormulaic(cleanedConclusion) || hasHonorificEnding(cleanedConclusion)
        ? fallbackConclusion
        : cleanedConclusion
  };
};

const defaultSummarizer = async (
  input: SummarizerInput,
  openAiConfig?: AiGenerationConfig
): Promise<SummarizerOutput | undefined> => summarizeWithAi(input, openAiConfig);

const generateAiDraftTitle = async (
  input: DraftTitleInput,
  openAiConfig?: AiGenerationConfig
): Promise<string | undefined> => {
  const compactItems = input.items
    .slice(0, 6)
    .map((item) => (item.articleText ?? item.snippet ?? item.title).slice(0, 600))
    .filter((entry) => entry.length > 0);

  if (compactItems.length === 0) {
    return undefined;
  }

  const result = await requestAiJson<{ title?: string }>(
    [
      "너는 한국어 제목을 한 줄로 재밌게 다시 붙이는 사람이다.",
      "입력 원문을 읽고 기사 제목을 그대로 복사하지 말고 오늘의 분위기와 흐름이 한눈에 들어오는 한국어 제목으로 다시 쓴다.",
      "메인 제목은 너무 뉴스 제목 같거나 보고서 같지 않게, 사람이 직접 판을 보고 '오늘은 이 얘기네' 하고 툭 던지는 듯 생기 있고 재밌게 쓴다.",
      "읽자마자 흐름이 잡히면서도 독자가 한 번 더 보게 되는 말맛을 살린다. 약한 의견이나 온도가 묻어도 괜찮다.",
      "제목 구조는 매번 조금씩 바꾼다. 짧게 치고 나가도 좋고 질문형, 반전형, 한 줄 평 톤도 자연스러우면 괜찮다.",
      "항상 비존댓말로 쓰고, 뉴스 기사 제목처럼 딱딱하게 굳지 않게 한다.",
      "물음표, 느낌표, 말줄임표('...'), 드문 이모티콘/기호는 문장 분위기에 맞으면 자연스럽게 활용한다.",
      "과한 낚시나 사실 왜곡만 피하고, 흥미와 명확함이 함께 살아 있게 쓴다.",
      "반드시 JSON만 반환한다. schema: {title:string}"
    ].join(" "),
    {
      topic: input.topic,
      date: input.date,
      originalTitles: input.items.map((item) => item.title),
      sourceTexts: compactItems
    },
    openAiConfig
  );

  const title = result?.title?.trim();
  if (!title) {
    return undefined;
  }

  const cleanedTitle = normalizeTitleTone(title.replace(/^\[\d{4}-\d{2}-\d{2}\]\s*/, "").trim());
  if (cleanedTitle.length < 8) {
    return undefined;
  }

  const copiedCount = input.items.filter((item) => titleFeelsTooCloseToOriginal(cleanedTitle, item.title)).length;
  if (copiedCount >= Math.max(1, Math.ceil(input.items.length / 2))) {
    return undefined;
  }

  return cleanedTitle;
};

const resolveEntry = async (
  topic: DraftTopic,
  item: EnrichedNewsItem,
  summarizer: (input: SummarizerInput) => Promise<SummarizerOutput | undefined>
): Promise<DraftEntry | undefined> => {
  try {
    const generated = await summarizer({ topic, item });
    if (!generated) {
      return undefined;
    }

    const fallbackTitle = buildDefaultSourceTitle(item);
    const sourceTitleCandidate = generated.sourceTitle ? normalizeTitleTone(generated.sourceTitle) : "";
    const sourceTitle =
      sourceTitleCandidate.length >= 8 && !titleFeelsTooCloseToOriginal(sourceTitleCandidate, item.title)
        ? sourceTitleCandidate
        : normalizeTitleTone(fallbackTitle);
    const normalizedBullets = generated.bullets.slice(0, 3).map((bullet) => ensureSentenceEnding(String(bullet)));
    const fallbackConclusion = buildDefaultConclusion(item, [normalizedBullets[0], normalizedBullets[1], normalizedBullets[2]]);
    const conclusion = generated.conclusion ? ensureSentenceEnding(softenConclusionTone(generated.conclusion)) : "";

    if (
      normalizedBullets.length < 3 ||
      normalizedBullets.some((bullet) => bullet.length < 12) ||
      !sourceTitle
    ) {
      return undefined;
    }

    return {
      sourceTitle,
      sourceUrl: item.url,
      sourceName: item.source,
      publishedAt: item.publishedAt,
      bullets: [normalizedBullets[0], normalizedBullets[1], normalizedBullets[2]],
      conclusion:
        !conclusion || conclusionSoundsFormulaic(conclusion) || hasHonorificEnding(conclusion)
          ? fallbackConclusion
          : conclusion
    };
  } catch {
    return undefined;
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
  return topicToRssUrls(topic)[0];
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

  return parsedItems.filter((item): item is CrawledNewsItem => item !== undefined);
};

export const buildTodayDraft = (
  topic: DraftTopic,
  items: CrawledNewsItem[],
  nowIso: string = new Date().toISOString(),
  sourceLimit: number = 8
): TodayDraft => {
  const limitedSourceCount = Math.min(20, Math.max(1, Math.trunc(sourceLimit)));

  if (items.length === 0) {
    return composeTodayDraft(topic, [], [], nowIso, defaultDraftTitle(topic, nowIso));
  }

  const selectedItems = selectDiverseItems(items, limitedSourceCount, (item) => item.source);
  const entries = selectedItems.map((item) => toSummaryEntry(item));
  return composeTodayDraft(topic, selectedItems, entries, nowIso, defaultDraftTitle(topic, nowIso));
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
  const resolvedTopic = resolveTopic(topic);
  const limitedSourceCount = Math.min(20, Math.max(1, Math.trunc(options.sourceLimit ?? 8)));
  const emitProgress = (update: CrawlProgressUpdate): void => {
    options.onProgress?.(update);
  };
  const rssUrls = topicToRssUrls(topic);
  emitProgress({
    phase: "fetching_rss",
    percent: 10,
    message: `${resolvedTopic.topic.label} 관련 RSS를 넓게 불러오는 중입니다.`
  });
  const rssResults = await Promise.allSettled(rssUrls.map((url) => fetcher(url)));
  const primaryXml = rssResults
    .filter((result): result is PromiseFulfilledResult<string> => result.status === "fulfilled")
    .map((result) => result.value);
  if (primaryXml.length === 0) {
    const firstFailure = rssResults.find((result): result is PromiseRejectedResult => result.status === "rejected");
    throw new Error(firstFailure?.reason instanceof Error ? firstFailure.reason.message : "RSS request failed");
  }
  emitProgress({
    phase: "parsing_rss",
    percent: 18,
    message: `수집한 RSS에서 기사 후보를 정리하는 중입니다.`
  });
  let items = dedupeCrawledItems(primaryXml.flatMap((rssXml) => parseRssItems(rssXml))).slice(
    0,
    Math.max(limitedSourceCount * 6, 24)
  );

  if (items.length === 0) {
    return buildTodayDraft(topic, [], nowIso, options.sourceLimit);
  }

  const articleFetcher = options.articleFetcher ?? defaultArticleFetcher;
  const summarizer =
    options.summarizer ?? ((input: SummarizerInput) => defaultSummarizer(input, options.openAiConfig));
  const draftTitleGenerator =
    options.draftTitleGenerator ??
    ((input: DraftTitleInput) => generateAiDraftTitle(input, options.openAiConfig));

  let fetchedCompleted = 0;
  let fetchedSucceeded = 0;
  let fetchTotal = items.length;
  emitProgress({
    phase: "fetching_articles",
    percent: 24,
    message: `기사 원문을 모으는 중입니다.`,
    completed: 0,
    total: fetchTotal,
    succeeded: 0
  });

  const enrichCandidateItems = async (candidates: CrawledNewsItem[]): Promise<EnrichedNewsItem[]> =>
    Promise.all(
      candidates.map((item) =>
        limitArticleFetch(async (): Promise<EnrichedNewsItem> => {
          try {
            const articleText = await articleFetcher(item.url);
            if (articleText && articleText.trim().length > 0) {
              fetchedSucceeded += 1;
              return {
                ...item,
                articleText
              };
            }
          } catch {
          } finally {
            fetchedCompleted += 1;
            emitProgress({
              phase: "fetching_articles",
              percent: 24 + Math.round((fetchedCompleted / Math.max(fetchTotal, 1)) * 24),
              message: `기사 원문을 모으는 중입니다. (${fetchedCompleted}/${fetchTotal})`,
              completed: fetchedCompleted,
              total: fetchTotal,
              succeeded: fetchedSucceeded
            });
          }

          return item;
        })
      )
    );

  let enrichedItems = await enrichCandidateItems(items);

  let summarizedCompleted = 0;
  let summarizedSucceeded = 0;
  let summarizeTotal = enrichedItems.length;
  emitProgress({
    phase: "summarizing",
    percent: 50,
    message: `AI가 기사별 브리핑을 정리하는 중입니다.`,
    completed: 0,
    total: summarizeTotal,
    succeeded: 0
  });
  const successfulEntries: Array<{ item: EnrichedNewsItem; entry: DraftEntry }> = [];

  const summarizeCandidates = async (candidates: EnrichedNewsItem[]): Promise<void> => {
    const batches = chunkItems(candidates, Math.max(8, Math.min(24, limitedSourceCount)));
    for (const batch of batches) {
      const resolvedEntries = await Promise.all(
        batch.map((item) =>
          limitAiSummary(async () => {
            const entry = await resolveEntry(topic, item, summarizer);
            summarizedCompleted += 1;
            if (entry) {
              summarizedSucceeded += 1;
              successfulEntries.push({ item, entry });
            }
            emitProgress({
              phase: "summarizing",
              percent: 50 + Math.round((summarizedCompleted / Math.max(summarizeTotal, 1)) * 34),
              message: `AI가 기사별 브리핑을 정리하는 중입니다. (${summarizedCompleted}/${summarizeTotal})`,
              completed: summarizedCompleted,
              total: summarizeTotal,
              succeeded: summarizedSucceeded
            });
            return entry;
          })
        )
      );
      void resolvedEntries;
      if (successfulEntries.length >= limitedSourceCount) {
        return;
      }
    }
  };

  await summarizeCandidates(enrichedItems);

  if (successfulEntries.length < limitedSourceCount) {
    const seenKeys = new Set(items.map((item) => toCrawledItemKey(item)));
    const backfillResults = await Promise.allSettled(topicToBackfillRssUrls(topic).map((url) => fetcher(url)));
    const backfillItems = dedupeCrawledItems(
      backfillResults
        .filter((result): result is PromiseFulfilledResult<string> => result.status === "fulfilled")
        .flatMap((result) => parseRssItems(result.value))
    )
      .filter((item) => !seenKeys.has(toCrawledItemKey(item)))
      .slice(0, Math.max(limitedSourceCount * 6, 24));

    if (backfillItems.length > 0) {
      items = [...items, ...backfillItems];
      fetchTotal += backfillItems.length;
      summarizeTotal += backfillItems.length;
      emitProgress({
        phase: "fetching_rss",
        percent: 12,
        message: `${resolvedTopic.topic.label} 관련 추가 기사 후보를 더 불러오는 중입니다.`
      });
      const enrichedBackfillItems = await enrichCandidateItems(backfillItems);
      enrichedItems = [...enrichedItems, ...enrichedBackfillItems];
      await summarizeCandidates(enrichedBackfillItems);
    }
  }

  emitProgress({
    phase: "selecting_entries",
    percent: 88,
    message: `출처 다양성과 요약 성공 여부를 기준으로 최종 기사를 고르는 중입니다.`,
    completed: successfulEntries.length,
    total: limitedSourceCount,
    succeeded: successfulEntries.length
  });
  const selectedEntries = selectDiverseItems(
    successfulEntries,
    limitedSourceCount,
    (resolved) => resolved.item.source
  );
  const summarizedItems = selectedEntries.map((resolved) => resolved.item);
  const entries = selectedEntries.map((resolved) => resolved.entry);
  emitProgress({
    phase: "generating_title",
    percent: 95,
    message: `메인 브리핑 제목을 다듬는 중입니다.`
  });
  const title = await resolveDraftTitle(topic, nowIso, summarizedItems, draftTitleGenerator);

  return composeTodayDraft(topic, summarizedItems, entries, nowIso, title);
};
