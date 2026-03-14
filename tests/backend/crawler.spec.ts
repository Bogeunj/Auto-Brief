import { describe, expect, it, vi } from "vitest";

import {
  buildTodayDraft,
  crawlAndDraftTodayPost,
  parseRssItems,
  topicToRssUrl,
  topicToRssUrls
} from "../../src/backend/services/crawler.js";
import type { DraftTopic } from "../../src/shared/types.js";

const SAMPLE_RSS = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <item>
      <title><![CDATA[Bitcoin rises 3%]]></title>
      <link>https://news.example/crypto/1</link>
      <pubDate>Tue, 03 Mar 2026 08:00:00 GMT</pubDate>
      <description><![CDATA[Bitcoin climbed as risk appetite improved. Traders reacted to ETF flows.]]></description>
      <source url="https://news.example">News Example</source>
    </item>
    <item>
      <title><![CDATA[ETF flows turn positive]]></title>
      <link>https://finance.example/crypto/2</link>
      <pubDate>Tue, 03 Mar 2026 09:00:00 GMT</pubDate>
      <description><![CDATA[Institutional inflows increased for a second day. Analysts flagged volatility.]]></description>
      <source url="https://finance.example">Finance Example</source>
    </item>
  </channel>
</rss>`;

const SAMPLE_RSS_FOUR_ITEMS = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <item>
      <title><![CDATA[Alpha]]></title>
      <link>https://news.example/alpha</link>
      <pubDate>Tue, 03 Mar 2026 08:00:00 GMT</pubDate>
      <description><![CDATA[Alpha snippet]]></description>
      <source url="https://news.example">News Example</source>
    </item>
    <item>
      <title><![CDATA[Beta]]></title>
      <link>https://news.example/beta</link>
      <pubDate>Tue, 03 Mar 2026 09:00:00 GMT</pubDate>
      <description><![CDATA[Beta snippet]]></description>
      <source url="https://news.example">News Example</source>
    </item>
    <item>
      <title><![CDATA[Gamma]]></title>
      <link>https://news.example/gamma</link>
      <pubDate>Tue, 03 Mar 2026 10:00:00 GMT</pubDate>
      <description><![CDATA[Gamma snippet]]></description>
      <source url="https://news.example">News Example</source>
    </item>
    <item>
      <title><![CDATA[Delta]]></title>
      <link>https://news.example/delta</link>
      <pubDate>Tue, 03 Mar 2026 11:00:00 GMT</pubDate>
      <description><![CDATA[Delta snippet]]></description>
      <source url="https://news.example">News Example</source>
    </item>
  </channel>
</rss>`;

const SAMPLE_RSS_DIVERSE = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <item>
      <title><![CDATA[Major A1]]></title>
      <link>https://major.example/a1</link>
      <pubDate>Tue, 03 Mar 2026 08:00:00 GMT</pubDate>
      <description><![CDATA[Major A1 snippet with enough detail.]]></description>
      <source url="https://major.example">Major News</source>
    </item>
    <item>
      <title><![CDATA[Major A2]]></title>
      <link>https://major.example/a2</link>
      <pubDate>Tue, 03 Mar 2026 08:10:00 GMT</pubDate>
      <description><![CDATA[Major A2 snippet with enough detail.]]></description>
      <source url="https://major.example">Major News</source>
    </item>
    <item>
      <title><![CDATA[Major A3]]></title>
      <link>https://major.example/a3</link>
      <pubDate>Tue, 03 Mar 2026 08:20:00 GMT</pubDate>
      <description><![CDATA[Major A3 snippet with enough detail.]]></description>
      <source url="https://major.example">Major News</source>
    </item>
    <item>
      <title><![CDATA[Indie B1]]></title>
      <link>https://indie-b.example/b1</link>
      <pubDate>Tue, 03 Mar 2026 08:30:00 GMT</pubDate>
      <description><![CDATA[Indie B1 snippet with enough detail.]]></description>
      <source url="https://indie-b.example">Indie B</source>
    </item>
    <item>
      <title><![CDATA[Indie C1]]></title>
      <link>https://indie-c.example/c1</link>
      <pubDate>Tue, 03 Mar 2026 08:40:00 GMT</pubDate>
      <description><![CDATA[Indie C1 snippet with enough detail.]]></description>
      <source url="https://indie-c.example">Indie C</source>
    </item>
  </channel>
