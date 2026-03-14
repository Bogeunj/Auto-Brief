import type {
  FrontendCompliance,
  FrontendState,
  FrontendCliToolStatus,
  FrontendProviderAuthPanel
} from "./types.js";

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

  .ops-shell[data-theme="dark"] {
    --ink: #e5edf7;
    --muted: #9fb0c5;
    --panel: #111827;
    --line: #293548;
    --accent: #60a5fa;
    --bg-top: #0b1220;
    --bg-bottom: #101826;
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

  .ops-hero {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 16px;
    flex-wrap: wrap;
  }

  .ops-hero-copy {
    min-width: 0;
  }

  .cli-status-summary {
    display: flex;
    flex-direction: column;
    gap: 8px;
    align-items: flex-end;
  }

  .cli-status-pill {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 6px 10px;
    border-radius: 999px;
    border: 1px solid var(--line);
    background: rgba(255, 255, 255, 0.78);
    color: var(--ink);
    font-size: 0.82rem;
    font-weight: 600;
  }

  .status-dot {
    width: 10px;
    height: 10px;
    border-radius: 999px;
    display: inline-block;
    background: var(--fail);
    box-shadow: 0 0 0 3px rgba(196, 49, 56, 0.14);
    flex: 0 0 auto;
  }

  .status-dot.is-connected {
    background: var(--ok);
    box-shadow: 0 0 0 3px rgba(15, 138, 82, 0.14);
  }

  .ops-note {
    margin: 0 0 10px;
    color: var(--muted);
    font-size: 0.95rem;
    overflow-wrap: anywhere;
  }

  #today-draft-generator,
  #recent-drafts,
  #settings-panel {
    grid-column: 1 / -1;
  }

  .settings-tabs {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin: 8px 0 14px;
  }

  .settings-tab {
    border: 1px solid #c8d3e6;
    border-radius: 999px;
    background: #f3f7ff;
    color: #2a3d57;
    font-size: 0.85rem;
    font-weight: 600;
    padding: 6px 10px;
    cursor: pointer;
  }

  .settings-tab.is-active {
    background: var(--accent);
    color: #fff;
    border-color: var(--accent);
  }

  .settings-grid {
    display: grid;
    gap: 10px;
    grid-template-columns: 1.3fr 1fr;
  }

  .settings-card {
    border: 1px solid #d9e1ef;
    border-radius: 12px;
    background: #f9fbff;
    padding: 12px;
    min-width: 0;
  }

  .settings-card h3 {
    margin: 0 0 8px;
    font-size: 0.98rem;
  }

  .tool-status-list {
    margin: 0;
    padding-left: 0;
    list-style: none;
    display: grid;
    gap: 8px;
  }

  .tool-status-item {
    border: 1px solid #dce5f3;
    border-radius: 10px;
    padding: 8px 10px;
    background: #fff;
  }

  .tool-title {
    font-weight: 700;
  }

  .tool-title-row,
  .provider-title-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }

  .tool-meta {
    margin: 4px 0 0;
    font-size: 0.85rem;
    color: var(--muted);
    overflow-wrap: anywhere;
  }

  .form-grid {
    display: grid;
    gap: 8px;
    margin-bottom: 12px;
  }

  .two-col-grid {
    display: grid;
    gap: 12px;
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .inline-row {
    display: grid;
    gap: 8px;
    grid-template-columns: repeat(2, minmax(0, max-content));
    justify-content: start;
  }

  .topic-column,
  .settings-section {
    border: 1px solid #d9e1ef;
    border-radius: 12px;
    background: #fff;
    padding: 12px;
  }

  .topic-column.is-selected,
  .settings-card.is-selected,
  .tool-status-item.is-selected {
    border-color: var(--accent);
    box-shadow: 0 0 0 2px rgba(15, 96, 232, 0.15);
    background: rgba(15, 96, 232, 0.06);
  }

  .provider-grid {
    display: grid;
    gap: 10px;
  }

  .tool-status-item {
    cursor: pointer;
  }

  .provider-layout {
    display: grid;
    gap: 12px;
    grid-template-columns: minmax(220px, 260px) minmax(0, 1fr);
  }

  .topic-column h3,
  .settings-section h3 {
    margin: 0 0 8px;
    font-size: 0.96rem;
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
    justify-self: start;
    width: auto;
    max-width: 100%;
  }

  .briefing-grid {
    display: grid;
    gap: 12px;
    margin-top: 10px;
  }

  .briefing-controls {
    border: 1px solid #d9e1ef;
    border-radius: 12px;
    background: #f9fbff;
    padding: 12px;
    margin-bottom: 12px;
  }

  .briefing-controls h3 {
    margin: 0 0 8px;
    font-size: 0.98rem;
  }

  .briefing-current {
    margin: 6px 0 0;
    color: var(--muted);
    font-size: 0.88rem;
  }

  .draft-progress {
    margin: 12px 0 18px;
    padding: 12px;
    border: 1px solid #d7e0ee;
    border-radius: 12px;
    background: #f7fbff;
  }

  .draft-progress.is-completed .draft-spinner,
  .draft-progress.is-failed .draft-spinner {
    animation: none;
    border-top-color: #9fb0c8;
    opacity: 0.55;
  }

  .draft-progress-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
  }

  .draft-progress-title {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font-weight: 700;
  }

  .draft-spinner {
    width: 16px;
    height: 16px;
    border-radius: 999px;
    border: 2px solid #c9d6e8;
    border-top-color: var(--accent);
    animation: draft-spin 0.9s linear infinite;
  }

  .draft-progress-time,
  .draft-progress-meta {
    color: var(--muted);
    font-size: 0.9rem;
  }

  .draft-progress-bar {
    margin-top: 10px;
    height: 10px;
    border-radius: 999px;
    background: #dde6f2;
    overflow: hidden;
  }

  .draft-progress-fill {
    height: 100%;
    width: 0%;
    background: linear-gradient(90deg, var(--accent), #4f8ff7);
    transition: width 0.3s ease;
  }

  @keyframes draft-spin {
    from { transform: rotate(0deg); }
    to { transform: rotate(360deg); }
  }

  .settings-section[hidden] {
    display: none;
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

  .briefing-heading-line {
    margin: 0;
  }

  .briefing-subtitle {
    margin: 0 0 12px;
  }

  .briefing-header-spacer {
    height: 12px;
  }

  .briefing-card ul {
    margin: 0;
    padding-left: 20px;
  }

  .briefing-tags {
    margin-top: 18px;
    padding-top: 14px;
    border-top: 1px dashed #cfd8e6;
    color: var(--muted);
    line-height: 1.8;
    word-break: break-word;
  }

  .briefing-toolbar {
    display: flex;
    justify-content: flex-end;
    margin: 0 0 8px;
  }

  .briefing-copy-button {
    border: 1px solid #c8d6ea;
    border-radius: 999px;
    background: #fff;
    color: #24405f;
    padding: 8px 14px;
    font: inherit;
    font-size: 0.9rem;
    font-weight: 700;
    cursor: pointer;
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

    .settings-grid {
      grid-template-columns: 1fr;
    }

    .two-col-grid,
    .inline-row {
      grid-template-columns: 1fr;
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

function escapeHtml(value: unknown): string {
  const text = typeof value === "string" ? value : value == null ? "" : String(value);
  return text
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

const formatKoreanDate = (isoLike: string): string => {
  const parsed = new Date(isoLike);
  if (Number.isNaN(parsed.getTime())) {
    return isoLike;
  }

  return `${parsed.getFullYear()}년 ${parsed.getMonth() + 1}월 ${parsed.getDate()}일`;
};

const renderDraftHeading = (title: string, topicLabel: string, createdAt: string): string => {
  const cleanTitle = title.replace(/^\[[^\]]+\]\s*/, "").trim() || title;
  return `<h3 class="briefing-heading-line">[${escapeHtml(formatKoreanDate(createdAt))}] ${escapeHtml(
    topicLabel
  )} 소식</h3><h3 class="briefing-subtitle">오늘의 한줄 평 : ${escapeHtml(cleanTitle)}</h3><div class="briefing-header-spacer" aria-hidden="true"></div>`;
};

const renderTodayDraft = (state: FrontendState): string => {
  if (!state.todayDraft) {
    return "<p class=\"briefing-empty\">아직 생성된 오늘의 게시물 초안이 없습니다.</p>";
  }

  const entries = state.todayDraft.entries;
  if (entries.length === 0) {
    return `
      <div class="briefing-toolbar"><button id="copy-full-briefing" class="briefing-copy-button" type="button">브리핑 내용 전체 복사하기</button></div>
      <div id="today-draft-copy-root">
        ${renderDraftHeading(state.todayDraft.title, state.todayDraft.topicLabel, state.todayDraft.createdAt)}
        <p class="briefing-empty">수집된 출처가 부족하여 상세 브리핑 항목이 없습니다.</p>
      </div>
    `;
  }

  return `
    <div class="briefing-toolbar"><button id="copy-full-briefing" class="briefing-copy-button" type="button">브리핑 내용 전체 복사하기</button></div>
    <div id="today-draft-copy-root">
      ${renderDraftHeading(state.todayDraft.title, state.todayDraft.topicLabel, state.todayDraft.createdAt)}
      <section class="briefing-grid">
        ${entries
          .map(
            (entry, index) => `
              <article class="briefing-card">
                <h3>${index + 1}. <a class="briefing-link" href="${escapeHtml(
                  entry.sourceUrl
                )}" target="_blank" rel="noreferrer">[${escapeHtml(entry.sourceName)}] ${escapeHtml(entry.sourceTitle)}</a></h3>
                <ul>
                  <li>${escapeHtml(entry.bullets[0] ?? "요약 항목 없음")}</li>
                  <li>${escapeHtml(entry.bullets[1] ?? "요약 항목 없음")}</li>
                  <li>${escapeHtml(entry.bullets[2] ?? "요약 항목 없음")}</li>
                </ul>
                <p class="briefing-conclusion">결론: ${escapeHtml(entry.conclusion)}</p>
              </article>
            `
          )
          .join("")}
      </section>
      ${state.todayDraft.tags && state.todayDraft.tags.length > 0 ? `<p class="briefing-tags">${state.todayDraft.tags
        .slice(0, 50)
        .map((tag) => `#${escapeHtml(tag)}`)
        .join(" ")}</p>` : ""}
    </div>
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

const renderModelOptions = (state: FrontendState): string =>
  state.settings.briefingModelOptions
    .map(
      (option) =>
        `<option value="${escapeHtml(option.key)}" ${
          option.key === state.settings.activeBriefingModelKey ? "selected" : ""
        } ${option.connected ? "" : "disabled"}>${escapeHtml(
          option.connected ? option.label : `${option.label} (${option.disabledReason ?? "선택 불가"})`
        )}</option>`
    )
    .join("");

const renderProviderModelOptions = (state: FrontendState, provider: "codex" | "gemini"): string =>
  (() => {
    const filtered = state.settings.briefingModelOptions.filter((option) => option.provider === provider);
    if (filtered.length === 0) {
      return `<option value="">모델 없음</option>`;
    }

    return filtered
      .map(
        (option) =>
          `<option value="${escapeHtml(option.model)}" ${
            (provider === "codex" ? state.settings.codexModel : state.settings.geminiModel) === option.model
              ? "selected"
              : ""
          }>${escapeHtml(option.model)}</option>`
      )
      .join("");
  })();

const renderSourceLimitOptions = (state: FrontendState): string =>
  [5, 10, 15, 20]
    .map(
      (count) =>
        `<option value="${count}" ${count === state.settings.sourceLimit ? "selected" : ""}>${count}개</option>`
      )
    .join("");

const isCliToolConnected = (tool: FrontendCliToolStatus): boolean => tool.authStatus === "연결됨" || tool.authStatus === "인증됨";

const renderCliSummaryPill = (tool: FrontendCliToolStatus): string =>
  `<span class="cli-status-pill" data-cli-summary="${escapeHtml(tool.provider)}"><span class="status-dot ${
    isCliToolConnected(tool) ? "is-connected" : ""
  }" data-cli-summary-dot="${escapeHtml(tool.provider)}"></span><span data-cli-summary-label="${escapeHtml(tool.provider)}">${escapeHtml(
    tool.name
  )}</span></span>`;

const renderCliToolCard = (tool: FrontendCliToolStatus): string =>
  `<button type="button" class="tool-status-item" data-cli-provider="${escapeHtml(tool.provider)}"><div class="tool-title-row"><div class="tool-title" data-cli-title="${escapeHtml(
    tool.provider
  )}">${escapeHtml(tool.name)}</div><span class="status-dot ${isCliToolConnected(tool) ? "is-connected" : ""}" data-cli-card-dot="${escapeHtml(
    tool.provider
  )}"></span></div><p class="tool-meta" data-cli-meta="${escapeHtml(tool.provider)}">${escapeHtml(tool.version)} · ${escapeHtml(
    tool.installStatus
  )} · ${escapeHtml(tool.authStatus)}</p><p class="tool-meta" data-cli-model="${escapeHtml(tool.provider)}">모델: ${escapeHtml(
    tool.modelStatus
  )}</p></button>`;

const findCliTool = (
  state: FrontendState,
  provider: FrontendCliToolStatus["provider"]
): FrontendCliToolStatus | undefined => state.settings.cliTools.find((tool) => tool.provider === provider);

const renderProviderStatus = (tool: FrontendCliToolStatus | undefined): string =>
  tool
    ? `<p class="tool-meta" data-provider-cli-meta="${escapeHtml(tool.provider)}">버전: ${escapeHtml(tool.version)} · 설치: ${escapeHtml(tool.installStatus)} · CLI 인증: ${escapeHtml(
        tool.authStatus
      )}</p><p class="tool-meta" data-provider-cli-model="${escapeHtml(tool.provider)}">모델 상태: ${escapeHtml(tool.modelStatus)}</p>`
    : `<p class="tool-meta">도구 상태를 아직 불러오지 못했습니다.</p>`;

const renderAuthModelOptions = (panel: FrontendProviderAuthPanel, state: FrontendState): string => {
  if (panel.provider === "codex" || panel.provider === "gemini") {
    return renderProviderModelOptions(state, panel.provider);
  }

  return ["claude-sonnet-4-5", "claude-opus-4-1"]
    .map(
      (model) =>
        `<option value="${escapeHtml(model)}" ${panel.model === model ? "selected" : ""}>${escapeHtml(model)}</option>`
    )
    .join("");
};

const renderProviderAuthPanel = (state: FrontendState, panel: FrontendProviderAuthPanel): string => {
  const tool = findCliTool(state, panel.provider);
  const toolConnected = tool ? isCliToolConnected(tool) : false;
  const supportsDualLogin = panel.provider === "codex";
  const actionBase = `/settings/${panel.provider}`;
  const selectedModel = panel.model ?? "";
  const loginStartControls = supportsDualLogin
    ? `<div class="inline-row"><button type="submit" name="mode" value="browser">ChatGPT 로그인 시작</button><button type="submit" name="mode" value="device">디바이스 코드 로그인</button></div>`
    : `<button type="submit" name="mode" value="browser">로그인 시작</button>`;

  return `<section class="settings-card" data-cli-panel="${escapeHtml(panel.provider)}" ${
    panel.provider === "codex" ? "" : "hidden"
  }>
        <div class="provider-title-row"><h3>${escapeHtml(panel.title)}</h3><span class="status-dot ${
          toolConnected ? "is-connected" : ""
        }" data-provider-dot="${escapeHtml(panel.provider)}"></span></div>
        <p class="ops-note">${escapeHtml(panel.description)}</p>
        ${renderProviderStatus(tool)}
        <form method="post" action="${escapeHtml(actionBase)}/login/start" class="form-grid" data-return-anchor="#settings-panel">
          <label for="${escapeHtml(panel.provider)}-model">지원 모델</label>
          <select id="${escapeHtml(panel.provider)}-model" name="model">${renderAuthModelOptions(panel, state)}</select>
          ${loginStartControls}
        </form>
        ${panel.loginActive ? `<form method="post" action="${escapeHtml(actionBase)}/login/cancel" class="form-grid" data-return-anchor="#settings-panel"><button type="submit">로그인 대기 취소</button></form>` : ""}
        ${panel.loginActive ? `<p class="tool-meta">현재 로그인 대기 중입니다. 인증이 완료되면 연결 상태를 다시 확인합니다.</p>` : ""}
        ${panel.loginUrl ? `<p class="tool-meta">로그인 링크: <a class="briefing-link" href="${escapeHtml(panel.loginUrl)}" target="_blank" rel="noreferrer">${escapeHtml(panel.loginUrl)}</a></p>` : ""}
        ${panel.deviceCode ? `<p class="tool-meta">일회용 코드: ${escapeHtml(panel.deviceCode)}</p>` : ""}
        ${panel.loginMessage ? `<p class="tool-meta">안내: ${escapeHtml(panel.loginMessage)}</p>` : ""}
        <form method="post" action="${escapeHtml(actionBase)}/disconnect" class="form-grid" data-return-anchor="#settings-panel">
          <button type="submit">연결 해제</button>
        </form>
        <p class="tool-meta" data-provider-app-state="${escapeHtml(panel.provider)}">앱 연결 상태: ${panel.connected ? "연결됨" : "미연결"}</p>
        <p class="tool-meta" data-provider-model="${escapeHtml(panel.provider)}">모델: ${escapeHtml(panel.model ?? "모델 목록 없음")}</p>
        <p class="tool-meta">추가 설정: 로그인 성공 시 현재 선택 모델로 자동 연결되며, 연결 해제 후에는 앱 저장 설정도 함께 정리됩니다.</p>
      </section>`;
};

const renderPipelineStatus = (state: FrontendState): string => `
  <ul class="status-list">
    <li><span class="status-key">draft</span> (${state.pipelineCounts.draft}) - 오늘의 게시물 생성 직후 등록되는 검수 대기 문서</li>
    <li><span class="status-key">scheduled</span> (${state.pipelineCounts.scheduled}) - schedule API(/api/posts/:postId/schedule) 실행 후 예약 시각을 기다리는 문서</li>
    <li><span class="status-key">published</span> (${state.pipelineCounts.published}) - publish API(/api/posts/:postId/publish)가 실행되어 실제 발행된 문서</li>
    <li><span class="status-key">blocked</span> (${state.pipelineCounts.blocked}) - 컴플라이언스 실패 또는 테이크다운 요청으로 임시 제한된 문서</li>
    <li><span class="status-key">removed</span> (${state.pipelineCounts.removed}) - 테이크다운 removed 상태가 확정되어 제외된 문서</li>
  </ul>
