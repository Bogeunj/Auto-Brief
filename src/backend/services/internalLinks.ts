import type { ContentKind, InternalLink } from "../../shared/types.js";
import type { InMemoryStore } from "../store.js";

export interface LinkBounds {
  minHub: number;
  maxHub: number;
  minCluster: number;
  maxCluster: number;
  maxDaily: number;
}

export interface InternalLinkRecommendation {
  postId: string;
  links: InternalLink[];
  counts: {
    hub: number;
    cluster: number;
    daily: number;
  };
}

export const DEFAULT_LINK_BOUNDS: LinkBounds = {
  minHub: 1,
  maxHub: 2,
  minCluster: 2,
  maxCluster: 5,
  maxDaily: 3
};

const pick = <T>(values: T[], count: number): T[] => values.slice(0, Math.max(0, count));

const normalizeBounds = (bounds: LinkBounds): LinkBounds => {
  if (bounds.minHub > bounds.maxHub || bounds.minCluster > bounds.maxCluster) {
    throw new Error("Invalid link bounds");
  }

  return bounds;
};

const toInternalLinks = (type: ContentKind, postIds: string[], store: InMemoryStore): InternalLink[] =>
  postIds
    .map((postId) => {
      const post = store.getPost(postId);
      if (!post) {
        return undefined;
      }

      return {
        targetPostId: post.id,
        targetTitle: post.title,
        type,
        anchor: `${post.title} 자세히 보기`
      } satisfies InternalLink;
    })
    .filter((entry): entry is InternalLink => entry !== undefined);

export const recommendInternalLinks = (
  store: InMemoryStore,
  postId: string,
  bounds: LinkBounds = DEFAULT_LINK_BOUNDS
): InternalLinkRecommendation => {
  const post = store.getPost(postId);
  if (!post) {
    throw new Error("Post not found");
  }

  const normalizedBounds = normalizeBounds(bounds);

  const candidates = store
    .listPosts()
    .filter((candidate) => candidate.id !== postId && candidate.topic === post.topic);

  const hubs = candidates.filter((candidate) => candidate.contentKind === "hub");
  const clusters = candidates.filter((candidate) => candidate.contentKind === "cluster");
  const dailies = candidates.filter((candidate) => candidate.contentKind === "daily");

  const hubCount = Math.min(normalizedBounds.maxHub, hubs.length);
  const clusterCount = Math.min(normalizedBounds.maxCluster, clusters.length);
  const dailyCount = Math.min(normalizedBounds.maxDaily, dailies.length);

  const selectedHubIds = pick(
    hubs.map((candidate) => candidate.id),
    Math.min(hubs.length, Math.max(normalizedBounds.minHub, hubCount))
  );
  const selectedClusterIds = pick(
    clusters.map((candidate) => candidate.id),
    Math.min(clusters.length, Math.max(normalizedBounds.minCluster, clusterCount))
  );
  const selectedDailyIds = pick(
    dailies.map((candidate) => candidate.id),
    dailyCount
  );

  const links = [
    ...toInternalLinks("hub", selectedHubIds, store),
    ...toInternalLinks("cluster", selectedClusterIds, store),
    ...toInternalLinks("daily", selectedDailyIds, store)
  ];

  store.updatePost(postId, { internalLinks: links });

  return {
    postId,
    links,
    counts: {
      hub: links.filter((link) => link.type === "hub").length,
      cluster: links.filter((link) => link.type === "cluster").length,
      daily: links.filter((link) => link.type === "daily").length
    }
  };
};