</rss>`;

const SAMPLE_RSS_EXTRA_US = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <item>
      <title><![CDATA[US Alpha]]></title>
      <link>https://us.example/alpha</link>
      <pubDate>Tue, 03 Mar 2026 12:00:00 GMT</pubDate>
      <description><![CDATA[US Alpha snippet with enough detail.]]></description>
      <source url="https://us.example">US Example</source>
    </item>
    <item>
      <title><![CDATA[US Beta]]></title>
      <link>https://us.example/beta</link>
      <pubDate>Tue, 03 Mar 2026 12:10:00 GMT</pubDate>
      <description><![CDATA[US Beta snippet with enough detail.]]></description>
      <source url="https://us.example">US Example</source>
    </item>
    <item>
      <title><![CDATA[US Gamma]]></title>
      <link>https://macro.example/gamma</link>
      <pubDate>Tue, 03 Mar 2026 12:20:00 GMT</pubDate>
      <description><![CDATA[US Gamma snippet with enough detail.]]></description>
      <source url="https://macro.example">Macro Example</source>
    </item>
  </channel>
</rss>`;

const buildSyntheticRss = (
  items: Array<{ title: string; url: string; source: string; publishedAt: string; description: string }>
): string => `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    ${items
      .map(
        (item) => `<item>
      <title><![CDATA[${item.title}]]></title>
      <link>${item.url}</link>
      <pubDate>${item.publishedAt}</pubDate>
      <description><![CDATA[${item.description}]]></description>
      <source url="https://${item.source.toLowerCase().replace(/\s+/g, "")}.example">${item.source}</source>
    </item>`
      )
      .join("\n")}
  </channel>
</rss>`;

