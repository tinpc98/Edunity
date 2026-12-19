import type { ProgressReviewItem } from "./gradebookApi";
import type { LearnerEvaluationItem } from "./sessionEvaluationApi";

/** Sort student session evaluations with newest session first. */
export function sortStudentSessionEvaluations(items: LearnerEvaluationItem[]): LearnerEvaluationItem[] {
  return [...items].sort((a, b) => {
    const numA = a.sessionNumber ?? -1;
    const numB = b.sessionNumber ?? -1;
    if (numA !== numB) return numB - numA;
    const endA = a.sessionEndedAt ? new Date(a.sessionEndedAt).getTime() : 0;
    const endB = b.sessionEndedAt ? new Date(b.sessionEndedAt).getTime() : 0;
    if (endA !== endB) return endB - endA;
    const pubA = a.publishedAt ? new Date(a.publishedAt).getTime() : 0;
    const pubB = b.publishedAt ? new Date(b.publishedAt).getTime() : 0;
    return pubB - pubA;
  });
}

/** Only expose finalized/published reviews to students and parents (never DRAFT). */
export function getPublishedFinalReview(review: ProgressReviewItem | null | undefined): ProgressReviewItem | null {
  if (!review) return null;
  if (review.status !== "PUBLISHED" && review.status !== "REVISED") return null;
  return review;
}

export function resolveFinalRatingLabel(score: number | null | undefined): { label: string; color: string } | null {
  if (score === null || score === undefined || !Number.isFinite(score)) return null;
  if (score >= 9) return { label: "Xuất sắc", color: "green" };
  if (score >= 8) return { label: "Giỏi", color: "teal" };
  if (score >= 6.5) return { label: "Khá", color: "blue" };
  if (score >= 5) return { label: "Đạt", color: "gold" };
  return { label: "Cần cố gắng", color: "orange" };
}
