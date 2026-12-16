import { useState } from "react";
import { Button, Card, Modal, Tag, Typography } from "antd";
import {
  BookOutlined,
  BulbOutlined,
  CalendarOutlined,
  CommentOutlined,
  DownOutlined,
  UpOutlined,
  UserOutlined,
  WarningOutlined,
} from "@ant-design/icons";
import dayjs from "dayjs";
import {
  ATTITUDE_COLORS,
  ATTITUDE_LABELS,
  MASTERY_COLORS,
  MASTERY_LABELS,
  type LearnerEvaluationItem,
} from "./sessionEvaluationApi";

const { Text } = Typography;

export interface SessionEvaluationCardProps {
  evaluation: LearnerEvaluationItem;
  mode?: "compact" | "expandable" | "full";
  defaultExpanded?: boolean;
}

function formatSessionTitle(evaluation: LearnerEvaluationItem): string {
  const title = (evaluation.sessionTitle || "").trim();
  const num = evaluation.sessionNumber;
  const padded = num ? String(num).padStart(2, "0") : null;
  if (num && title) {
    const dupPrefix = new RegExp(`^buổi(?:\\s+học)?\\s*0*${num}(?:\\s*[:\\-–—·]\\s*|\\s+|$)`, "i");
    const clean = dupPrefix.test(title) ? title.replace(dupPrefix, "").trim() : title;
    return clean ? `Buổi ${padded} · ${clean}` : `Buổi ${padded}`;
  }
  if (padded) return `Buổi ${padded}`;
  return title || "Buổi học";
}

function SessionHeading({ evaluation }: { evaluation: LearnerEvaluationItem }) {
  return <>{formatSessionTitle(evaluation)}</>;
}

