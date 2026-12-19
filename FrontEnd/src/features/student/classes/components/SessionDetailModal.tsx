import { useState } from "react";
import { Modal, Button, Alert, Tag, App as AntdApp } from "antd";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { CloseOutlined, CaretRightOutlined, VideoCameraOutlined } from "@ant-design/icons";
import type { SessionEntity, SessionStatus } from "../../../../types/classDiscovery";
import { formatSessionTimeRange } from "../../../../api/sessionAdapters";
import { isSessionLive } from "../../../../utils/sessionLive";
import { useAuthStore } from "../../../../stores/auth.store";
import SessionMaterials from "../../../../components/common/SessionMaterials";
import SessionLearningPanel from "../../../learning/SessionLearningPanel";
import SessionTabs from "../../../learning/SessionTabs";
import { StudentAssignmentsPanel } from "../../../learning/StudentAssignmentsPanel";
import { StudentAssessmentsPanel } from "../../../learning/StudentAssessmentsPanel";
import StudentSessionEvaluationCard from "../../../learning/StudentSessionEvaluationCard";
import { sessionService, sessionKeys } from "../../../../services/session.service";
import { ATTENDANCE_STATUS_LABELS, ATTENDANCE_CORRECTION_STATUS_LABELS } from "../../../../types/session";

export interface SessionWithNumber extends SessionEntity {
  sessionNumber: number;
}

interface SessionDetailModalProps {
  open: boolean;
  session: SessionWithNumber | null;
  onClose: () => void;
  onWatchRecording?: (session: SessionWithNumber) => void;
}


function formatRecordingDate(isoString: string): string {
  try {
    const d = new Date(isoString);
    if (isNaN(d.getTime())) return "";
    const day = String(d.getDate()).padStart(2, "0");
    const month = String(d.getMonth() + 1).padStart(2, "0");
    const year = d.getFullYear();
    return `${day}/${month}/${year}`;
  } catch {
    return "";
  }
}

function getNoRecordingMessage(status: SessionStatus, recordingStatus?: string | null): string {
  switch (recordingStatus) {
    case "RECORDING":
      return "Buổi học đang được ghi hình. Bản ghi sẽ có sau khi buổi học kết thúc.";
    case "PROCESSING":
      return "Bản ghi đang được xử lý, vui lòng quay lại sau ít phút.";
    case "FAILED":
      return "Bản ghi của buổi học này bị lỗi và không thể phát.";
    case "EXPIRED":
      return "Bản ghi đã hết thời hạn lưu trữ và đã được xoá.";
  }
  switch (status) {
    case "IN_PROGRESS":
      return "Bản ghi sẽ có sau khi buổi học kết thúc.";
    case "SCHEDULED":
      return "Chưa có bản ghi buổi học.";
    case "COMPLETED":
      return "Bản ghi buổi học chưa có sẵn.";
    case "CANCELLED":
      return "Không có bản ghi cho buổi học này.";
    default:
      return "Chưa có bản ghi buổi học.";
  }
}

