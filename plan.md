# Implementation Plan (TDD First)

## Steps
- [x] 1) 프로젝트 스캐폴딩 및 테스트 실행 환경 구성
- [x] 2) 백엔드 도메인/서비스 테스트 작성 (Red)
- [x] 3) 백엔드 도메인/서비스 구현 (Green)
- [x] 4) 백엔드 API 통합 테스트 작성 및 구현
- [x] 5) 프론트엔드 상태/렌더/인터랙션 테스트 작성 (Red)
- [x] 6) 프론트엔드 구현 (Green)
- [x] 7) 전체 타입체크/테스트 반복 실행 및 회귀 점검
- [x] 8) 최종 정리 및 산출물 검증

## Test Cases

### Backend Domain
- [x] TC-BE-001: Critical claim은 독립 출처 2개 이상일 때만 evidence pass
- [x] TC-BE-002: Critical claim이 같은 independenceGroup 출처 2개면 fail
- [x] TC-BE-003: Non-critical claim은 유효 출처 1개면 pass
- [x] TC-BE-004: F 등급 source는 citation 매핑 거부
- [x] TC-BE-005: Privacy gate가 이메일/전화번호 검출 시 fail
- [x] TC-BE-006: Ads gate가 shocking 키워드 검출 시 fail
- [x] TC-BE-007: 투자 추천 문구가 있을 때 고정 디스클레이머 없으면 fail
- [x] TC-BE-008: 템플릿 생성기(daily/weekly/monthly)가 필수 섹션을 생성
- [x] TC-BE-009: Internal link 추천이 허브/클러스터/데일리 bounds를 준수
- [x] TC-BE-010: Takedown 상태 전이(요청->검토->승인->삭제)만 허용

### Backend API
- [x] TC-API-001: claim evidence-status API가 부족한 독립 출처 수를 반환
- [x] TC-API-002: publish API는 evidence fail 시 409를 반환
- [x] TC-API-003: publish API는 compliance pass + schedule 존재 시 published 처리
- [x] TC-API-004: dashboard API가 posts/sources/evidence/compliance/takedown 집계를 반환

### Frontend
- [x] TC-FE-001: Source Policy 보드가 source 카드 목록을 렌더링
- [x] TC-FE-002: Pipeline 큐가 status별 카운트를 렌더링
- [x] TC-FE-003: Claim-Citation 편집기에서 미연결 claim 수를 보여줌
- [x] TC-FE-004: Compliance 패널이 fail/manual_review 항목을 구분 렌더링
- [x] TC-FE-005: Internal Link 플래너가 추천 링크 리스트를 렌더링
- [x] TC-FE-006: Schedule 보드가 예약 시각/타임존을 보여줌
- [x] TC-FE-007: 새 source 추가 폼 제출 시 목록과 통계가 즉시 갱신
- [x] TC-FE-008: compliance 실행 버튼 클릭 시 결과 배지가 갱신

## Feature: Topic Select + Start Crawl + Today Draft
- [x] F2-STEP-001: 주제 선택 UI(셀렉트)와 시작 버튼을 웹 대시보드에 배치
- [x] F2-STEP-002: 시작 버튼으로 서버에서 크롤링/초안 생성 API를 호출
- [x] F2-STEP-003: 생성된 오늘의 게시물 초안을 화면에 렌더링
- [x] F2-STEP-004: 서버 라우트에서 폼 제출 기반 플로우(비JS fallback 포함) 연결

### Feature Test Cases
- [x] TC-F2-BE-001: RSS 아이템 파싱이 제목/링크/발행일/출처를 추출
- [x] TC-F2-BE-002: 주제별 크롤링 결과로 오늘의 초안 본문 생성
- [x] TC-F2-API-001: `/api/drafts/today`가 topic 입력으로 draft JSON 반환
- [x] TC-F2-API-002: `/today-draft` 폼 제출이 루트로 리다이렉트되고 최신 초안을 상태에 반영
- [x] TC-F2-FE-001: 대시보드에 주제 선택 셀렉트와 시작 버튼 렌더링
- [x] TC-F2-FE-002: 생성된 today draft가 제목/본문/출처 링크로 렌더링

## UX Refine: User Feedback Changes
- [x] UX-STEP-001: Source Policy Board 제거 및 오늘의 게시물 생성 영역 최상단 배치
- [x] UX-STEP-002: Compliance Gate 버튼을 실제 동작(form submit + 서버 처리)하도록 연결
- [x] UX-STEP-003: 비우호적인 빈 패널 정리 및 최근 브리핑/파이프라인 중심으로 단순화
- [x] UX-STEP-004: 브리핑 본문 폰트/가독성 개선(Pretendard 계열)
- [x] UX-STEP-005: 출처별 포맷(제목 → 요약 3개 → 결론 1줄)으로 생성 규칙 변경

