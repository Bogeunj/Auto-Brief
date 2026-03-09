import type { DraftTopic } from "../../shared/types.js";

export interface TopicOption {
  key: DraftTopic;
  label: string;
  query: string;
}

export const CUSTOM_TOPIC_PREFIX = "custom:";

export interface TopicCategory {
  key: string;
  label: string;
  topics: TopicOption[];
}

export const TOPIC_CATEGORIES: TopicCategory[] = [
  {
    key: "market",
    label: "시장/금융",
    topics: [
      { key: "market:crypto:bitcoin", label: "비트코인", query: "비트코인 가격 ETF 온체인" },
      { key: "market:crypto:ethereum", label: "이더리움", query: "이더리움 레이어2 업그레이드" },
      { key: "market:stocks:korea", label: "국내 증시", query: "코스피 코스닥 수급" },
      { key: "market:stocks:us", label: "미국 증시", query: "뉴욕증시 나스닥 S&P500" },
      { key: "market:fx", label: "환율", query: "달러 원 환율 외환" },
      { key: "market:commodity", label: "원자재", query: "국제유가 금 가격 원자재" },
      { key: "market:macro", label: "거시지표", query: "물가 금리 고용 지표" }
    ]
  },
  {
    key: "geopolitics",
    label: "지정학/국제",
    topics: [
      { key: "world:middle-east", label: "중동 분쟁", query: "중동 분쟁 휴전 외교" },
      { key: "world:ukraine", label: "우크라이나 전황", query: "우크라이나 러시아 전황" },
      { key: "world:us-china", label: "미중 관계", query: "미중 외교 통상 갈등" },
      { key: "world:asia", label: "아시아 외교", query: "동아시아 외교 안보" },
      { key: "world:energy", label: "에너지 안보", query: "에너지 안보 가스 공급" },
      { key: "world:humanitarian", label: "인도주의 이슈", query: "난민 인도주의 구호" }
    ]
  },
  {
    key: "policy",
    label: "정치/정책",
    topics: [
      { key: "policy:korea", label: "국내 정치", query: "국회 정부 정책 브리핑" },
      { key: "policy:us", label: "미국 정치", query: "백악관 의회 정책" },
      { key: "policy:election", label: "선거", query: "선거 공약 여론조사" },
      { key: "policy:regulation", label: "규제", query: "규제 입법 시행령" },
      { key: "policy:security", label: "안보 정책", query: "안보 국방 정책" },
      { key: "policy:welfare", label: "복지/노동", query: "복지 노동 정책" }
    ]
  },
  {
    key: "tech-science",
    label: "테크/사이언스",
    topics: [
      { key: "tech:ai", label: "AI", query: "생성형 AI 모델 발표" },
      { key: "tech:semiconductor", label: "반도체", query: "반도체 공급망 투자" },
      { key: "tech:mobility", label: "모빌리티", query: "전기차 자율주행" },
      { key: "science:space", label: "우주", query: "우주 발사체 탐사" },
      { key: "science:bio", label: "바이오", query: "바이오 임상 제약" },
      { key: "science:climate", label: "기후", query: "기후 위기 탄소 정책" }
    ]
  },
  {
    key: "culture",
    label: "문화/엔터",
    topics: [
      { key: "culture:kpop", label: "K-POP", query: "K-POP 앨범 투어" },
      { key: "culture:drama", label: "드라마/영화", query: "드라마 영화 흥행" },
      { key: "culture:celebrity", label: "연예 이슈", query: "연예 공식입장 활동" },
      { key: "culture:game", label: "게임/e스포츠", query: "게임 e스포츠 대회" },
      { key: "culture:sports", label: "스포츠", query: "스포츠 경기 주요 결과" },
      { key: "culture:lifestyle", label: "라이프스타일", query: "라이프스타일 트렌드" }
    ]
  }
];

const topicMap = new Map<DraftTopic, { category: TopicCategory; topic: TopicOption }>();

for (const category of TOPIC_CATEGORIES) {
  for (const topic of category.topics) {
    topicMap.set(topic.key, { category, topic });
  }
}

export const DEFAULT_TOPIC: DraftTopic = "world:middle-east";

export const isCustomTopic = (topic: string): boolean => topic.startsWith(CUSTOM_TOPIC_PREFIX);

export const encodeCustomTopic = (input: string): DraftTopic =>
  `${CUSTOM_TOPIC_PREFIX}${input.trim()}`;

export const decodeCustomTopic = (topic: string): string | undefined =>
  isCustomTopic(topic) ? topic.slice(CUSTOM_TOPIC_PREFIX.length).trim() : undefined;

export const isValidTopic = (topic: string): topic is DraftTopic => topicMap.has(topic);

export const resolveTopic = (topic: DraftTopic): { category: TopicCategory; topic: TopicOption } => {
  const customTopic = decodeCustomTopic(topic);
  if (customTopic) {
    return {
      category: {
        key: "custom",
        label: "직접 입력",
        topics: []
      },
      topic: {
        key: topic,
        label: customTopic,
        query: customTopic
      }
    };
  }

  const resolved = topicMap.get(topic);
  if (!resolved) {
    throw new Error("Unsupported topic");
  }

  return resolved;
};

export const listTopicCategories = (): TopicCategory[] => TOPIC_CATEGORIES;