export default function SessionDetailModal({
  open,
  session,
  onClose,
  onWatchRecording,
}: SessionDetailModalProps) {
  const { notification } = AntdApp.useApp();
  const viewerId = useAuthStore((state) => state.user?.userId);
  const [activeTab, setActiveTab] = useState("content");
  const ended = session?.status === "COMPLETED" || session?.roomState === "ENDED";
  const attendance = useQuery({
    queryKey: [...sessionKeys.myAttendance(session?._id), viewerId],
    queryFn: () => sessionService.getMyAttendance(session!._id),
    enabled: open && Boolean(session) && ended && activeTab === "attendance",
  });

  if (!session) return null;

  const recording = session.recording;
  const isRecordingAvailable = Boolean(recording && recording.status === "AVAILABLE");

  // Derive duration metadata text ONLY if actual durationSeconds exists
  const durationText =
    typeof recording?.durationSeconds === "number" && recording.durationSeconds > 0
      ? `${Math.round(recording.durationSeconds / 60)} phút`
      : "";

  // Derive recorded date metadata text ONLY if actual availableAt exists
  const dateFormatted = recording?.availableAt ? formatRecordingDate(recording.availableAt) : "";
  const dateText = dateFormatted ? `Ghi hình ngày ${dateFormatted}` : "";

  // Combine available metadata items without hardcoding or fabricating
  const metadataText = [durationText, dateText].filter(Boolean).join(" • ");

  const handleWatchRecordingClick = () => {
    if (onWatchRecording) {
      onWatchRecording(session);
    } else {
      notification.info({
        message: "Xem lại buổi học",
        description: `Bản ghi cho "${session.title}" đã sẵn sàng. Trình phát video đang được hoàn thiện theo lộ trình hệ thống.`,
        placement: "topRight",
      });
    }
  };

  return (
    <Modal
      open={open}
      onCancel={onClose}
      footer={null}
      closable={false}
      centered
      width={640}
      styles={{
        container: {
          borderRadius: "24px",
          padding: "26px 28px",
        },
      }}
      className="session-detail-modal"
    >
      <div className="flex flex-col">
        {/* ================= 1. HEADER: BUỔI X BADGE + CLOSE ICON ================= */}
        <div className="flex items-center justify-between">
          <span className="inline-flex items-center px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider bg-teal-50 text-teal-600">
            BUỔI {session.sessionNumber}
          </span>

          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors focus:outline-none focus:ring-2 focus:ring-teal-500/20 cursor-pointer"
          >
            <CloseOutlined className="text-sm" />
          </button>
        </div>

        {/* ================= 2. SESSION TITLE ================= */}
        <h2 className="text-xl sm:text-2xl font-bold text-slate-900 leading-snug sm:leading-tight mt-4 mb-5">
          {session.title}
        </h2>
        {session.startDatetime && <p className="mb-4 text-sm text-slate-600">{new Date(session.startDatetime).toLocaleDateString("vi-VN")} · {formatSessionTimeRange(session.startDatetime, session.endDatetime)}</p>}

        {/* ================= 3. SUBTLE DIVIDER ================= */}
        <div className="h-px bg-slate-100 mb-5" />

        {/* Live Classroom CTA if SCHEDULED or IN_PROGRESS */}
        {(session.status === "SCHEDULED" || session.status === "IN_PROGRESS") && (
          <div className="mb-6 p-4 rounded-2xl bg-teal-50 border border-teal-100 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <div className="font-bold text-slate-900 text-sm flex items-center gap-2">
                <VideoCameraOutlined className="text-teal-600" />
                <span>Phòng học trực tuyến</span>
              </div>
              <div className="text-xs text-slate-500 mt-0.5">
                {isSessionLive(session)
                  ? "Giáo viên đã bắt đầu buổi học. Bạn có thể tham gia ngay bây giờ."
                  : "Phòng học chỉ mở khi giáo viên nhấn Bắt đầu buổi học."}
              </div>
            </div>
            {/* The button appears only once the Teacher started; the backend re-checks access on join */}
            {isSessionLive(session) && (
              <Link to={`/classroom/${session._id}`}>
                <Button type="primary" className="bg-teal-600 hover:bg-teal-700 rounded-xl text-xs font-bold">
                  Vào phòng học
                </Button>
              </Link>
            )}

          </div>
        )}

        {session.status !== "CANCELLED" && <div className="mb-5"><SessionTabs onChange={setActiveTab} items={[
          { key: "content", label: "Nội dung", children: <SessionLearningPanel sessionId={session._id} /> },
          { key: "materials", label: "Tài liệu", children: <SessionMaterials sessionId={session._id} /> },
          ...(session.classId ? [
            { key: "assignments", label: "Bài tập", children: <StudentAssignmentsPanel classId={session.classId} sessionId={session._id} /> },
            { key: "assessments", label: "Kiểm tra", children: <StudentAssessmentsPanel classId={session.classId} sessionId={session._id} title="Bài kiểm tra buổi học" /> },
          ] : []),
          { key: "attendance", label: "Điểm danh", children: ended ? (
          <div className="mb-5 rounded-xl border border-slate-200 p-3">
            <h3 className="mb-2 text-sm font-semibold text-slate-800">Điểm danh của bạn</h3>
            {attendance.isLoading && <span className="text-sm text-slate-500">Đang tải kết quả điểm danh…</span>}
            {attendance.isError && <Alert type="error" showIcon title="Không thể tải điểm danh." action={
              <Button size="small" onClick={() => attendance.refetch()}>Thử lại</Button>
            } />}
            {attendance.isSuccess && !attendance.data && <span className="text-sm text-slate-500">Chưa có kết quả điểm danh.</span>}
            {attendance.data && (
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <Tag color="cyan">{ATTENDANCE_STATUS_LABELS[attendance.data.attendanceStatus]}</Tag>
                {attendance.data.correction && <Tag>{ATTENDANCE_CORRECTION_STATUS_LABELS[attendance.data.correction.status]}</Tag>}
                {attendance.data.correction?.status === "APPROVED" && attendance.data.correction.before &&
                  <span className="text-slate-500">Trước điều chỉnh: {ATTENDANCE_STATUS_LABELS[attendance.data.correction.before.status]}</span>}
              </div>
            )}
          </div>
          ) : <Alert type="info" showIcon title="Điểm danh cá nhân hiển thị sau khi buổi học kết thúc." /> },
          { key: "evaluation", label: "Nhận xét", children: ended ? <StudentSessionEvaluationCard sessionId={session._id} />
            : <Alert type="info" showIcon title="Nhận xét hiển thị sau khi giáo viên công bố." /> },
        ]} /></div>}

        {/* ================= 4. RECORDING SECTION ================= */}
        <div>

          <span className="text-xs font-bold uppercase tracking-wider text-slate-400 block mb-3">
            BẢN GHI BUỔI HỌC
          </span>

          {isRecordingAvailable ? (
            /* 4A. Compact Recording Row */
            <div className="bg-teal-50/40 border border-teal-100 rounded-xl p-3.5 sm:p-4 flex items-center justify-between gap-3 sm:gap-4">
              <div className="flex items-center gap-3 min-w-0">
                {/* Left: Small square Edunity teal play icon */}
                <div className="w-10 h-10 rounded-xl bg-teal-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                  <CaretRightOutlined className="text-base translate-x-0.5" />
                </div>

                {/* Center: Title + Metadata if actually exists */}
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-slate-800 leading-snug truncate">
                    Buổi {session.sessionNumber} - Bản ghi buổi học
                  </div>

                  {metadataText && (
                    <div className="text-xs text-slate-500 mt-0.5 font-normal">
                      {metadataText}
                    </div>
                  )}
                </div>
              </div>

              {/* Right: Small Edunity teal text action */}
              <button
                type="button"
                onClick={handleWatchRecordingClick}
                className="text-xs sm:text-sm font-semibold text-teal-600 hover:text-teal-700 inline-flex items-center gap-1 shrink-0 transition-colors cursor-pointer group focus:outline-none focus:underline"
              >
                <span>Xem lại buổi học</span>
                <span className="group-hover:translate-x-0.5 transition-transform">→</span>
              </button>
            </div>
          ) : (
            /* 4B. Neutral No-Recording Message */
            <p className="text-sm text-slate-500 font-normal m-0 py-1">
              {getNoRecordingMessage(session.status, recording?.status)}
            </p>
          )}
        </div>
      </div>
    </Modal>
  );
}