describe("crawler service", () => {
  it("TC-F2-BE-001 parses RSS items into normalized fields", () => {
    const items = parseRssItems(SAMPLE_RSS);

    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({
      title: "Bitcoin rises 3%",
      url: "https://news.example/crypto/1",
      publishedAt: "2026-03-03T08:00:00.000Z",
      source: "News Example"
    });
    expect(items[0].snippet).toContain("Bitcoin climbed");
  });

  it("TC-F2-BE-002 builds today draft body from crawled items", () => {
    const items = parseRssItems(SAMPLE_RSS);
    const draft = buildTodayDraft("market:crypto:bitcoin", items, "2026-03-03T10:00:00.000Z");

    expect(draft.title).toContain("비트코인");
    expect(draft.body).toContain("## 1. [제목] Bitcoin climbed as risk appetite improved");
    expect(draft.body).toContain("결론:");
    expect(draft.body).toContain("Traders reacted to ETF flows.");
    expect(draft.sources).toHaveLength(2);
    expect(draft.entries).toHaveLength(2);
    expect(draft.entries[0].bullets).toHaveLength(3);
  });

  it("TC-UX2-CRAWL-001 keeps 3 bullets per source entry", () => {
    const draft = buildTodayDraft("market:crypto:bitcoin", parseRssItems(SAMPLE_RSS), "2026-03-03T10:00:00.000Z");

    expect(draft.entries[0].bullets[0].length).toBeGreaterThan(5);
    expect(draft.entries[0].bullets[1].length).toBeGreaterThan(5);
    expect(draft.entries[0].bullets[2].length).toBeGreaterThan(5);
  });

  it("TC-UX2-CRAWL-002 removes '보도는' phrase from conclusion", () => {
    const draft = buildTodayDraft("market:crypto:bitcoin", parseRssItems(SAMPLE_RSS), "2026-03-03T10:00:00.000Z");

    expect(draft.entries[0].conclusion.includes("보도는")).toBe(false);
  });

  it("TC-UX3-CRAWL-000 rewrites fallback source title from article text when possible", () => {
    const draft = buildTodayDraft("market:crypto:bitcoin", parseRssItems(SAMPLE_RSS), "2026-03-03T10:00:00.000Z");

    expect(draft.entries[0].sourceTitle).toBe("Bitcoin climbed as risk appetite improved");
    expect(draft.entries[0].sourceTitle).not.toBe("Bitcoin rises 3%");
  });

  it("prefers diverse sources before repeating the same outlet in fallback draft", () => {
    const draft = buildTodayDraft(
      "market:crypto:bitcoin",
      parseRssItems(SAMPLE_RSS_DIVERSE),
      "2026-03-03T10:00:00.000Z",
      3
    );

    expect(draft.sources.map((item) => item.source)).toEqual(["Major News", "Indie B", "Indie C"]);
  });

  it("crawls topic RSS and generates draft with mocked fetcher", async () => {
    const fetcher = async (url: string): Promise<string> => {
      expect(url).toBe(topicToRssUrl("market:stocks:us"));
      return SAMPLE_RSS;
    };

    const draft = await crawlAndDraftTodayPost(
      "market:stocks:us",
      fetcher,
      "2026-03-03T10:00:00.000Z"
    );

    expect(draft.topic).toBe("market:stocks:us");
    expect(draft.title).toContain("미국 증시");
  });

  it("throws on unsupported topic", async () => {
    const fetcher = async (): Promise<string> => SAMPLE_RSS;

    await expect(
      crawlAndDraftTodayPost("invalid-topic" as DraftTopic, fetcher, "2026-03-03T10:00:00.000Z")
    ).rejects.toThrow("Unsupported topic");
  });

  it("TC-UX3-CRAWL-001 passes article text to summarizer and applies generated entry fields", async () => {
    const articleFetcher = vi.fn(async (url: string): Promise<string> => `원문 본문: ${url} 관련 세부 내용`);
    const summarizer = vi.fn(
      async (input: {
        topic: DraftTopic;
        item: {
          title: string;
          url: string;
          source: string;
          publishedAt: string;
          snippet?: string;
          articleText?: string;
        };
      }) => ({
        sourceTitle: `시장 판이 다시 읽히는 장면 ${input.item.source}`,
        bullets: [
          "원문 기반으로 다시 쓴 첫 번째 요약 문장입니다.",
          "핵심 배경과 당일 변수를 정리한 두 번째 문장입니다.",
          "후속 확인 포인트를 담은 세 번째 문장입니다."
        ] as [string, string, string],
        conclusion: "원문 기반 결론 한 줄은 여기서 또렷하게 남는다."
      })
    );

    const draft = await (crawlAndDraftTodayPost as unknown as (
      topic: DraftTopic,
      fetcher: (url: string) => Promise<string>,
      nowIso: string,
      options?: {
        articleFetcher?: (url: string) => Promise<string | undefined>;
        summarizer?: (input: {
          topic: DraftTopic;
          item: {
            title: string;
            url: string;
            source: string;
            publishedAt: string;
            snippet?: string;
            articleText?: string;
          };
        }) => Promise<{ sourceTitle: string; bullets: [string, string, string]; conclusion: string }>;
      }
    ) => Promise<ReturnType<typeof buildTodayDraft>>)(
      "market:crypto:bitcoin",
      async () => SAMPLE_RSS,
      "2026-03-03T10:00:00.000Z",
      { articleFetcher, summarizer }
    );

    expect(articleFetcher).toHaveBeenCalledTimes(2);
    expect(summarizer).toHaveBeenCalledTimes(2);
    expect(summarizer.mock.calls[0]?.[0].item.articleText).toContain("원문 본문");
    expect(draft.entries[0].sourceTitle).toContain("시장 판이 다시 읽히는 장면");
    expect(draft.entries[0].bullets).toEqual([
      "원문 기반으로 다시 쓴 첫 번째 요약 문장입니다.",
      "핵심 배경과 당일 변수를 정리한 두 번째 문장입니다.",
      "후속 확인 포인트를 담은 세 번째 문장입니다."
    ]);
    expect(draft.entries[0].conclusion).toBe("원문 기반 결론 한 줄은 여기서 또렷하게 남는다.");
  });

  it("TC-UX3-CRAWL-002 does not persist '핵심 이슈:' prefix in bullets", () => {
    const draft = buildTodayDraft(
      "market:crypto:bitcoin",
      parseRssItems(SAMPLE_RSS),
      "2026-03-03T10:00:00.000Z"
    );

    expect(
      draft.entries.every((entry) => entry.bullets.every((bullet) => !bullet.includes("핵심 이슈:")))
    ).toBe(true);
  });

  it("TC-UX3-CRAWL-003 skips entries when summarizer fails", async () => {
    const articleFetcher = vi.fn(async (url: string): Promise<string> => `원문 본문: ${url}`);
    const summarizer = vi.fn(async () => {
      throw new Error("LLM timeout");
    });

    const draft = await (crawlAndDraftTodayPost as unknown as (
      topic: DraftTopic,
      fetcher: (url: string) => Promise<string>,
      nowIso: string,
      options?: {
        articleFetcher?: (url: string) => Promise<string | undefined>;
        summarizer?: (input: unknown) => Promise<unknown>;
      }
    ) => Promise<ReturnType<typeof buildTodayDraft>>)(
      "market:crypto:bitcoin",
      async () => SAMPLE_RSS,
      "2026-03-03T10:00:00.000Z",
      { articleFetcher, summarizer }
    );

    expect(summarizer).toHaveBeenCalled();
    expect(draft.entries).toHaveLength(0);
    expect(draft.body).toContain("요약 가능한 기사 없음");
  });

  it("fills the requested source limit with later successful items", async () => {
    const summarizer = vi.fn(async (input: {
      item: {
        title: string;
      };
    }) => {
      if (input.item.title === "Alpha") {
        throw new Error("LLM timeout");
      }

      return {
        sourceTitle: input.item.title === "Beta" ? "수급이 먼저 흔든 장면" : "뒤늦게 힘이 붙는 흐름",
        bullets: [
          "첫 번째 핵심 요약 문장을 충분한 길이로 작성했습니다.",
          "두 번째 핵심 요약 문장도 기사 사실 위주로 정리했습니다.",
          "세 번째 핵심 요약 문장에는 후속 관전 포인트를 담았습니다."
        ] as [string, string, string],
        conclusion: `${input.item.title} 관련 핵심 관전 포인트를 한 문장으로 정리했습니다.`
      };
    });

    const draft = await (crawlAndDraftTodayPost as unknown as (
      topic: DraftTopic,
      fetcher: (url: string) => Promise<string>,
      nowIso: string,
      options?: {
        sourceLimit?: number;
        articleFetcher?: (url: string) => Promise<string | undefined>;
        summarizer?: (input: unknown) => Promise<unknown>;
      }
    ) => Promise<ReturnType<typeof buildTodayDraft>>)(
      "market:crypto:bitcoin",
      async () => SAMPLE_RSS_FOUR_ITEMS,
      "2026-03-03T10:00:00.000Z",
      {
        sourceLimit: 2,
        articleFetcher: async () => "원문 본문",
        summarizer: summarizer as unknown as (input: unknown) => Promise<unknown>
      }
    );

    expect(draft.entries).toHaveLength(2);
    expect(draft.sources).toHaveLength(2);
    expect(draft.entries.map((entry) => entry.sourceTitle)).toEqual([
      "수급이 먼저 흔든 장면",
      "뒤늦게 힘이 붙는 흐름"
    ]);
  });

  it("expands to additional RSS queries to better fill the requested source limit", async () => {
    const urls = topicToRssUrls("market:stocks:us");
    const fetcher = vi.fn(async (url: string) => {
      if (url === urls[0]) {
        return SAMPLE_RSS;
      }
      if (url === urls[1]) {
        return SAMPLE_RSS_EXTRA_US;
      }
      return `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel></channel></rss>`;
    });

    const summarizer = vi.fn(async (input: { item: { title: string } }) => ({
      sourceTitle: `${input.item.title} 다시 보기`,
      bullets: [
        "첫 번째 핵심 요약 문장을 충분한 길이로 작성했습니다.",
        "두 번째 핵심 요약 문장도 기사 사실 위주로 정리했습니다.",
        "세 번째 핵심 요약 문장에는 후속 확인 지점을 담았습니다."
      ] as [string, string, string],
      conclusion: `${input.item.title} 흐름은 한 번 더 볼 만한 장면이다.`
    }));

    const draft = await (crawlAndDraftTodayPost as unknown as (
      topic: DraftTopic,
      fetcher: (url: string) => Promise<string>,
      nowIso: string,
      options?: {
        sourceLimit?: number;
        articleFetcher?: (url: string) => Promise<string | undefined>;
        summarizer?: (input: unknown) => Promise<unknown>;
      }
    ) => Promise<ReturnType<typeof buildTodayDraft>>)(
      "market:stocks:us",
      fetcher,
      "2026-03-03T10:00:00.000Z",
      {
        sourceLimit: 4,
        articleFetcher: async () => "원문 본문",
        summarizer: summarizer as unknown as (input: unknown) => Promise<unknown>
      }
    );

    expect(fetcher).toHaveBeenCalledTimes(urls.length);
    expect(draft.entries).toHaveLength(4);
  });

  it("uses 7-day backfill when primary summaries underfill the requested count", async () => {
    const urls = topicToRssUrls("market:stocks:us");
    const primaryItems = Array.from({ length: 20 }, (_, index) => ({
      title: `Primary ${String(index + 1).padStart(2, "0")}`,
      url: `https://primary.example/${index + 1}`,
      source: `Primary ${index + 1}`,
      publishedAt: `Tue, 03 Mar 2026 ${String(8 + Math.floor(index / 2)).padStart(2, "0")}:${String((index % 2) * 10).padStart(2, "0")}:00 GMT`,
      description: `Primary ${index + 1} snippet with enough detail.`
    }));
    const backfillItems = Array.from({ length: 8 }, (_, index) => ({
      title: `Backfill ${String(index + 1).padStart(2, "0")}`,
      url: `https://backfill.example/${index + 1}`,
      source: `Backfill ${index + 1}`,
      publishedAt: `Mon, 02 Mar 2026 ${String(8 + Math.floor(index / 2)).padStart(2, "0")}:${String((index % 2) * 10).padStart(2, "0")}:00 GMT`,
      description: `Backfill ${index + 1} snippet with enough detail.`
    }));

    const fetcher = vi.fn(async (url: string) => {
      if (url.includes("when%3A7d")) {
        return buildSyntheticRss(backfillItems);
      }
      if (url === urls[0]) {
        return buildSyntheticRss(primaryItems);
      }
      return `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel></channel></rss>`;
    });

    const summarizer = vi.fn(async (input: { item: { title: string } }) => {
      if (input.item.title.startsWith("Primary")) {
        throw new Error("primary ai failure");
      }
      return {
        sourceTitle: `${input.item.title} 다시 보기`,
        bullets: [
          "첫 번째 핵심 요약 문장을 충분한 길이로 작성했습니다.",
          "두 번째 핵심 요약 문장도 기사 사실 위주로 정리했습니다.",
          "세 번째 핵심 요약 문장에는 후속 확인 지점을 담았습니다."
        ] as [string, string, string],
        conclusion: `${input.item.title} 흐름은 한 번 더 볼 만한 장면이다.`
      };
    });

    const draft = await (crawlAndDraftTodayPost as unknown as (
      topic: DraftTopic,
      fetcher: (url: string) => Promise<string>,
      nowIso: string,
      options?: {
        sourceLimit?: number;
        articleFetcher?: (url: string) => Promise<string | undefined>;
        summarizer?: (input: unknown) => Promise<unknown>;
      }
    ) => Promise<ReturnType<typeof buildTodayDraft>>)(
      "market:stocks:us",
      fetcher,
      "2026-03-03T10:00:00.000Z",
      {
        sourceLimit: 6,
        articleFetcher: async () => "원문 본문",
        summarizer: summarizer as unknown as (input: unknown) => Promise<unknown>
      }
    );

    expect(fetcher.mock.calls.some(([url]) => String(url).includes("when%3A7d"))).toBe(true);
    expect(draft.entries).toHaveLength(6);
    expect(draft.entries.every((entry) => entry.sourceTitle.includes("Backfill"))).toBe(true);
  });

  it("salvages entries whose AI title stays too close to the original headline", async () => {
    const summarizer = vi.fn(async (input: { item: { title: string } }) => ({
      sourceTitle: input.item.title,
      bullets: [
        "첫 번째 핵심 요약 문장을 충분한 길이로 작성했습니다.",
        "두 번째 핵심 요약 문장도 기사 사실 위주로 정리했습니다.",
        "세 번째 핵심 요약 문장에는 남은 변수를 담았습니다."
      ] as [string, string, string],
      conclusion: "이 흐름이 이어지는지 조금 더 지켜봐야 합니다."
    }));

    const draft = await (crawlAndDraftTodayPost as unknown as (
      topic: DraftTopic,
      fetcher: (url: string) => Promise<string>,
      nowIso: string,
      options?: {
        articleFetcher?: (url: string) => Promise<string | undefined>;
        summarizer?: (input: unknown) => Promise<unknown>;
      }
    ) => Promise<ReturnType<typeof buildTodayDraft>>)(
      "market:crypto:bitcoin",
      async () => SAMPLE_RSS,
      "2026-03-03T10:00:00.000Z",
      {
        articleFetcher: async () => "원문 본문",
        summarizer: summarizer as unknown as (input: unknown) => Promise<unknown>
      }
    );

    expect(draft.entries).toHaveLength(2);
    expect(draft.entries[0].sourceTitle).not.toBe("Bitcoin rises 3%");
  });

  it("salvages entries whose conclusion is empty while keeping AI bullets", async () => {
    const summarizer = vi.fn(async (input: { item: { title: string } }) => ({
      sourceTitle: `${input.item.title} 다시 읽기`,
      bullets: [
        "첫 번째 핵심 요약 문장을 충분한 길이로 작성했습니다.",
        "두 번째 핵심 요약 문장도 기사 사실 위주로 정리했습니다.",
        "세 번째 핵심 요약 문장에는 남은 체크포인트를 담았습니다."
      ] as [string, string, string],
      conclusion: ""
    }));

    const draft = await (crawlAndDraftTodayPost as unknown as (
      topic: DraftTopic,
      fetcher: (url: string) => Promise<string>,
      nowIso: string,
      options?: {
        articleFetcher?: (url: string) => Promise<string | undefined>;
        summarizer?: (input: unknown) => Promise<unknown>;
      }
    ) => Promise<ReturnType<typeof buildTodayDraft>>)(
      "market:crypto:bitcoin",
      async () => SAMPLE_RSS,
      "2026-03-03T10:00:00.000Z",
      {
        articleFetcher: async () => "원문 본문",
        summarizer: summarizer as unknown as (input: unknown) => Promise<unknown>
      }
    );

    expect(draft.entries).toHaveLength(2);
    expect(draft.entries[0].bullets[0]).toContain("첫 번째 핵심 요약 문장");
    expect(draft.entries[0].conclusion.length).toBeGreaterThan(0);
  });

  it("prefers later different sources before repeating one source after summarization", async () => {
    const summarizer = vi.fn(async (input: {
      item: {
        title: string;
      };
    }) => ({
      sourceTitle:
        input.item.title === "Major A1"
          ? "큰손이 먼저 움직인 장면"
          : input.item.title === "Major A2"
            ? "비슷한 재료, 다른 온도차"
            : input.item.title === "Major A3"
              ? "한 템포 늦게 붙는 시선"
              : input.item.title === "Indie B1"
                ? "작은 매체가 짚은 빈틈"
                : "다른 각도에서 다시 본 흐름",
      bullets: [
        "첫 번째 요약 문장을 충분한 길이로 작성했습니다.",
        "두 번째 요약 문장도 기사 사실 위주로 정리했습니다.",
        "세 번째 요약 문장에는 남은 변수를 담았습니다."
      ] as [string, string, string],
      conclusion: `${input.item.title} 관련 흐름을 계속 살펴볼 필요가 있습니다.`
    }));

    const draft = await (crawlAndDraftTodayPost as unknown as (
      topic: DraftTopic,
      fetcher: (url: string) => Promise<string>,
      nowIso: string,
      options?: {
        sourceLimit?: number;
        articleFetcher?: (url: string) => Promise<string | undefined>;
        summarizer?: (input: unknown) => Promise<unknown>;
      }
    ) => Promise<ReturnType<typeof buildTodayDraft>>)(
      "market:crypto:bitcoin",
      async () => SAMPLE_RSS_DIVERSE,
      "2026-03-03T10:00:00.000Z",
      {
        sourceLimit: 3,
        articleFetcher: async () => "원문 본문",
        summarizer: summarizer as unknown as (input: unknown) => Promise<unknown>
      }
    );

    expect(draft.sources.map((item) => item.source)).toEqual(["Major News", "Indie B", "Indie C"]);
  });

  it("TC-UX3-CRAWL-004 uses AI title generator output for draft title", async () => {
    const draftTitleGenerator = vi.fn(
      async () => "비트코인 ETF 자금 흐름과 단기 변동성 체크"
    );

    const draft = await (crawlAndDraftTodayPost as unknown as (
      topic: DraftTopic,
      fetcher: (url: string) => Promise<string>,
      nowIso: string,
      options?: {
        draftTitleGenerator?: (input: {
          topic: DraftTopic;
          date: string;
          items: {
            title: string;
            snippet?: string;
            articleText?: string;
          }[];
        }) => Promise<string>;
      }
    ) => Promise<ReturnType<typeof buildTodayDraft>>)(
      "market:crypto:bitcoin",
      async () => SAMPLE_RSS,
      "2026-03-03T10:00:00.000Z",
      { draftTitleGenerator }
    );

    expect(draftTitleGenerator).toHaveBeenCalledTimes(1);
    expect(draft.title).toBe("[2026-03-03] 비트코인 ETF 자금 흐름과 단기 변동성 체크");
  });
});
