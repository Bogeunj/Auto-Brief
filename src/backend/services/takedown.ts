import { randomUUID } from "node:crypto";

import type { PostStatus, TakedownCase, TakedownState } from "../../shared/types.js";

const timestamp = (): string => new Date().toISOString();

const transitions: Record<TakedownState, TakedownState[]> = {
  requested: ["in_review"],
  in_review: ["approved", "rejected"],
  approved: ["removed"],
  rejected: [],
  removed: []
};

export const createTakedownCase = (
  postId: string,
  reason: string,
  previousStatus: PostStatus = "draft"
): TakedownCase => {
  const createdAt = timestamp();

  return {
    id: `td_${randomUUID()}`,
    postId,
    reason,
    previousStatus,
    state: "requested",
    createdAt,
    updatedAt: createdAt
  };
};

export const applyTakedownTransition = (
  takedown: TakedownCase,
  nextState: TakedownState
): TakedownCase => {
  const allowed = transitions[takedown.state];
  if (!allowed.includes(nextState)) {
    throw new Error("Invalid takedown transition");
  }

  return {
    ...takedown,
    state: nextState,
    updatedAt: timestamp()
  };
};
