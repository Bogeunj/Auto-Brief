import { describe, expect, it } from "vitest";

import { createDefaultFrontendState, renderDashboard } from "../../src/frontend/dashboard.js";

describe("frontend dashboard", () => {
  it("places today-draft generator at top and removes source policy board", () => {
    const html = renderDashboard(createDefaultFrontendState());

    expect(html).toContain("오늘의 게시물 생성");
    expect(html).not.toContain("Source Policy Board");
  });

  it("renders topic select and start button", () => {
    const html = renderDashboard(createDefaultFrontendState());

    expect(html).toContain("id=\"briefing-count-preset\"");
    expect(html).toContain("id=\"briefing-count-input\"");
    expect(html).toContain("id=\"briefing-topic-slots\"");
    expect(html).toContain("data-batch-slot=\"0\"");
    expect(html).toContain("batch-topic-select");
    expect(html).toContain("batch-custom-topic");
    expect(html).toContain("id=\"start-topic-crawl\"");
    expect(html).toContain("action=\"/today-draft\"");
    expect(html).toContain("id=\"today-draft-progress\"");
    expect(html).toContain("id=\"batch-draft-jobs\"");
    expect(html).toContain("id=\"briefing-result-tabs\"");
    expect(html).toContain("id=\"briefing-result-panel\"");
    expect(html).toContain("/api/today-draft/jobs");
    expect(html).toContain("/api/settings/tool-status");
    expect(html).toContain("draft-progress-fill");
    expect(html).toContain("/api/briefings/" );
    expect(html).toContain("data-cli-summary=\"codex\"");
    expect(html).toContain("navigator.clipboard.writeText");
    expect(html).toContain("병렬 생성 시작");
  });

  it("renders briefing conditions selector for model and news count", () => {
    const html = renderDashboard(createDefaultFrontendState());

    expect(html).toContain("브리핑 도출 조건");
    expect(html).toContain("id=\"briefing-model\"");
    expect(html).toContain("id=\"briefing-source-limit\"");
    expect(html).toContain("action=\"/settings/briefing-preferences\"");
  });

  it("TC-UX2-FE-002 renders topic options with category optgroups", () => {
    const html = renderDashboard(createDefaultFrontendState());

    expect(html).toContain("<optgroup");
    expect(html).toContain("시장/금융");
    expect(html).toContain("지정학/국제");
  });

  it("renders compliance form that actually submits", () => {
    const state = createDefaultFrontendState();
    state.complianceTargetPostTitle = "[2026-03-03] 월드 데일리 브리핑";

    const html = renderDashboard(state);

    expect(html).toContain("action=\"/compliance/run-latest\"");
    expect(html).toContain("Run compliance");
    expect(html).toContain("월드 데일리 브리핑");
  });

  it("renders pipeline summary counts", () => {
    const state = createDefaultFrontendState();
    state.pipelineCounts = {
      draft: 4,
      scheduled: 1,
      published: 2,
      blocked: 0,
      removed: 0
    };

    const html = renderDashboard(state);
    expect(html).toContain("draft</span> (4)");
    expect(html).toContain("scheduled</span> (1)");
    expect(html).toContain("published</span> (2)");
  });

  it("TC-UX3-FE-001 explains how each pipeline status is entered", () => {
    const html = renderDashboard(createDefaultFrontendState());

    expect(html).toContain("schedule API");
    expect(html).toContain("publish API");
    expect(html).toContain("컴플라이언스 실패");
  });

  it("TC-UX4-FE-001 renders script to preserve scroll position on form submit", () => {
    const html = renderDashboard(createDefaultFrontendState());

    expect(html).toContain("sessionStorage.setItem('ops-scroll-y'");
    expect(html).toContain("window.scrollTo(0, parsedY)");
  });

  it("TC-UX4-FE-002 renders settings tabs and codex connect form", () => {
    const html = renderDashboard(createDefaultFrontendState());

    expect(html).toContain("⚙️ 설정");
    expect(html).toContain("일반 설정");
    expect(html).toContain("CLI 도구");
    expect(html).toContain("OAuth 인증");
    expect(html).toContain("채널 메시지");
    expect(html).toContain("action=\"/settings/codex/login/start\"");
    expect(html).toContain("ChatGPT 로그인 시작");
    expect(html).toContain("action=\"/settings/gemini/login/start\"");
    expect(html).toContain("action=\"/settings/claude/login/start\"");
  });

  it("renders recent draft list", () => {
    const state = createDefaultFrontendState();
    state.recentPosts = [
      {
        id: "p1",
        briefingId: "p1",
        title: "[2026-03-03] 월드 데일리 브리핑",
        topic: "world:middle-east",
        topicLabel: "중동 분쟁",
        categoryLabel: "지정학/국제",
        status: "draft",
        updatedAt: "2026-03-03T10:00:00.000Z"
      }
    ];

    const html = renderDashboard(state);
    expect(html).toContain("최근에 생성한 브리핑");
    expect(html).toContain("월드 데일리 브리핑");
  });

  it("TC-UX2-FE-001 renders trash button form per briefing item", () => {
    const state = createDefaultFrontendState();
    state.recentPosts = [
      {
        id: "bf_1",
        briefingId: "bf_1",
        title: "[2026-03-03] 월드 데일리 브리핑",
        topic: "world:middle-east",
        topicLabel: "중동 분쟁",
        categoryLabel: "지정학/국제",
        status: "draft",
        updatedAt: "2026-03-03T10:00:00.000Z"
      }
    ];

    const html = renderDashboard(state);
    expect(html).toContain("/briefings/bf_1/delete");
    expect(html).toContain("🗑");
  });

  it("renders compliance statuses", () => {
    const state = createDefaultFrontendState();
    state.compliance = [
      { gate: "privacy", status: "fail", reasons: ["Email detected"] },
      { gate: "defamation", status: "manual_review", reasons: ["Rumor phrasing"] }
    ];

    const html = renderDashboard(state);

    expect(html).toContain("privacy - fail");
    expect(html).toContain("defamation - manual_review");
  });

  it("renders each source briefing with 3 bullets and conclusion", () => {
    const state = createDefaultFrontendState();
    state.todayBriefingId = "bf_1";
    state.recentPosts = [
      {
        id: "bf_1",
        briefingId: "bf_1",
        title: "[2026-03-03] 월드 데일리 브리핑",
        topic: "world:middle-east",
        topicLabel: "중동 분쟁",
        categoryLabel: "지정학/국제",
        status: "draft",
        updatedAt: "2026-03-03T10:00:00.000Z"
      },
      {
        id: "bf_2",
        briefingId: "bf_2",
        title: "[2026-03-03] 비트코인 데일리 브리핑",
        topic: "market:crypto:bitcoin",
        topicLabel: "비트코인",
        categoryLabel: "시장/금융",
        status: "draft",
        updatedAt: "2026-03-03T09:00:00.000Z"
      }
    ];
    state.todayDraft = {
      topic: "world:middle-east",
      title: "[2026-03-03] 월드 데일리 브리핑",
      categoryKey: "geopolitics",
      categoryLabel: "지정학/국제",
      topicLabel: "중동 분쟁",
      tags: ["중동분쟁", "월드브리핑", "외교리스크"],
      body: "unused",
      createdAt: "2026-03-03T00:00:00.000Z",
      sources: [
        {
          title: "World headline",
          url: "https://news.example/world",
          source: "News Example",
          publishedAt: "2026-03-03T00:00:00.000Z"
        }
      ],
      entries: [
        {
          sourceTitle: "World headline",
          sourceUrl: "https://news.example/world",
          sourceName: "News Example",
          publishedAt: "2026-03-03T00:00:00.000Z",
          bullets: ["요약1", "요약2", "요약3"],
          conclusion: "결론 문장"
        }
      ]
    };

    const html = renderDashboard(state);
    expect(html).toContain("[2026년 3월 3일] 중동 분쟁 소식");
    expect(html).toContain("오늘의 한줄 평 : 월드 데일리 브리핑");
    expect(html).toContain("[News Example] World headline");
    expect(html).toContain("#중동분쟁 #월드브리핑 #외교리스크");
    expect(html).toContain("data-copy-full-briefing");
    expect(html).toContain("data-briefing-copy-root");
    expect(html).toContain("briefing-available-meta");
    expect(html).toContain("data-briefing-tab=\"bf_1\"");
    expect(html).not.toContain("data-briefing-tab=\"bf_2\"");
    expect(html).toContain("요약1");
    expect(html).toContain("요약2");
    expect(html).toContain("요약3");
    expect(html).toContain("결론: 결론 문장");
    expect(html).toContain("href=\"https://news.example/world\"");
    expect(html).not.toContain("생성 시각:");
    expect(html).not.toContain("News Example · 2026-03-03T00:00:00.000Z");
    expect(html).toContain("ops-briefing-workspace");
  });
});
