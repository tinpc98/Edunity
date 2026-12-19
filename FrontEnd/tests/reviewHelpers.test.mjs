import test from "node:test";
import assert from "node:assert/strict";
import {
  getPublishedFinalReview,
  resolveFinalRatingLabel,
  sortStudentSessionEvaluations,
} from "../src/features/learning/reviewHelpers.ts";

test("sortStudentSessionEvaluations sorts newest session first without mutating input", () => {
  const input = [
    { id: "1", sessionNumber: 1, sessionEndedAt: "2026-12-01T10:00:00Z", publishedAt: "2026-12-01T11:00:00Z" },
    { id: "5", sessionNumber: 5, sessionEndedAt: "2026-12-05T10:00:00Z", publishedAt: "2026-12-05T11:00:00Z" },
    { id: "3", sessionNumber: 3, sessionEndedAt: "2026-12-03T10:00:00Z", publishedAt: "2026-12-03T11:00:00Z" },
  ];
  const sorted = sortStudentSessionEvaluations(input);
  assert.deepEqual(
    sorted.map((x) => x.id),
    ["5", "3", "1"]
  );
  assert.deepEqual(
    input.map((x) => x.id),
    ["1", "5", "3"]
  );
});

test("getPublishedFinalReview returns review only when PUBLISHED or REVISED", () => {
  assert.equal(getPublishedFinalReview(null), null);
  assert.equal(getPublishedFinalReview(undefined), null);
  assert.equal(getPublishedFinalReview({ id: "r1", status: "DRAFT" }), null);

  const published = { id: "r2", status: "PUBLISHED", progressSummary: "Tốt" };
  assert.equal(getPublishedFinalReview(published), published);

  const revised = { id: "r3", status: "REVISED", progressSummary: "Cập nhật" };
  assert.equal(getPublishedFinalReview(revised), revised);
});

test("resolveFinalRatingLabel returns expected Vietnamese rating labels", () => {
  assert.equal(resolveFinalRatingLabel(null), null);
  assert.equal(resolveFinalRatingLabel(undefined), null);
  assert.equal(resolveFinalRatingLabel(Number.NaN), null);
  assert.equal(resolveFinalRatingLabel(9.2)?.label, "Xuất sắc");
  assert.equal(resolveFinalRatingLabel(8.1)?.label, "Giỏi");
  assert.equal(resolveFinalRatingLabel(7.0)?.label, "Khá");
  assert.equal(resolveFinalRatingLabel(5.5)?.label, "Đạt");
  assert.equal(resolveFinalRatingLabel(4.2)?.label, "Cần cố gắng");
});
