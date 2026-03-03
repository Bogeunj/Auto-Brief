import type {
  ComplianceOverall,
  ComplianceReport,
  ComplianceResult,
  Post
} from "../../shared/types.js";
import type { InMemoryStore } from "../store.js";

export const INVESTMENT_DISCLAIMER =
  "본 콘텐츠는 정보 제공 목적이며 투자 조언이 아닙니다.";

const emailRegex = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const phoneRegex = /\+?\d[\d\s().-]{7,}\d/;
const rumorRegex = /(rumor|reportedly|allegedly|카더라|익명 제보)/i;
const personRegex = /([A-Z][a-z]+\s+[A-Z][a-z]+|[가-힣]{2,4}(씨|님))/;
const shockingRegex = /(graphic violence|gore|잔혹|시신|피범벅|self-harm)/i;
const investmentActionRegex = /(buy|sell|long|short|매수|매도)/i;

const collectQuotedCharacters = (body: string): number => {
  const quoteMatches = body.match(/(["'“”])(.*?)\1/g);
  if (!quoteMatches) {
    return 0;
  }

  return quoteMatches.reduce((total, quote) => total + quote.length, 0);
};

const runCopyrightGate = (post: Post): ComplianceResult => {
  const reasons: string[] = [];
  const quotedCharacters = collectQuotedCharacters(post.body);
  const density = post.body.length > 0 ? quotedCharacters / post.body.length : 0;

  if (density > 0.35) {
    reasons.push("Quote density above 35%");
  }

  if (/원문\s*복제|full copy|mirror posting/i.test(post.body)) {
    reasons.push("Potential full-copy wording detected");
  }

  return {
    gate: "copyright",
    status: reasons.length > 0 ? "fail" : "pass",
    reasons
  };
};

const runDefamationGate = (post: Post): ComplianceResult => {
  const reasons: string[] = [];

  if (rumorRegex.test(post.body) && personRegex.test(post.body)) {
    reasons.push("Rumor language with identifiable person");
  }

  return {
    gate: "defamation",
    status: reasons.length > 0 ? "manual_review" : "pass",
    reasons
  };
};

const runPrivacyGate = (post: Post): ComplianceResult => {
  const reasons: string[] = [];

  if (emailRegex.test(post.body)) {
    reasons.push("Email detected");
  }

  if (phoneRegex.test(post.body)) {
    reasons.push("Phone number detected");
  }

  return {
    gate: "privacy",
    status: reasons.length > 0 ? "fail" : "pass",
    reasons
  };
};

const runAdsGate = (post: Post): ComplianceResult => {
  const reasons: string[] = [];

  if (shockingRegex.test(post.body)) {
    reasons.push("Shocking content detected");
  }

  return {
    gate: "platform_ads",
    status: reasons.length > 0 ? "fail" : "pass",
    reasons
  };
};

const runInvestmentGate = (post: Post): ComplianceResult => {
  const reasons: string[] = [];
  const investmentTopic = /(crypto|stocks)/i.test(post.topic);

  if (investmentTopic && investmentActionRegex.test(post.body)) {
    if (!post.body.includes(INVESTMENT_DISCLAIMER)) {
      reasons.push("Investment disclaimer missing");
    }
  }

  return {
    gate: "investment",
    status: reasons.length > 0 ? "fail" : "pass",
    reasons
  };
};

const evaluateOverall = (results: ComplianceResult[]): ComplianceOverall => {
  if (results.some((entry) => entry.status === "fail")) {
    return "fail";
  }

  if (results.some((entry) => entry.status === "manual_review")) {
    return "manual_review";
  }

  return "pass";
};

export const runComplianceChecks = (
  store: InMemoryStore,
  postId: string
): ComplianceReport => {
  const post = store.getPost(postId);
  if (!post) {
    throw new Error("Post not found");
  }

  const results: ComplianceResult[] = [
    runCopyrightGate(post),
    runDefamationGate(post),
    runPrivacyGate(post),
    runAdsGate(post),
    runInvestmentGate(post)
  ];

  const report: ComplianceReport = {
    postId,
    overall: evaluateOverall(results),
    results,
    checkedAt: new Date().toISOString()
  };

  store.setPostCompliance(postId, report);
  return report;
};