## UX Refine 2: Archive/Delete/Topic Expansion
- [x] UX2-STEP-001: 파일 기반 브리핑 아카이브 저장소 설계 및 TDD 케이스 추가
- [x] UX2-STEP-002: 최근 브리핑 리스트를 디렉토리 저장 데이터 기반으로 렌더링
- [x] UX2-STEP-003: 각 브리핑별 휴지통 버튼으로 실제 파일 삭제 구현
- [x] UX2-STEP-004: 주제 카테고리/소주제 대폭 확장 및 선택 상태 유지
- [x] UX2-STEP-005: 출처 제목 `[제목]` prefix + 3줄 요약 품질 개선 + 결론 문구 정리
- [x] UX2-STEP-006: 파이프라인 요약 UI를 상태 의미 중심으로 개선

### UX2 Test Cases
- [x] TC-UX2-BE-001: 브리핑 생성 시 파일이 디렉토리에 저장되고 리스트 조회 가능
- [x] TC-UX2-BE-002: 브리핑 삭제 요청 시 디렉토리 파일이 실제 삭제
- [x] TC-UX2-API-001: `/briefings/:id/delete`가 303 리다이렉트와 삭제 반영
- [x] TC-UX2-API-002: `/today-draft` 이후 최근 선택 주제가 유지되어 렌더링
- [x] TC-UX2-CRAWL-001: 출처별 요약 엔트리에 bullet 3개와 결론이 생성
- [x] TC-UX2-CRAWL-002: 결론 문구에 `보도는` 접두 문구가 포함되지 않음
- [x] TC-UX2-FE-001: 최근 브리핑 리스트 각 항목에 휴지통 버튼 폼이 표시
- [x] TC-UX2-FE-002: topic select가 카테고리별 optgroup 구조를 렌더링

## UX Refine 3: Delete Scroll + Pipeline Status + AI Summary
- [x] UX3-STEP-001: 삭제 후 최근 브리핑 섹션으로 복귀하는 리다이렉트 동작을 실패 테스트로 추가
- [x] UX3-STEP-002: 파이프라인 상태 카운트 동기화(schedule/publish/removed) 실패 테스트 추가
- [x] UX3-STEP-003: 원문 기반 AI 요약(제목/불렛/결론) 실패 테스트 추가
- [x] UX3-STEP-004: 삭제 리다이렉트/상태 동기화/상태 안내 문구 구현
- [x] UX3-STEP-005: AI 요약 파이프라인(원문 텍스트 수집 + summarizer DI + fallback) 구현
- [x] UX3-STEP-006: 타입체크/테스트 반복 실행 및 회귀 확인

### UX3 Test Cases
- [x] TC-UX3-API-001: `/briefings/:id/delete`가 `/#recent-drafts`로 리다이렉트
- [x] TC-UX3-API-002: schedule/publish/takedown removed 전이 시 루트 파이프라인 카운트가 반영
- [x] TC-UX3-CRAWL-001: summarizer가 원문(articleText)을 입력받아 제목/불렛/결론을 반영
- [x] TC-UX3-CRAWL-002: 저장되는 bullet 문자열에 `핵심 이슈:` 접두가 남지 않음
- [x] TC-UX3-CRAWL-003: summarizer 실패 시 fallback 요약으로 draft 생성이 유지됨
- [x] TC-UX3-FE-001: 파이프라인 상태 안내에 상태 유입/실행 경로 문구가 표시됨

## UX Refine 4: Scroll Stability + Settings/Codex Connection
- [x] UX4-STEP-001: 스크롤 유지 및 설정/연동 요구사항 실패 테스트 추가
- [x] UX4-STEP-002: 모든 주요 폼 리다이렉트 앵커 및 스크롤 복원 로직 구현
- [x] UX4-STEP-003: 설정 탭 UI + Codex 연결/해제 라우트 + 상태 표시 구현
- [x] UX4-STEP-004: 연결된 Codex 계정 정보를 crawler AI 요약/제목 생성 경로로 전달
- [x] UX4-STEP-005: 타입체크/테스트 반복 실행 및 회귀 확인

### UX4 Test Cases
- [x] TC-UX4-FE-001: 폼 제출 전후 스크롤 복원 스크립트가 렌더링됨
- [x] TC-UX4-FE-002: 설정 탭(일반/CLI/OAuth/API/채널)과 Codex 연결 폼이 렌더링됨
- [x] TC-UX4-API-001: `/settings/codex/connect`가 연결 상태를 저장하고 루트에 반영
- [x] TC-UX4-API-002: `/settings/codex/disconnect`가 연결 상태를 해제하고 루트에 반영
- [x] TC-UX4-API-003: 연결된 Codex 계정 정보(apiKey/model)가 today-draft crawler 호출에 전달됨
