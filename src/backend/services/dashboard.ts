import type { DashboardSummary, PostStatus, SourceGrade, TakedownState } from "../../shared/types.js";
import type { InMemoryStore } from "../store.js";
import { evaluateClaimEvidence } from "./evidence.js";

const postStatuses: PostStatus[] = ["draft", "scheduled", "published", "blocked", "removed"];
const sourceGrades: SourceGrade[] = ["S", "A", "B", "F"];
const takedownStates: TakedownState[] = [
  "requested",
  "in_review",
  "approved",
  "rejected",
  "removed"
];

export const buildDashboardSummary = (store: InMemoryStore): DashboardSummary => {
  const posts = store.listPosts();
  const sources = store.listSources();
  const claims = store.listClaims();
  const takedowns = store.listTakedowns();

  const postsCount = postStatuses.reduce<Record<PostStatus, number>>(
    (acc, status) => ({ ...acc, [status]: posts.filter((post) => post.status === status).length }),
    {
      draft: 0,
      scheduled: 0,
      published: 0,
      blocked: 0,
      removed: 0
    }
  );

  const sourcesByGrade = sourceGrades.reduce<Record<SourceGrade, number>>(
    (acc, grade) => ({ ...acc, [grade]: sources.filter((source) => source.grade === grade).length }),
    {
      S: 0,
      A: 0,
      B: 0,
      F: 0
    }
  );

  const criticalClaims = claims.filter((claim) => claim.severity === "critical");
  const criticalClaimsPassing = criticalClaims.filter((claim) =>
    evaluateClaimEvidence(store, claim.id).passes
  ).length;
  const passRate =
    criticalClaims.length === 0 ? 0 : criticalClaimsPassing / Math.max(criticalClaims.length, 1);

  const compliance = posts
    .map((post) => post.compliance)
    .filter((entry): entry is NonNullable<typeof entry> => entry !== undefined)
    .reduce(
      (acc, entry) => {
        if (entry.overall === "pass") {
          acc.pass += 1;
        }
        if (entry.overall === "fail") {
          acc.fail += 1;
        }
        if (entry.overall === "manual_review") {
          acc.manual_review += 1;
        }
        return acc;
      },
      { pass: 0, fail: 0, manual_review: 0 }
    );

  const takedownCount = takedownStates.reduce(
    (acc, state) => ({
      ...acc,
      [state]: takedowns.filter((takedown) => takedown.state === state).length
    }),
    {
      requested: 0,
      in_review: 0,
      approved: 0,
      rejected: 0,
      removed: 0
    }
  );

  return {
    posts: postsCount,
    sourcesByGrade,
    evidence: {
      criticalClaims: criticalClaims.length,
      criticalClaimsPassing,
      passRate
    },
    compliance,
    takedowns: takedownCount
  };
};