`;

const usesPresetSourceLimit = (value: number): boolean => [5, 10, 15, 20].includes(value);

const renderSettingsPanel = (state: FrontendState): string => `
  <article class="ops-panel" id="settings-panel">
    <h2>⚙️ 설정</h2>
    <div class="settings-tabs">
      <button type="button" class="settings-tab is-active" data-settings-tab="general">일반 설정</button>
      <button type="button" class="settings-tab" data-settings-tab="cli">CLI 도구</button>
      <button type="button" class="settings-tab" data-settings-tab="oauth">OAuth 인증</button>
      <button type="button" class="settings-tab" data-settings-tab="channel">채널 메시지</button>
    </div>
    <p class="ops-note">CLI 도구 상태를 확인하고 계정을 연결하면 브리핑 원문 AI 요약에 바로 반영됩니다.</p>

    <section class="settings-section" data-settings-panel="general">
      <h3>일반 설정</h3>
      <p class="ops-note">현재 브리핑에는 ${escapeHtml(
        state.settings.activeBriefingModelLabel ?? "연결된 모델 없음"
      )} 모델이 사용되며 기사 수는 ${escapeHtml(String(state.settings.sourceLimit))}개로 저장되어 있습니다.</p>
      <form method="post" action="/settings/ui" class="form-grid" data-return-anchor="#settings-panel">
        <label for="theme-mode">색 모드</label>
        <select id="theme-mode" name="themeMode">
          <option value="light" ${state.settings.themeMode === "light" ? "selected" : ""}>일반 모드</option>
          <option value="dark" ${state.settings.themeMode === "dark" ? "selected" : ""}>다크모드</option>
        </select>
        <button type="submit">화면 설정 저장</button>
      </form>
    </section>

    <section class="settings-section" data-settings-panel="cli" hidden>
      <div class="provider-layout">
      <section class="settings-card provider-grid">
        <h3>CLI 제공사</h3>
        <form method="post" action="/settings/tools/refresh" class="form-grid" data-return-anchor="#settings-panel">
          <button type="submit">🔄 새로고침</button>
        </form>
        <div class="tool-status-list">${state.settings.cliTools.map(renderCliToolCard).join("")}</div>
      </section>

      ${state.settings.providerAuthPanels.map((panel) => renderProviderAuthPanel(state, panel)).join("")}

      <section class="settings-card" data-cli-panel="opencode" hidden>
        <h3>OpenCode</h3>
        <p class="ops-note">OpenCode는 작업 에이전트로 사용 중이며 브리핑 모델 선택 대상은 아닙니다.</p>
      </section>
      </div>
    </section>

    <section class="settings-section" data-settings-panel="oauth" hidden>
      <h3>OAuth 인증</h3>
      <p class="ops-note">Gemini CLI처럼 브라우저 로그인 기반 도구는 실제 CLI 점검 성공 시에만 연결됨으로 표시됩니다.</p>
    </section>

    <section class="settings-section" data-settings-panel="channel" hidden>
      <h3>채널 메시지</h3>
      ${state.channelLogs.length > 0 ? `<ul class="simple-list">${state.channelLogs
        .map((entry) => `<li>${escapeHtml(entry)}</li>`)
        .join("")}</ul>` : `<p class="ops-note">아직 채널 로그가 없습니다.</p>`}
    </section>
  </article>
