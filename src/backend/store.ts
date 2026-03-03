import { randomUUID } from "node:crypto";

import type {
  Citation,
  Claim,
  ClaimSeverity,
  ComplianceReport,
  ContentKind,
  Post,
  PostSection,
  ScheduleMetadata,
  SourceAllowedUse,
  SourceCard,
  SourceGrade,
  TakedownCase,
  TemplateType
} from "../shared/types.js";

export interface CreateSourceInput {
  domain: string;
  url: string;
  title: string;
  grade: SourceGrade;
  independenceGroup: string;
  allowedUse?: SourceAllowedUse;
  robotsAllowed?: boolean;
  licenseNote?: string;
  riskFlags?: string[];
}

export interface CreatePostInput {
  title: string;
  topic: string;
  templateType: TemplateType;
  contentKind: ContentKind;
  sections: PostSection[];
  body: string;
}

export interface CreateClaimInput {
  text: string;
  severity: ClaimSeverity;
}

export interface CreateCitationInput {
  sourceId: string;
  url: string;
  excerpt?: string;
}

const timestamp = (): string => new Date().toISOString();

const id = (prefix: string): string => `${prefix}_${randomUUID()}`;

export class InMemoryStore {
  private readonly sources = new Map<string, SourceCard>();

  private readonly posts = new Map<string, Post>();

  private readonly claims = new Map<string, Claim>();

  private readonly citations = new Map<string, Citation>();

  private readonly takedowns = new Map<string, TakedownCase>();

  createSource(input: CreateSourceInput): SourceCard {
    const source: SourceCard = {
      id: id("src"),
      domain: input.domain,
      url: input.url,
      title: input.title,
      grade: input.grade,
      independenceGroup: input.independenceGroup,
      allowedUse: input.allowedUse ?? "summary",
      robotsAllowed: input.robotsAllowed ?? true,
      licenseNote: input.licenseNote ?? "review_required",
      riskFlags: input.riskFlags ?? [],
      createdAt: timestamp()
    };

    this.sources.set(source.id, source);
    return source;
  }

  listSources(): SourceCard[] {
    return [...this.sources.values()];
  }

  getSource(sourceId: string): SourceCard | undefined {
    return this.sources.get(sourceId);
  }

  createPost(input: CreatePostInput): Post {
    const createdAt = timestamp();
    const post: Post = {
      id: id("post"),
      title: input.title,
      topic: input.topic,
      templateType: input.templateType,
      contentKind: input.contentKind,
      sections: input.sections,
      body: input.body,
      status: "draft",
      claimIds: [],
      internalLinks: [],
      createdAt,
      updatedAt: createdAt
    };

    this.posts.set(post.id, post);
    return post;
  }

  listPosts(): Post[] {
    return [...this.posts.values()];
  }

  getPost(postId: string): Post | undefined {
    return this.posts.get(postId);
  }

  deletePost(postId: string): void {
    const post = this.posts.get(postId);
    if (!post) {
      return;
    }

    this.posts.delete(postId);

    const claimIds = [...this.claims.values()]
      .filter((claim) => claim.postId === postId)
      .map((claim) => claim.id);

    for (const claimId of claimIds) {
      this.claims.delete(claimId);
      for (const citation of [...this.citations.values()]) {
        if (citation.claimId === claimId) {
          this.citations.delete(citation.id);
        }
      }
    }
  }

  updatePost(postId: string, patch: Partial<Omit<Post, "id" | "claimIds" | "createdAt">>): Post {
    const existing = this.posts.get(postId);
    if (!existing) {
      throw new Error("Post not found");
    }

    const next: Post = {
      ...existing,
      ...patch,
      updatedAt: timestamp()
    };

    this.posts.set(postId, next);
    return next;
  }

  setPostCompliance(postId: string, compliance: ComplianceReport): Post {
    return this.updatePost(postId, { compliance });
  }

  setPostSchedule(postId: string, schedule: ScheduleMetadata): Post {
    return this.updatePost(postId, { schedule, status: "scheduled" });
  }

  createClaim(postId: string, input: CreateClaimInput): Claim {
    const post = this.posts.get(postId);
    if (!post) {
      throw new Error("Post not found");
    }

    const claim: Claim = {
      id: id("claim"),
      postId,
      text: input.text,
      severity: input.severity,
      createdAt: timestamp()
    };

    this.claims.set(claim.id, claim);
    post.claimIds.push(claim.id);
    this.posts.set(postId, { ...post, updatedAt: timestamp() });

    return claim;
  }

  listClaims(): Claim[] {
    return [...this.claims.values()];
  }

  getClaim(claimId: string): Claim | undefined {
    return this.claims.get(claimId);
  }

  listClaimsByPost(postId: string): Claim[] {
    return [...this.claims.values()].filter((claim) => claim.postId === postId);
  }

  createCitation(claimId: string, input: CreateCitationInput): Citation {
    const claim = this.claims.get(claimId);
    if (!claim) {
      throw new Error("Claim not found");
    }

    const source = this.sources.get(input.sourceId);
    if (!source) {
      throw new Error("Source not found");
    }

    if (source.grade === "F") {
      throw new Error("F-grade source cannot be used for citation");
    }

    if (!source.robotsAllowed) {
      throw new Error("robots policy blocks citation usage");
    }

    if (source.allowedUse === "link_only" && input.excerpt) {
      throw new Error("link_only source cannot store excerpt text");
    }

    const normalizedSourceDomain = source.domain
      .toLowerCase()
      .replace(/^https?:\/\//, "")
      .replace(/\/$/, "");
    const citationHost = new URL(input.url).hostname.toLowerCase();
    const hostMatch =
      citationHost === normalizedSourceDomain ||
      citationHost.endsWith(`.${normalizedSourceDomain}`);
    if (!hostMatch) {
      throw new Error("Citation URL domain does not match source domain");
    }

    const citation: Citation = {
      id: id("cite"),
      claimId,
      sourceId: input.sourceId,
      url: input.url,
      excerpt: input.excerpt,
      createdAt: timestamp()
    };

    this.citations.set(citation.id, citation);
    return citation;
  }

  listCitationsByClaim(claimId: string): Citation[] {
    return [...this.citations.values()].filter((citation) => citation.claimId === claimId);
  }

  listCitations(): Citation[] {
    return [...this.citations.values()];
  }

  saveTakedown(takedown: TakedownCase): TakedownCase {
    this.takedowns.set(takedown.id, takedown);
    return takedown;
  }

  getTakedown(takedownId: string): TakedownCase | undefined {
    return this.takedowns.get(takedownId);
  }

  listTakedowns(): TakedownCase[] {
    return [...this.takedowns.values()];
  }
}
