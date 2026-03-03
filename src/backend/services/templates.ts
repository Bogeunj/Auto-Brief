import type { ContentKind, PostSection, TemplateType } from "../../shared/types.js";
import type { CreatePostInput } from "../store.js";

export interface CreateTemplateInput {
  title: string;
  topic: string;
  templateType: TemplateType;
  contentKind: ContentKind;
  body?: string;
}

const dailySections = (): PostSection[] => [
  { heading: "오늘 무슨 일?", content: "" },
  { heading: "왜 중요한가", content: "" },
  { heading: "확인된 팩트", content: "" },
  { heading: "앞으로 체크할 포인트", content: "" }
];

const weeklySections = (): PostSection[] => [
  { heading: "이번주 타임라인", content: "" },
  { heading: "핵심 이슈 3개", content: "" },
  { heading: "데이터 요약", content: "" },
  { heading: "다음주 관전 포인트", content: "" }
];

const monthlySections = (): PostSection[] => [
  { heading: "월간 결산 Top 10", content: "" },
  { heading: "인과 관계 해설", content: "" },
  { heading: "용어/배경지식", content: "" },
  { heading: "다음달 시나리오", content: "" }
];

const sectionFactory = (templateType: TemplateType): PostSection[] => {
  switch (templateType) {
    case "daily":
      return dailySections();
    case "weekly":
      return weeklySections();
    case "monthly":
      return monthlySections();
  }
};

const buildBody = (sections: PostSection[]): string =>
  sections.map((section) => `## ${section.heading}\n${section.content}`).join("\n\n");

export const createPostFromTemplate = (input: CreateTemplateInput): CreatePostInput => {
  const sections = sectionFactory(input.templateType);

  return {
    title: input.title,
    topic: input.topic,
    templateType: input.templateType,
    contentKind: input.contentKind,
    sections,
    body: input.body ?? buildBody(sections)
  };
};
