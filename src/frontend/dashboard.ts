import type { FrontendCompliance, FrontendState } from "./types.js";

const styles = `
  :root {
    --ink: #1f2a37;
    --muted: #5d6b7b;
    --panel: #ffffff;
    --line: #dbe3ef;
    --accent: #0f60e8;
    --ok: #0f8a52;
    --warn: #a86700;
    --fail: #c43138;
    --bg-top: #eff4ff;
    --bg-bottom: #f6f8fb;
    --radius: 16px;
  }

  .ops-shell {
    font-family: "Pretendard", "Noto Sans KR", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif;
    color: var(--ink);
    background: linear-gradient(170deg, var(--bg-top) 0%, var(--bg-bottom) 100%);
    min-height: 100vh;
    padding: 20px;
  }

  .ops-grid {
    display: grid;
    grid-template-columns: repeat(12, minmax(0, 1fr));
    gap: 14px;
    align-items: start;
  }

  .ops-panel {
    grid-column: span 6;
    background: var(--panel);
    border-radius: var(--radius);
    border: 1px solid var(--line);
    box-shadow: 0 8px 24px rgba(15, 26, 44, 0.07);
    padding: 16px;
    min-width: 0;
  }

  .ops-panel h2 {
    margin: 0 0 8px;
    font-size: 1.1rem;
  }

  .ops-note {
    margin: 0 0 10px;
    color: var(--muted);
    font-size: 0.95rem;
  }

  #today-draft-generator,
  #recent-drafts {
    grid-column: 1 / -1;
  }

  .form-grid {
    display: grid;
    gap: 8px;
    margin-bottom: 12px;
  }

  .form-grid label {
    font-weight: 600;
  }

  .form-grid select,
  .form-grid button,
  .form-grid input {
    min-height: 44px;
    border-radius: 10px;
    border: 1px solid #cdd6e4;
    padding: 8px 12px;
    font: inherit;
  }

  .form-grid button {
    background: var(--accent);
    color: #fff;
    border-color: var(--accent);
    cursor: pointer;
  }

  .briefing-grid {
    display: grid;
    gap: 12px;
    margin-top: 10px;
  }

  .briefing-card {
    border: 1px solid #d5deea;
    border-radius: 12px;
    background: #f9fbff;
    padding: 12px;
  }

  .briefing-card h3 {
    margin: 0 0 8px;
    font-size: 1.02rem;
    line-height: 1.4;
  }

  .briefing-card ul {
    margin: 0;
    padding-left: 20px;
  }

  .briefing-card li {
    margin-bottom: 6px;
    overflow-wrap: anywhere;
  }

  .briefing-conclusion {
    margin: 10px 0 6px;
    font-weight: 600;
    color: #27364a;
  }

  .briefing-meta,
  .briefing-empty {
    color: var(--muted);
    font-size: 0.9rem;
    margin: 0;
  }

  .briefing-link {
    color: #174fc7;
    text-decoration: none;
  }

  .briefing-link:hover {
    text-decoration: underline;
  }

  .badge-pass { color: var(--ok); }
  .badge-fail { color: var(--fail); }
  .badge-manual_review { color: var(--warn); }

  .simple-list,
  .compliance-list,
  .status-list {
    margin: 0;
    padding-left: 18px;
  }

  .simple-list li,
  .compliance-list li,
  .status-list li {
    margin-bottom: 8px;
    overflow-wrap: anywhere;
  }

  .recent-row {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 8px;
  }

  .trash-form {
    margin: 0;
  }

  .trash-button {
    border: 1px solid #ccd5e3;
    background: #ffffff;
    border-radius: 8px;
    width: 34px;
    height: 34px;
    cursor: pointer;
    font-size: 1rem;
    line-height: 1;
  }

  .status-key {
    font-weight: 600;
  }

  @media (max-width: 960px) {
    .ops-panel {
      grid-column: 1 / -1;
    }
  }

  @media (max-width: 640px) {
    .ops-shell {
      padding: 12px;
    }

    .recent-row {
      flex-direction: column;
      align-items: stretch;
    }

    .trash-button {
      width: 100%;
      height: 40px;
    }
  }
`;

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