`;

const scrollRestoreScript = `
  <script>
    (() => {
      const yKey = 'ops-scroll-y';
      const anchorKey = 'ops-scroll-anchor';

      const readStorage = (key) => {
        try {
          return window.sessionStorage.getItem(key);
        } catch {
          return null;
        }
      };

      const removeStorage = (key) => {
        try {
          window.sessionStorage.removeItem(key);
        } catch {}
      };

      const scrollToY = (parsedY) => {
        window.scrollTo(0, parsedY);
        window.requestAnimationFrame(() => {
          window.scrollTo(0, parsedY);
        });
      };

      const restore = () => {
        const rawY = readStorage(yKey);
        const anchor = readStorage(anchorKey);

        const restoreByAnchor = () => {
          if (!anchor) {
            return;
          }

          const target = document.querySelector(anchor);
          if (target) {
            target.scrollIntoView({ block: 'start' });
          }
        };

        if (rawY) {
          const parsedY = Number(rawY);
          if (!Number.isNaN(parsedY)) {
            scrollToY(parsedY);
          } else {
            restoreByAnchor();
          }
        } else {
          restoreByAnchor();
        }

        removeStorage(anchorKey);
        removeStorage(yKey);
      };

      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', restore, { once: true });
      } else {
        restore();
      }

      document.querySelectorAll('form').forEach((form) => {
        form.addEventListener('submit', () => {
          try {
            window.sessionStorage.setItem('ops-scroll-y', String(window.scrollY));
          } catch {}

          const returnAnchor = form.getAttribute('data-return-anchor');
          if (returnAnchor) {
            try {
              window.sessionStorage.setItem('ops-scroll-anchor', returnAnchor);
            } catch {}
          } else {
            removeStorage(anchorKey);
          }
        });
      });

      const presetSelect = document.getElementById('briefing-source-limit-preset');
      const sourceInput = document.getElementById('briefing-source-limit');
      if (presetSelect && sourceInput) {
        presetSelect.addEventListener('change', () => {
          sourceInput.value = presetSelect.value;
        });
        sourceInput.addEventListener('input', () => {
          const matched = Array.from(presetSelect.options).find((option) => option.value === sourceInput.value);
          if (matched) {
            presetSelect.value = sourceInput.value;
          }
        });
      }

      const presetSourceColumn = document.querySelector('[data-source-limit-mode="preset"]');
      const customSourceColumn = document.querySelector('[data-source-limit-mode="custom"]');
      const updateSourceMode = (mode) => {
        if (presetSourceColumn && customSourceColumn) {
          presetSourceColumn.classList.toggle('is-selected', mode === 'preset');
          customSourceColumn.classList.toggle('is-selected', mode === 'custom');
        }
      };
      presetSourceColumn?.addEventListener('click', () => updateSourceMode('preset'));
      customSourceColumn?.addEventListener('click', () => updateSourceMode('custom'));
      presetSelect?.addEventListener('focus', () => updateSourceMode('preset'));
      sourceInput?.addEventListener('focus', () => updateSourceMode('custom'));

      const presetTopicColumn = document.querySelector('[data-topic-mode="preset"]');
      const customTopicColumn = document.querySelector('[data-topic-mode="custom"]');
      const presetTopicSelect = document.getElementById('today-topic');
      const customTopicInput = document.getElementById('today-custom-topic');
      const topicModeInput = document.getElementById('today-topic-mode');
      let currentTopicMode = customTopicInput && customTopicInput.value.trim() ? 'custom' : 'preset';
      const updateTopicMode = (mode) => {
        currentTopicMode = mode;
        if (topicModeInput) {
          topicModeInput.value = mode;
        }
        if (presetTopicColumn && customTopicColumn) {
          presetTopicColumn.classList.toggle('is-selected', mode === 'preset');
          customTopicColumn.classList.toggle('is-selected', mode === 'custom');
        }
      };
      presetTopicColumn?.addEventListener('click', () => updateTopicMode('preset'));
      customTopicColumn?.addEventListener('click', () => updateTopicMode('custom'));
      presetTopicSelect?.addEventListener('focus', () => updateTopicMode('preset'));
      presetTopicSelect?.addEventListener('change', () => updateTopicMode('preset'));
      customTopicInput?.addEventListener('input', () => updateTopicMode(customTopicInput.value.trim() ? 'custom' : 'preset'));

      const todayDraftForm = document.getElementById('today-draft-form');
      const startTopicCrawlButton = document.getElementById('start-topic-crawl');
      const draftProgressPanel = document.getElementById('today-draft-progress');
      const draftProgressPhase = document.getElementById('draft-progress-phase');
      const draftProgressTime = document.getElementById('draft-progress-time');
      const draftProgressFill = document.getElementById('draft-progress-fill');
      const draftProgressMessage = document.getElementById('draft-progress-message');
      const draftProgressDetail = document.getElementById('draft-progress-detail');
      const copyBriefingButton = document.getElementById('copy-full-briefing');
      const copyBriefingRoot = document.getElementById('today-draft-copy-root');
      let draftJobPoller = null;
      let draftElapsedTimer = null;
      let draftJobStartedAt = null;
      let cliStatusRequestInFlight = false;
      const draftPhaseLabels = {
        queued: '브리핑 생성 대기 중...',
        loading_settings: '생성 조건을 불러오는 중...',
        fetching_rss: '관련 기사 RSS를 수집하는 중...',
        parsing_rss: '기사 후보를 정리하는 중...',
        fetching_articles: '기사 원문을 모으는 중...',
        summarizing: 'AI가 기사별 브리핑을 쓰는 중...',
        selecting_entries: '최종 기사 후보를 고르는 중...',
        generating_title: '메인 브리핑 제목을 다듬는 중...',
        persisting: '브리핑 결과를 저장하는 중...',
        completed: '브리핑 생성 완료',
        failed: '브리핑 생성 실패'
      };

      const formatElapsed = (elapsedMs) => {
        const totalSeconds = Math.max(0, Math.floor(elapsedMs / 1000));
        const minutes = Math.floor(totalSeconds / 60);
        const seconds = totalSeconds % 60;
        return minutes > 0 ? (String(minutes) + '분 ' + String(seconds) + '초') : (String(seconds) + '초');
      };

      const clearDraftProgressTimers = () => {
        if (draftJobPoller) {
          window.clearInterval(draftJobPoller);
          draftJobPoller = null;
        }
        if (draftElapsedTimer) {
          window.clearInterval(draftElapsedTimer);
          draftElapsedTimer = null;
        }
      };

      const setDraftProgressVisible = (visible) => {
        if (draftProgressPanel) {
          draftProgressPanel.hidden = !visible;
        }
      };

      const setDraftProgressStatusClass = (status) => {
        if (!draftProgressPanel) {
          return;
        }
        draftProgressPanel.classList.remove('is-running', 'is-completed', 'is-failed');
        draftProgressPanel.classList.add(status === 'completed' ? 'is-completed' : status === 'failed' ? 'is-failed' : 'is-running');
      };

      const setDraftProgressState = (job) => {
        if (!job) {
          return;
        }
        setDraftProgressVisible(true);
        setDraftProgressStatusClass(job.status);
        draftJobStartedAt = job.startedAt || draftJobStartedAt;
        if (draftProgressPhase) {
          draftProgressPhase.textContent = draftPhaseLabels[job.phase] || '브리핑 생성 중...';
        }
        if (draftProgressFill) {
          draftProgressFill.style.width = String(Math.max(0, Math.min(100, job.percent || 0))) + '%';
        }
        if (draftProgressMessage) {
          draftProgressMessage.textContent = job.message || '브리핑 생성 상태를 불러오는 중입니다.';
        }
        if (draftProgressDetail) {
          const counters = typeof job.completed === 'number' && typeof job.total === 'number'
            ? (String(job.completed) + '/' + String(job.total) + (typeof job.succeeded === 'number' ? (' · 성공 ' + String(job.succeeded)) : ''))
            : (String(job.percent || 0) + '% 완료');
          draftProgressDetail.textContent = counters;
        }
        if (draftProgressTime && draftJobStartedAt) {
          draftProgressTime.textContent = formatElapsed(job.elapsedMs || (Date.now() - new Date(draftJobStartedAt).getTime()));
        }
      };

      const pollDraftJob = (jobId) => {
        clearDraftProgressTimers();
        const tick = async () => {
          try {
            const response = await window.fetch('/api/today-draft/jobs/' + jobId);
            if (!response.ok) {
              throw new Error('브리핑 진행 상태를 불러오지 못했습니다.');
            }
            const job = await response.json();
            setDraftProgressState(job);
            if (job.status === 'completed') {
              clearDraftProgressTimers();
              if (startTopicCrawlButton) {
                startTopicCrawlButton.disabled = false;
              }
              if (draftProgressDetail) {
                draftProgressDetail.textContent = '완료까지 ' + formatElapsed(job.elapsedMs || 0) + ' 걸렸습니다.';
              }
              window.setTimeout(() => {
                try {
                  window.sessionStorage.setItem('ops-scroll-anchor', '#today-draft-generator');
                } catch {}
                window.location.reload();
              }, 700);
            } else if (job.status === 'failed') {
              clearDraftProgressTimers();
              if (draftProgressPhase) {
                draftProgressPhase.textContent = '브리핑 생성 실패';
              }
              if (draftProgressMessage) {
                draftProgressMessage.textContent = job.error || job.message || '브리핑 생성에 실패했습니다.';
              }
              if (startTopicCrawlButton) {
                startTopicCrawlButton.disabled = false;
              }
            }
          } catch (error) {
            clearDraftProgressTimers();
            if (draftProgressPhase) {
              draftProgressPhase.textContent = '브리핑 생성 실패';
            }
            if (draftProgressMessage) {
              draftProgressMessage.textContent = error instanceof Error ? error.message : '브리핑 진행 상태를 확인하지 못했습니다.';
            }
            if (startTopicCrawlButton) {
              startTopicCrawlButton.disabled = false;
            }
          }
        };

        tick();
        draftJobPoller = window.setInterval(tick, 1000);
        draftElapsedTimer = window.setInterval(() => {
          if (draftProgressTime && draftJobStartedAt) {
            draftProgressTime.textContent = formatElapsed(Date.now() - new Date(draftJobStartedAt).getTime());
          }
        }, 1000);
      };

      todayDraftForm?.addEventListener('submit', async (event) => {
        if (!window.fetch) {
          return;
        }
        event.preventDefault();
        const form = event.currentTarget;
        const formData = new window.FormData(form);
        const rawPayload = Object.fromEntries(formData.entries());
        if (startTopicCrawlButton) {
          startTopicCrawlButton.disabled = true;
        }
        setDraftProgressVisible(true);
        setDraftProgressStatusClass('running');
        if (draftProgressPhase) {
          draftProgressPhase.textContent = '브리핑 생성 준비 중...';
        }
        if (draftProgressFill) {
          draftProgressFill.style.width = '0%';
        }
        if (draftProgressMessage) {
          draftProgressMessage.textContent = '백엔드에서 생성 작업을 시작하는 중입니다.';
        }
        if (draftProgressDetail) {
          draftProgressDetail.textContent = '잠시만 기다려 주세요.';
        }
        if (draftProgressTime) {
          draftProgressTime.textContent = '0초';
        }

        try {
          const topicValue = presetTopicSelect && currentTopicMode === 'preset' ? presetTopicSelect.value : '';
          const customTopicValue = customTopicInput && currentTopicMode === 'custom' ? customTopicInput.value.trim() : '';
          const payload = {
            topic: topicValue || String(rawPayload.topic || ''),
            customTopic: customTopicValue,
            modelKey: String(rawPayload.modelKey || ''),
            sourceLimit: rawPayload.sourceLimit,
            topicMode: currentTopicMode
          };

          const response = await window.fetch('/api/today-draft/jobs', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
          });
          if (!response.ok) {
            throw new Error('브리핑 생성을 시작하지 못했습니다.');
          }
          const job = await response.json();
          setDraftProgressState(job);
          pollDraftJob(job.id);
        } catch (error) {
          clearDraftProgressTimers();
          if (draftProgressPhase) {
            draftProgressPhase.textContent = '브리핑 생성 실패';
          }
          if (draftProgressMessage) {
            draftProgressMessage.textContent = error instanceof Error ? error.message : '브리핑 생성을 시작하지 못했습니다.';
          }
          if (startTopicCrawlButton) {
            startTopicCrawlButton.disabled = false;
          }
        }
      });

      const applyCliStatusSnapshot = (snapshot) => {
        if (!snapshot || !Array.isArray(snapshot.cliTools)) {
          return;
        }

        snapshot.cliTools.forEach((tool) => {
          const provider = String(tool.provider || '');
          const cliConnected = tool.authStatus === '연결됨' || tool.authStatus === '인증됨';
          document.querySelectorAll('[data-cli-card-dot="' + provider + '"]').forEach((node) => {
            node.classList.toggle('is-connected', cliConnected);
          });
          document.querySelectorAll('[data-cli-summary-dot="' + provider + '"]').forEach((node) => {
            node.classList.toggle('is-connected', cliConnected);
          });
          document.querySelectorAll('[data-provider-dot="' + provider + '"]').forEach((node) => {
            node.classList.toggle('is-connected', cliConnected);
          });
          const cliMeta = document.querySelector('[data-cli-meta="' + provider + '"]');
          if (cliMeta) {
            cliMeta.textContent = String(tool.version) + ' · ' + String(tool.installStatus) + ' · ' + String(tool.authStatus);
          }
          const cliModel = document.querySelector('[data-cli-model="' + provider + '"]');
          if (cliModel) {
            cliModel.textContent = '모델: ' + String(tool.modelStatus);
          }
          const providerCliMeta = document.querySelector('[data-provider-cli-meta="' + provider + '"]');
          if (providerCliMeta) {
            providerCliMeta.textContent = '버전: ' + String(tool.version) + ' · 설치: ' + String(tool.installStatus) + ' · CLI 인증: ' + String(tool.authStatus);
          }
          const providerCliModel = document.querySelector('[data-provider-cli-model="' + provider + '"]');
          if (providerCliModel) {
            providerCliModel.textContent = '모델 상태: ' + String(tool.modelStatus);
          }
        });

        if (Array.isArray(snapshot.providerAuthPanels)) {
          snapshot.providerAuthPanels.forEach((panel) => {
            const provider = String(panel.provider || '');
            const appState = document.querySelector('[data-provider-app-state="' + provider + '"]');
            if (appState) {
              appState.textContent = '앱 연결 상태: ' + (panel.connected ? '연결됨' : '미연결');
            }
            const panelModel = document.querySelector('[data-provider-model="' + provider + '"]');
            if (panelModel) {
              panelModel.textContent = '모델: ' + String(panel.model || '모델 목록 없음');
            }
          });
        }
      };

      const pollCliStatus = async () => {
        if (cliStatusRequestInFlight) {
          return;
        }
        cliStatusRequestInFlight = true;
        try {
          const response = await window.fetch('/api/settings/tool-status');
          if (!response.ok) {
            return;
          }
          applyCliStatusSnapshot(await response.json());
        } catch {
        } finally {
          cliStatusRequestInFlight = false;
        }
      };

      pollCliStatus();
      window.setInterval(pollCliStatus, 7000);

      copyBriefingButton?.addEventListener('click', async () => {
        if (!copyBriefingRoot) {
          return;
        }

        const html = copyBriefingRoot.innerHTML.trim();
        const text = copyBriefingRoot.innerText.trim();
        const originalLabel = copyBriefingButton.textContent || '브리핑 내용 전체 복사하기';

        try {
          if (navigator.clipboard && navigator.clipboard.write && window.ClipboardItem) {
            await navigator.clipboard.write([
              new window.ClipboardItem({
                'text/html': new window.Blob([html], { type: 'text/html' }),
                'text/plain': new window.Blob([text], { type: 'text/plain' })
              })
            ]);
          } else if (navigator.clipboard && navigator.clipboard.writeText) {
            await navigator.clipboard.writeText(text);
          } else {
            throw new Error('이 브라우저에서는 복사 기능을 지원하지 않습니다.');
          }

          copyBriefingButton.textContent = '복사 완료!';
          window.setTimeout(() => {
            copyBriefingButton.textContent = originalLabel;
          }, 1600);
        } catch {
          copyBriefingButton.textContent = '복사 실패';
          window.setTimeout(() => {
            copyBriefingButton.textContent = originalLabel;
          }, 1600);
        }
      });

      const tabs = Array.from(document.querySelectorAll('[data-settings-tab]'));
      const panels = Array.from(document.querySelectorAll('[data-settings-panel]'));
      const activateSettingsTab = (targetKey) => {
        tabs.forEach((tab) => {
          tab.classList.toggle('is-active', tab.getAttribute('data-settings-tab') === targetKey);
        });
        panels.forEach((panel) => {
          panel.hidden = panel.getAttribute('data-settings-panel') !== targetKey;
        });
      };

      tabs.forEach((tab) => {
        tab.addEventListener('click', () => {
          const targetKey = tab.getAttribute('data-settings-tab');
          if (targetKey) {
            activateSettingsTab(targetKey);
          }
        });
      });

      const cliButtons = Array.from(document.querySelectorAll('[data-cli-provider]'));
      const cliPanels = Array.from(document.querySelectorAll('[data-cli-panel]'));
      const activateCliProvider = (provider) => {
        cliButtons.forEach((button, index) => {
          const matches = button.getAttribute('data-cli-provider') === provider;
          button.classList.toggle('is-selected', matches);
          if (index === 0 && !provider) {
            button.classList.add('is-selected');
          }
        });
        cliPanels.forEach((panel, index) => {
          const matches = panel.getAttribute('data-cli-panel') === provider;
          panel.hidden = provider ? !matches : index !== 0;
        });
      };
      activateCliProvider('codex');
      cliButtons.forEach((button) => {
        button.addEventListener('click', () => activateCliProvider(button.getAttribute('data-cli-provider')));
      });

      const shell = document.querySelector('.ops-shell');
      const providerLoginRefresh = shell?.getAttribute('data-provider-login-refresh') === 'true';
      if (providerLoginRefresh) {
        window.setTimeout(() => {
          window.location.reload();
        }, 4000);
      }
    })();
  </script>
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
  channelLogs: [],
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
  selectedTopic: "world:middle-east",
  settings: {
    codexConnected: false,
    codexModel: "gpt-5.4",
    codexLoginUrl: undefined,
    codexDeviceCode: undefined,
    codexLoginMode: undefined,
    codexLoginMessage: undefined,
    codexLoginActive: false,
    geminiConnected: false,
    geminiModel: "gemini-2.5-flash",
    themeMode: "light",
    activeBriefingModelKey: undefined,
    activeBriefingModelLabel: undefined,
    sourceLimit: 6,
    briefingModelOptions: [
      {
        key: "codex:gpt-5.4",
        label: "Codex CLI · gpt-5.4",
        provider: "codex",
        model: "gpt-5.4",
        connected: false,
        disabledReason: "Codex CLI 로그인 필요"
      },
      {
        key: "gemini:gemini-2.5-flash",
        label: "Gemini CLI · gemini-2.5-flash",
        provider: "gemini",
        model: "gemini-2.5-flash",
        connected: false,
        disabledReason: "Gemini OAuth 미확인"
      }
    ],
    providerAuthPanels: [
      {
        provider: "codex",
        title: "Codex CLI 로그인 연결",
        description: "Codex는 로그인 완료 시 자동으로 연결됩니다. 원하는 로그인 방식만 시작하면 됩니다.",
        connected: false,
        model: "gpt-5.4",
        canDisconnect: true
      },
      {
        provider: "gemini",
        title: "Gemini CLI 로그인 연결",
        description: "Gemini는 Codex와 같은 패널 흐름으로 연결되며, 로그인 시작 시 현재 CLI 인증 세션을 점검하고 성공하면 자동으로 연결합니다.",
        connected: false,
        model: "gemini-2.5-flash",
        canDisconnect: true
      },
      {
        provider: "claude",
        title: "Claude Code 로그인 연결",
        description: "Claude도 같은 패널 구조를 사용합니다. 현재는 설치 여부와 인증 상태를 점검해 연결 가능 여부를 안내합니다.",
        connected: false,
        model: "claude-sonnet-4-5",
        canDisconnect: true
      }
    ],
    cliTools: [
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
        version: "codex-cli 0.106.0",
        installStatus: "설치됨",
        authStatus: "미연결",
        modelStatus: "모델 목록 없음"
      },
      {
        name: "Gemini CLI",
        provider: "gemini",
        version: "미설치",
        installStatus: "미설치",
        authStatus: "미설치",
        modelStatus: "모델 목록 없음"
      },
      {
        name: "OpenCode",
        provider: "opencode",
        version: "1.2.15",
        installStatus: "설치됨",
        authStatus: "인증됨",
        modelStatus: "모델 목록 없음"
      }
    ]
  }
});

