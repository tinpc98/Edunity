import { useQuery } from "@tanstack/react-query";
import {
  assignmentKeys,
  verificationAssignmentService,
} from "../../../services/verificationAssignment.service";
import type { VerificationAssignmentItem } from "../../../types/verificationAssignment";

async function fetchAllVerifierAssignments(): Promise<VerificationAssignmentItem[]> {
  const pageSize = 100;
  let page = 1;
  let all: VerificationAssignmentItem[] = [];
  let total = 0;

  do {
    const res = await verificationAssignmentService.verifierGetAssignments({
      page,
      limit: pageSize,
    });
    const batch = res.items || [];
    total = res.total ?? batch.length;
    all = all.concat(batch);
    if (batch.length < pageSize) break;
    page += 1;
  } while (all.length < total && page <= 20);

  return all;
}

/** Fetches the full scoped assignment list (org-wide for Manager, personal for Staff) for instant filtering and accurate KPIs. */
export function useAllVerifierAssignments(enabled = true) {
  return useQuery({
    queryKey: assignmentKeys.verifierList({ scope: "all" }),
    queryFn: fetchAllVerifierAssignments,
    enabled,
  });
}
