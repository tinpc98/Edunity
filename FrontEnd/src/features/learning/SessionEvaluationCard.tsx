import { useState } from "react";
import { Card, Modal, Tag, Typography } from "antd";
import { CommentOutlined } from "@ant-design/icons";
import dayjs from "dayjs";
import {
  ATTITUDE_COLORS,
  ATTITUDE_LABELS,
  MASTERY_COLORS,
  MASTERY_LABELS,
  type LearnerEvaluationItem,
} from "./sessionEvaluationApi";

const { Text } = Typography;

interface SessionEvaluationCardProps {
  evaluation: LearnerEvaluationItem;
  mode?: "compact" | "full";
}

function SessionHeading({ evaluation }: { evaluation: LearnerEvaluationItem }) {
  const title = (evaluation.sessionTitle || "").trim();
  const num = evaluation.sessionNumber;
  if (num && title) {
    const dupPrefix = new RegExp(`^buổi(?:\\s+học)?\\s*0*${num}(?:\\s*[:\\-–—·]\\s*|\\s+|$)`, "i");
    const clean = dupPrefix.test(title) ? title.replace(dupPrefix, "").trim() : title;
    return <>{clean ? `Buổi ${num}: ${clean}` : `Buổi ${num}`}</>;
  }
  if (num) return <>Buổi {num}</>;
  return <>{title || "Buổi học"}</>;
}