export const renderDashboard = (state: FrontendState): string => `
  <style>${styles}</style>
  <main class="ops-shell" data-theme="${escapeHtml(state.settings.themeMode)}" data-provider-login-refresh="${escapeHtml(
    String(state.settings.providerAuthPanels.some((panel) => panel.loginActive))
  )}">
    <header class="ops-panel" style="grid-column:1/-1">
      <div class="ops-hero">
        <div class="ops-hero-copy">
          <h1>오늘의 브리핑 스튜디오</h1>
          <p class="ops-note">주제를 선택하고 시작을 누르면, 오늘 기사 기준으로 출처별 브리핑을 생성합니다.</p>
        </div>
        <div class="cli-status-summary">${state.settings.cliTools.map(renderCliSummaryPill).join("")}</div>
      </div>
    </header>

    <section class="ops-grid" aria-label="workspace">
      <article class="ops-panel" id="today-draft-generator">
        <h2>오늘의 게시물 생성</h2>
        <p class="ops-note">대카테고리/소주제를 선택하면 출처별 [제목] + 3줄 요약 + 결론 형식으로 작성됩니다.</p>
        <section class="briefing-controls">
          <h3>브리핑 도출 조건</h3>
          <form class="form-grid" method="post" action="/settings/briefing-preferences" data-return-anchor="#today-draft-generator">
            <label for="briefing-model">AI 모델</label>
            <select id="briefing-model" name="modelKey">${renderModelOptions(state)}</select>
            <label for="briefing-source-limit-preset">뉴스 개수</label>
            <div class="two-col-grid">
              <section class="topic-column ${usesPresetSourceLimit(state.settings.sourceLimit) ? "is-selected" : ""}" data-source-limit-mode="preset">
                <h3>선택 옵션</h3>
                <select id="briefing-source-limit-preset" name="sourceLimitPreset">
                  ${renderSourceLimitOptions(state)}
                </select>
              </section>
              <section class="topic-column ${usesPresetSourceLimit(state.settings.sourceLimit) ? "" : "is-selected"}" data-source-limit-mode="custom">
                <h3>직접 입력</h3>
                <input id="briefing-source-limit" name="sourceLimit" type="number" min="1" max="20" value="${escapeHtml(
                  String(state.settings.sourceLimit)
                )}" />
              </section>
            </div>
            <button type="submit">조건 저장</button>
          </form>
          <p class="briefing-current">현재 선택: ${escapeHtml(
            state.settings.activeBriefingModelLabel ?? "연결된 모델 없음"
          )} · 기사 ${escapeHtml(String(state.settings.sourceLimit))}개</p>
        </section>
        <form id="today-draft-form" class="form-grid" method="post" action="/today-draft" data-return-anchor="#today-draft-generator">
          <input type="hidden" name="modelKey" value="${escapeHtml(
            state.settings.activeBriefingModelKey ?? ""
          )}" />
          <input type="hidden" name="sourceLimit" value="${escapeHtml(
            String(state.settings.sourceLimit)
          )}" />
          <input type="hidden" id="today-topic-mode" name="topicMode" value="${escapeHtml(
            state.customTopicText ? "custom" : "preset"
          )}" />
          <div class="two-col-grid">
            <section class="topic-column ${state.customTopicText ? "" : "is-selected"}" data-topic-mode="preset">
              <h3>주제 선택</h3>
              <label for="today-topic">기본 주제</label>
              <select id="today-topic" name="topic">
                ${renderTopicOptions(state)}
              </select>
            </section>
            <section class="topic-column ${state.customTopicText ? "is-selected" : ""}" data-topic-mode="custom">
              <h3>직접 주제 입력</h3>
              <label for="today-custom-topic">내가 쓰는 주제</label>
              <input id="today-custom-topic" name="customTopic" placeholder="예: 반도체 공급망, 트럼프 관세, 엔비디아 실적" value="${escapeHtml(
                state.customTopicText ?? ""
              )}" />
            </section>
          </div>
          <button id="start-topic-crawl" type="submit" ${
            state.settings.activeBriefingModelKey ? "" : "disabled"
          }>시작</button>
        </form>
        <section id="today-draft-progress" class="draft-progress" hidden aria-live="polite">
          <div class="draft-progress-row">
            <div class="draft-progress-title"><span class="draft-spinner" aria-hidden="true"></span><span id="draft-progress-phase">브리핑 생성 준비 중...</span></div>
            <span id="draft-progress-time" class="draft-progress-time">0초</span>
          </div>
          <div class="draft-progress-bar" aria-hidden="true"><div id="draft-progress-fill" class="draft-progress-fill"></div></div>
          <p id="draft-progress-message" class="draft-progress-meta">잠시만요. 기사 수와 모델에 따라 몇 분 정도 걸릴 수 있습니다.</p>
          <p id="draft-progress-detail" class="draft-progress-meta"></p>
        </section>
        ${renderTodayDraft(state)}
      </article>

      <article class="ops-panel" id="compliance-panel">
        <h2>Compliance Gate</h2>
        <p class="ops-note">최근 생성한 초안 기준으로 저작권/개인정보/광고 리스크를 검사합니다.</p>
        <form method="post" action="/compliance/run-latest" class="form-grid" data-return-anchor="#compliance-panel">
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
                 )}/delete" data-return-anchor="#recent-drafts"><button class="trash-button" type="submit" aria-label="Delete briefing">🗑</button></form></div></li>`
             )
             .join("") || "<li>아직 생성된 브리핑이 없습니다.</li>"}
        </ul>
      </article>

      ${renderSettingsPanel(state)}
    </section>
  </main>
  ${scrollRestoreScript}
`;
