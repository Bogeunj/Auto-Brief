import type { EvidenceStatus } from "../../shared/types.js";
import type { InMemoryStore } from "../store.js";

export const evaluateClaimEvidence = (
  store: InMemoryStore,
  claimId: string
): EvidenceStatus => {
  const claim = store.getClaim(claimId);
  if (!claim) {
    throw new Error("Claim not found");
  }

  const citations = store.listCitationsByClaim(claimId);
  const independenceGroups = new Set<string>();

  for (const citation of citations) {
    const source = store.getSource(citation.sourceId);
    if (!source || source.grade === "F") {
      continue;
    }
    independenceGroups.add(source.independenceGroup);
  }

  const requiredIndependentSources = claim.severity === "critical" ? 2 : 1;
  const foundIndependentSources = independenceGroups.size;
  const missingIndependentSources = Math.max(
    0,
    requiredIndependentSources - foundIndependentSources
  );

  return {
    claimId,
    severity: claim.severity,
    requiredIndependentSources,
    foundIndependentSources,
    missingIndependentSources,
    passes: missingIndependentSources === 0
  };
};