function EvaluationFullBody({ evaluation }: { evaluation: LearnerEvaluationItem }) {
  const isAbsent = evaluation.status === "NOT_EVALUATED_ABSENT";
  const masteryText = evaluation.masteryLabel || (evaluation.masteryLevel ? MASTERY_LABELS[evaluation.masteryLevel] : null);
  const attitudeText =
    evaluation.attitudeLabel || (evaluation.attitudeLevel ? ATTITUDE_LABELS[evaluation.attitudeLevel] : null);

  if (isAbsent) {
    return (
      <div className="space-y-1.5 text-sm text-slate-700">
        <div className="flex flex-wrap gap-1.5">
          <Tag>Vắng – chưa đánh giá</Tag>
          {evaluation.attendanceLabel && <Tag color="default">Điểm danh: {evaluation.attendanceLabel}</Tag>}
        </div>
        <p className="m-0 text-xs text-slate-600">
          Học sinh vắng mặt ở buổi học này nên giáo viên không xếp mức đánh giá.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-2.5 text-sm text-slate-800">
      <div className="flex flex-wrap gap-1.5">
        {evaluation.masteryLevel && masteryText && (
          <Tag color={MASTERY_COLORS[evaluation.masteryLevel] || "default"} className="!m-0">
            Tiếp thu kiến thức: {masteryText}
          </Tag>
        )}
        {evaluation.attitudeLevel && attitudeText && (
          <Tag color={ATTITUDE_COLORS[evaluation.attitudeLevel] || "blue"} className="!m-0">
            Ý thức & thái độ: {attitudeText}
          </Tag>
        )}
        {evaluation.attendanceLabel && (
          <Tag color="default" className="!m-0">
            Điểm danh: {evaluation.attendanceLabel}
          </Tag>
        )}
        {/* Legacy objective completion preserved for historical evaluations */}
        {evaluation.objectiveCompletionLabel && (
          <Tag color="cyan" className="!m-0">
            Đạt mục tiêu: {evaluation.objectiveCompletionLabel}
          </Tag>
        )}
      </div>

      {evaluation.notEvaluatedReason && (
        <div className="text-xs text-slate-600 bg-slate-50 rounded-lg p-2 border border-slate-100">
          <strong>Lý do chưa đánh giá:</strong> {evaluation.notEvaluatedReason}
        </div>
      )}

      {evaluation.personalComment && (
        <div className="bg-white rounded-xl p-3 border border-teal-100 whitespace-pre-wrap">
          <strong className="block text-xs text-teal-800 mb-1">Nhận xét của giáo viên</strong>
          <p className="m-0 text-sm leading-relaxed text-slate-800">{evaluation.personalComment}</p>
        </div>
      )}

      {evaluation.nextPracticeContent && (
        <div className="text-xs sm:text-sm text-teal-900 bg-teal-50/70 rounded-xl p-2.5 border border-teal-100 whitespace-pre-wrap">
          <strong className="block text-xs text-teal-800 mb-0.5">Hướng dẫn luyện tập trước buổi sau</strong>
          <p className="m-0">{evaluation.nextPracticeContent}</p>
        </div>
      )}

      {/* Legacy fields preserved for historical evaluations */}
      {evaluation.skillsAchieved.length > 0 && (
        <div className="text-xs text-emerald-800 bg-emerald-50/70 rounded-lg p-2 border border-emerald-100">
          <strong>Kỹ năng đã đạt được (lịch sử):</strong> {evaluation.skillsAchieved.map((s) => s.name).join(", ")}
        </div>
      )}
      {evaluation.improvementAreas.length > 0 && (
        <div className="text-xs text-amber-900 bg-amber-50/70 rounded-lg p-2 border border-amber-100">
          <strong>Nội dung cần cải thiện (lịch sử):</strong> {evaluation.improvementAreas.join(", ")}
        </div>
      )}
    </div>
  );
}

export default function SessionEvaluationCard({ evaluation, mode = "full" }: SessionEvaluationCardProps) {
  const [detailOpen, setDetailOpen] = useState(false);
  const isAbsent = evaluation.status === "NOT_EVALUATED_ABSENT";
  const masteryText = evaluation.masteryLabel || (evaluation.masteryLevel ? MASTERY_LABELS[evaluation.masteryLevel] : null);
  const attitudeText =
    evaluation.attitudeLabel || (evaluation.attitudeLevel ? ATTITUDE_LABELS[evaluation.attitudeLevel] : null);

  if (mode === "compact") {
    return (
      <>
        <div className="rounded-xl border border-slate-100 bg-white p-3 space-y-1.5 hover:border-teal-200 transition-colors">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-1.5">
              {evaluation.className && <strong className="text-slate-900">{evaluation.className}</strong>}
              <span className="text-teal-700 font-medium">
                · <SessionHeading evaluation={evaluation} />
              </span>
            </div>
            {evaluation.publishedAt && (
              <span className="text-slate-400">{dayjs(evaluation.publishedAt).format("DD/MM/YYYY")}</span>
            )}
          </div>
          <div className="flex flex-wrap gap-1">
            {isAbsent ? (
              <Tag className="!m-0">Vắng – chưa đánh giá</Tag>
            ) : (
              <>
                {evaluation.masteryLevel && masteryText && (
                  <Tag color={MASTERY_COLORS[evaluation.masteryLevel] || "default"} className="!m-0">
                    {masteryText}
                  </Tag>
                )}
                {evaluation.attitudeLevel && attitudeText && (
                  <Tag color={ATTITUDE_COLORS[evaluation.attitudeLevel] || "blue"} className="!m-0">
                    {attitudeText}
                  </Tag>
                )}
              </>
            )}
          </div>
          {evaluation.personalComment && (
            <p className="m-0 text-xs text-slate-700 line-clamp-2">{evaluation.personalComment}</p>
          )}
          <div className="pt-0.5">
            <button
              type="button"
              onClick={() => setDetailOpen(true)}
              className="text-xs font-semibold text-teal-700 hover:text-teal-800 bg-transparent border-0 p-0 cursor-pointer"
            >
              Xem đầy đủ đánh giá →
            </button>
          </div>
        </div>

        <Modal
          open={detailOpen}
          onCancel={() => setDetailOpen(false)}
          footer={null}
          width={680}
          title={
            <span className="inline-flex items-center gap-2">
              <CommentOutlined className="text-teal-600" />
              Đánh giá buổi học — <SessionHeading evaluation={evaluation} />
            </span>
          }
        >
          <div className="space-y-3 pt-1">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
              <div className="flex flex-wrap items-center gap-2">
                {evaluation.className && <Tag color="teal" className="!m-0">{evaluation.className}</Tag>}
                <span>Giáo viên: <strong>{evaluation.teacherName}</strong></span>
              </div>
              {evaluation.publishedAt && (
                <span>Công bố: {dayjs(evaluation.publishedAt).format("DD/MM/YYYY HH:mm")}</span>
              )}
            </div>
            <EvaluationFullBody evaluation={evaluation} />
          </div>
        </Modal>
      </>
    );
  }

  return (
    <Card
      size="small"
      className="rounded-2xl border-teal-100 bg-teal-50/20 shadow-2xs"
      title={
        <div className="flex flex-wrap items-center gap-2">
          <CommentOutlined className="text-teal-600" />
          <span className="text-sm font-semibold text-slate-900">
            <SessionHeading evaluation={evaluation} />
          </span>
          {evaluation.className && <Tag color="teal" className="!m-0">{evaluation.className}</Tag>}
        </div>
      }
      extra={
        <Text className="text-xs text-slate-500">
          GV: {evaluation.teacherName}
          {evaluation.publishedAt ? ` · ${dayjs(evaluation.publishedAt).format("DD/MM/YYYY HH:mm")}` : ""}
        </Text>
      }
    >
      <EvaluationFullBody evaluation={evaluation} />
    </Card>
  );
}