const renderCompliance = (compliance: FrontendCompliance[]): string => {
  if (compliance.length === 0) {
    return "<p class=\"briefing-empty\">아직 컴플라이언스 검사 결과가 없습니다.</p>";
  }

  return `<ul class="compliance-list">${compliance
    .map(
      (entry) =>
        `<li class="badge-${entry.status}">${escapeHtml(entry.gate)} - ${entry.status}${
          entry.reasons.length > 0
            ? ` (${entry.reasons.map((reason) => escapeHtml(reason)).join(", ")})`
            : ""
        }</li>`
    )
    .join("")}</ul>`;
};

const renderTodayDraft = (state: FrontendState): string => {
  if (!state.todayDraft) {
    return "<p class=\"briefing-empty\">아직 생성된 오늘의 게시물 초안이 없습니다.</p>";
  }

  const entries = state.todayDraft.entries;
  if (entries.length === 0) {
    return `
      <h3>${escapeHtml(state.todayDraft.title)}</h3>
      <p class="briefing-meta">${escapeHtml(state.todayDraft.createdAt)}</p>
      <p class="briefing-empty">수집된 출처가 부족하여 상세 브리핑 항목이 없습니다.</p>
    `;
  }

  return `
    <h3>${escapeHtml(state.todayDraft.title)}</h3>
    <p class="briefing-meta">생성 시각: ${escapeHtml(state.todayDraft.createdAt)}</p>
    <section class="briefing-grid">
      ${entries
        .map(
          (entry, index) => `
            <article class="briefing-card">
              <h3>${index + 1}. [제목] ${escapeHtml(entry.sourceTitle)}</h3>
              <ul>
                <li>${escapeHtml(entry.bullets[0])}</li>
                <li>${escapeHtml(entry.bullets[1])}</li>
                <li>${escapeHtml(entry.bullets[2])}</li>
              </ul>
              <p class="briefing-conclusion">결론: ${escapeHtml(entry.conclusion)}</p>
              <p class="briefing-meta">${escapeHtml(entry.sourceName)} · ${escapeHtml(
                entry.publishedAt
              )}</p>
              <a class="briefing-link" href="${escapeHtml(entry.sourceUrl)}" target="_blank" rel="noreferrer">원문 보기</a>
            </article>
          `
        )
        .join("")}
    </section>
  `;
};

const renderTopicOptions = (state: FrontendState): string =>
  state.topicGroups
    .map(
      (group) =>
        `<optgroup label="${escapeHtml(group.categoryLabel)}">${group.topics
          .map(
            (topic) =>
              `<option value="${escapeHtml(topic.key)}" ${
                topic.key === state.selectedTopic ? "selected" : ""
              }>${escapeHtml(topic.label)}</option>`
          )
          .join("")}</optgroup>`
    )
    .join("");

const renderPipelineStatus = (state: FrontendState): string => `
  <ul class="status-list">
    <li><span class="status-key">draft</span> (${state.pipelineCounts.draft}) - 오늘의 게시물 생성 직후 등록되는 검수 대기 문서</li>
    <li><span class="status-key">scheduled</span> (${state.pipelineCounts.scheduled}) - schedule API(/api/posts/:postId/schedule) 실행 후 예약 시각을 기다리는 문서</li>
    <li><span class="status-key">published</span> (${state.pipelineCounts.published}) - publish API(/api/posts/:postId/publish)가 실행되어 실제 발행된 문서</li>
    <li><span class="status-key">blocked</span> (${state.pipelineCounts.blocked}) - 컴플라이언스 실패 또는 테이크다운 요청으로 임시 제한된 문서</li>
    <li><span class="status-key">removed</span> (${state.pipelineCounts.removed}) - 테이크다운 removed 상태가 확정되어 제외된 문서</li>
  </ul>
`;