function SummaryBadges({ evaluation }: { evaluation: LearnerEvaluationItem }) {
  const isAbsent = evaluation.status === "NOT_EVALUATED_ABSENT";
  const masteryText =
    evaluation.masteryLabel || (evaluation.masteryLevel ? MASTERY_LABELS[evaluation.masteryLevel] : null);
  const attitudeText =
    evaluation.attitudeLabel || (evaluation.attitudeLevel ? ATTITUDE_LABELS[evaluation.attitudeLevel] : null);

  if (isAbsent) {
    return (
      <div className="flex flex-wrap gap-1.5">
        <Tag color="default" className="!m-0 rounded-full px-2.5">
          Vắng – chưa đánh giá
        </Tag>
        {evaluation.attendanceLabel && (
          <Tag color="default" className="!m-0 rounded-full px-2.5">
            Điểm danh: {evaluation.attendanceLabel}
          </Tag>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-wrap gap-1.5">
      {evaluation.masteryLevel && masteryText && (
        <Tag color={MASTERY_COLORS[evaluation.masteryLevel] || "default"} className="!m-0 rounded-full px-2.5 font-medium">
          Tiếp thu kiến thức: {masteryText}
        </Tag>
      )}
      {evaluation.attitudeLevel && attitudeText && (
        <Tag color={ATTITUDE_COLORS[evaluation.attitudeLevel] || "blue"} className="!m-0 rounded-full px-2.5 font-medium">
          Ý thức & thái độ: {attitudeText}
        </Tag>
      )}
      {evaluation.attendanceLabel && (
        <Tag color="default" className="!m-0 rounded-full px-2.5">
          Điểm danh: {evaluation.attendanceLabel}
        </Tag>
      )}
    </div>
  );
}

function EvaluationDetailBlocks({ evaluation }: { evaluation: LearnerEvaluationItem }) {
  const isAbsent = evaluation.status === "NOT_EVALUATED_ABSENT";

  if (isAbsent) {
    return (
      <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3 text-xs sm:text-sm text-slate-600">
        {evaluation.notEvaluatedReason ||
          "Học sinh vắng mặt ở buổi học này nên giáo viên không xếp mức đánh giá."}
      </div>
    );
  }

  return (
    <div className="space-y-3 text-sm text-slate-800">
      {evaluation.notEvaluatedReason && (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
          <strong className="text-slate-700">Lý do chưa đánh giá:</strong> {evaluation.notEvaluatedReason}
        </div>
      )}

      {evaluation.personalComment && (
        <div className="rounded-xl border border-teal-100 bg-white p-3.5 shadow-2xs">
          <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-teal-800 mb-1.5">
            <CommentOutlined />
            <span>Nhận xét của giáo viên</span>
          </div>
          <p className="m-0 text-sm leading-relaxed text-slate-700 whitespace-pre-wrap">
            {evaluation.personalComment}
          </p>
        </div>
      )}

      {evaluation.nextPracticeContent && (
        <div className="rounded-xl border border-teal-200/80 bg-teal-50/60 p-3.5">
          <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-teal-800 mb-1.5">
            <BookOutlined />
            <span>Hướng dẫn luyện tập trước buổi sau</span>
          </div>
          <p className="m-0 text-sm leading-relaxed text-teal-950 whitespace-pre-wrap">
            {evaluation.nextPracticeContent}
          </p>
        </div>
      )}

      {evaluation.improvementAreas.length > 0 && (
        <div className="rounded-xl border border-amber-200/80 bg-amber-50/60 p-3.5">
          <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-amber-800 mb-1.5">
            <WarningOutlined />
            <span>Nội dung cần cải thiện</span>
          </div>
          <ul className="m-0 pl-4 space-y-1 text-sm text-amber-950 list-disc">
            {evaluation.improvementAreas.map((area, idx) => (
              <li key={`${area}-${idx}`}>{area}</li>
            ))}
          </ul>
        </div>
      )}

      {evaluation.skillsAchieved.length > 0 && (
        <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/60 p-3 text-xs text-emerald-900">
          <div className="flex items-center gap-1.5 font-bold uppercase tracking-wide text-emerald-800 mb-1">
            <BulbOutlined />
            <span>Kỹ năng đã đạt được</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {evaluation.skillsAchieved.map((s) => (
              <Tag key={s.skillId} color="green" className="!m-0 rounded-full">
                {s.name}
              </Tag>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export default function SessionEvaluationCard({
  evaluation,
  mode = "full",
  defaultExpanded = false,
}: SessionEvaluationCardProps) {
  const [detailOpen, setDetailOpen] = useState(false);
  const [expanded, setExpanded] = useState(defaultExpanded);

  const isAbsent = evaluation.status === "NOT_EVALUATED_ABSENT";
  const masteryText =
    evaluation.masteryLabel || (evaluation.masteryLevel ? MASTERY_LABELS[evaluation.masteryLevel] : null);
  const attitudeText =
    evaluation.attitudeLabel || (evaluation.attitudeLevel ? ATTITUDE_LABELS[evaluation.attitudeLevel] : null);
  const displayDate = evaluation.publishedAt || evaluation.sessionEndedAt;

  if (mode === "expandable") {
    const hasExtraBlocks = Boolean(
      evaluation.nextPracticeContent ||
        evaluation.improvementAreas.length > 0 ||
        evaluation.skillsAchieved.length > 0 ||
        evaluation.notEvaluatedReason ||
        (evaluation.personalComment && evaluation.personalComment.length > 110)
    );

    return (
      <div className="rounded-2xl border border-slate-200/90 bg-white shadow-2xs hover:border-teal-200 transition-colors overflow-hidden">
        {/* Card Header */}
        <div className="px-4 py-3.5 bg-slate-50/70 border-b border-slate-100 flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-teal-50 text-teal-700 border border-teal-100 shrink-0">
                <CommentOutlined />
              </span>
              <h4 className="m-0 text-sm sm:text-base font-bold text-slate-900 leading-snug break-words">
                <SessionHeading evaluation={evaluation} />
              </h4>
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 pl-9">
              <span className="inline-flex items-center gap-1">
                <UserOutlined className="text-teal-600" />
                <span>GV: <strong className="font-medium text-slate-700">{evaluation.teacherName}</strong></span>
              </span>
              {displayDate && (
                <span className="inline-flex items-center gap-1">
                  <CalendarOutlined className="text-teal-600" />
                  <span>{dayjs(displayDate).format("DD/MM/YYYY HH:mm")}</span>
                </span>
              )}
            </div>
          </div>

          <Button
            size="small"
            type={expanded ? "default" : "primary"}
            ghost={!expanded}
            icon={expanded ? <UpOutlined /> : <DownOutlined />}
            onClick={() => setExpanded((prev) => !prev)}
            className="rounded-lg font-medium shrink-0"
          >
            {expanded ? "Thu gọn" : "Xem chi tiết"}
          </Button>
        </div>

        {/* Summary Badges + Collapsed Preview OR Expanded Blocks */}
        <div className="p-4 space-y-3">
          <SummaryBadges evaluation={evaluation} />

          {!expanded ? (
            <div className="space-y-2">
              {isAbsent ? (
                <p className="m-0 text-xs sm:text-sm text-slate-600 line-clamp-2">
                  {evaluation.notEvaluatedReason ||
                    "Học sinh vắng mặt ở buổi học này nên giáo viên không xếp mức đánh giá."}
                </p>
              ) : evaluation.personalComment ? (
                <div className="rounded-xl border border-slate-100 bg-slate-50/60 px-3.5 py-2.5">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-teal-800 mb-0.5">
                    Nhận xét của giáo viên
                  </div>
                  <p className="m-0 text-sm text-slate-700 leading-relaxed line-clamp-2">
                    {evaluation.personalComment}
                  </p>
                </div>
              ) : (
                <p className="m-0 text-xs text-slate-500">Không có nhận xét chi tiết thêm.</p>
              )}

              {!isAbsent && hasExtraBlocks && (
                <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                  {evaluation.nextPracticeContent && (
                    <span className="inline-flex items-center gap-1 text-teal-700 bg-teal-50 px-2 py-0.5 rounded-md">
                      <BookOutlined /> Có hướng dẫn luyện tập
                    </span>
                  )}
                  {evaluation.improvementAreas.length > 0 && (
                    <span className="inline-flex items-center gap-1 text-amber-800 bg-amber-50 px-2 py-0.5 rounded-md">
                      <WarningOutlined /> {evaluation.improvementAreas.length} nội dung cần cải thiện
                    </span>
                  )}
                </div>
              )}
            </div>
          ) : (
            <EvaluationDetailBlocks evaluation={evaluation} />
          )}
        </div>
      </div>
    );
  }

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
            <SummaryBadges evaluation={evaluation} />
            <EvaluationDetailBlocks evaluation={evaluation} />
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
      <div className="space-y-3">
        <SummaryBadges evaluation={evaluation} />
        <EvaluationDetailBlocks evaluation={evaluation} />
      </div>
    </Card>
  );
}