export const createDefaultFrontendState = (): FrontendState => ({
  pipelineCounts: {
    draft: 0,
    scheduled: 0,
    published: 0,
    blocked: 0,
    removed: 0
  },
  compliance: [],
  recentPosts: [],
  topicGroups: [
    {
      categoryKey: "market",
      categoryLabel: "시장/금융",
      topics: [
        { key: "market:crypto:bitcoin", label: "비트코인" },
        { key: "market:stocks:us", label: "미국 증시" }
      ]
    },
    {
      categoryKey: "geopolitics",
      categoryLabel: "지정학/국제",
      topics: [{ key: "world:middle-east", label: "중동 분쟁" }]
    }
  ],
  selectedTopic: "world:middle-east"
});

export const renderDashboard = (state: FrontendState): string => `
  <style>${styles}</style>
  <main class="ops-shell">
    <header class="ops-panel" style="grid-column:1/-1">
      <h1>오늘의 브리핑 스튜디오</h1>
      <p class="ops-note">주제를 선택하고 시작을 누르면, 오늘 기사 기준으로 출처별 브리핑을 생성합니다.</p>
    </header>

    <section class="ops-grid" aria-label="workspace">
      <article class="ops-panel" id="today-draft-generator">
        <h2>오늘의 게시물 생성</h2>
        <p class="ops-note">대카테고리/소주제를 선택하면 출처별 [제목] + 3줄 요약 + 결론 형식으로 작성됩니다.</p>
        <form id="today-draft-form" class="form-grid" method="post" action="/today-draft">
          <label for="today-topic">주제 선택</label>
          <select id="today-topic" name="topic">
            ${renderTopicOptions(state)}
          </select>
          <button id="start-topic-crawl" type="submit">시작</button>
        </form>
        ${renderTodayDraft(state)}
      </article>

      <article class="ops-panel" id="compliance-panel">
        <h2>Compliance Gate</h2>
        <p class="ops-note">최근 생성한 초안 기준으로 저작권/개인정보/광고 리스크를 검사합니다.</p>
        <form method="post" action="/compliance/run-latest" class="form-grid">
          <input type="text" readonly value="${escapeHtml(
            state.complianceTargetPostTitle ?? "검사 대상 초안이 아직 없습니다"
          )}" />
          <button id="run-compliance" class="compliance-action" type="submit">Run compliance</button>
        </form>
        ${renderCompliance(state.compliance)}
      </article>

      <article class="ops-panel" id="pipeline-queue">
        <h2>파이프라인 상태 안내</h2>
        <p class="ops-note">상태별 의미를 함께 보여줘서 현재 단계를 바로 이해할 수 있도록 구성했습니다.</p>
        ${renderPipelineStatus(state)}
      </article>

      <article class="ops-panel" id="recent-drafts">
        <h2>최근에 생성한 브리핑 (파일 저장 기준)</h2>
        <p class="ops-note">각 항목의 휴지통 버튼을 누르면 프로젝트 디렉토리의 실제 저장 파일이 삭제됩니다.</p>
        <ul class="simple-list">
          ${state.recentPosts
            .slice(0, 20)
            .map(
              (post) =>
                `<li><div class="recent-row"><div>${escapeHtml(post.title)} · ${escapeHtml(
                  post.categoryLabel
                )}/${escapeHtml(post.topicLabel)} · ${escapeHtml(post.status)} · ${escapeHtml(
                  post.updatedAt
                )}</div><form class="trash-form" method="post" action="/briefings/${escapeHtml(
                  post.briefingId
                )}/delete"><button class="trash-button" type="submit" aria-label="Delete briefing">🗑</button></form></div></li>`
            )
            .join("") || "<li>아직 생성된 브리핑이 없습니다.</li>"}
        </ul>
      </article>
    </section>
  </main>
`;
