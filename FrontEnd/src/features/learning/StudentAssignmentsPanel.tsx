import { useState } from "react";
import { useNow } from "../../hooks/useNow";
import { useAuthStore } from "../../stores/auth.store";
import {
  Alert,
  Button,
  Card,
  Empty,
  Input,
  Modal,
  Space,
  Spin,
  Tag,
  Typography,
  Upload,
  message,
} from "antd";
import {
  ClockCircleOutlined,
  FileTextOutlined,
  SendOutlined,
  UploadOutlined,
} from "@ant-design/icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import dayjs from "dayjs";
import {
  DISPLAY_STATE_COLOR,
  assignmentApi,
  assignmentKeys,
  uploadPrivateAttachment,
  type UploadedAttachmentInput,
} from "./assignmentApi";
import { getFriendlyErrorMessage } from "../../utils/apiErrorMap";
import { AttachmentList } from "../../components/common/DocumentPreviewModal";

const { Text } = Typography;

export function StudentAssignmentsPanel({ classId, sessionId }: { classId: string; sessionId?: string }) {
  const viewerId = useAuthStore((state) => state.user?.userId);
  const [selectedAssignmentId, setSelectedAssignmentId] = useState<string | null>(null);
  const query = useQuery({
    queryKey: [...assignmentKeys, "student", "class", classId, sessionId || "all", viewerId],
    queryFn: () => assignmentApi.listStudentClassAssignments(classId, sessionId ? { sessionId } : undefined),
  });

  if (query.isPending) {
    return (
      <div className="py-4 text-center">
        <Spin size="small" />
      </div>
    );
  }
  if (query.isError) {
    return <Alert type="error" showIcon title={getFriendlyErrorMessage(query.error, "Không tải được bài tập.")} />;
  }

  const items = query.data?.items ?? [];

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <span className="text-sm font-bold text-slate-800 flex items-center gap-2">
          <FileTextOutlined className="text-teal-600" />
          {sessionId ? "Bài tập của buổi học" : "Bài tập của lớp"} ({items.length})
        </span>
      </div>
      {items.length === 0 ? (
        <Card className="rounded-2xl border border-slate-100">
          <Empty description="Lớp hiện chưa có bài tập được giao." />
        </Card>
      ) : (
        <div className="space-y-2">
          {items.map(({ assignment, myDisplayState, myScoreIfPublished, submissionSummary }) => (
            <Card key={assignment.id} size="small" className="rounded-xl border border-slate-200/80 shadow-2xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-slate-900">{assignment.title}</span>
                    {!sessionId && (
                      <Tag color={assignment.sessionId ? "teal" : "purple"} className="!m-0">
                        {assignment.sessionId
                          ? assignment.sessionNumber
                            ? `Buổi ${assignment.sessionNumber}`
                            : assignment.sessionTitle || "Theo buổi"
                          : "Toàn khóa"}
                      </Tag>
                    )}
                    <Tag color={DISPLAY_STATE_COLOR[myDisplayState.code]}>{myDisplayState.label}</Tag>
                    {(submissionSummary?.activeVersionNumber ?? 0) > 0 && (
                      <Tag color="blue">Đã nộp {submissionSummary!.activeVersionNumber} lần</Tag>
                    )}
                    {myScoreIfPublished !== null && (
                      <Tag color="green">
                        Điểm: {myScoreIfPublished}/{assignment.maxScore}
                      </Tag>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-3 text-xs text-slate-500">
                    <span className="inline-flex items-center gap-1">
                      <ClockCircleOutlined /> Hạn nộp: {dayjs(assignment.dueAt).format("DD/MM/YYYY HH:mm")}
                    </span>
                    <span>Điểm tối đa: {assignment.maxScore}</span>
                    {assignment.curriculumUnitTitle && <span>Chuyên đề: {assignment.curriculumUnitTitle}</span>}
                  </div>
                </div>
                <Button
                  type="primary"
                  size="small"
                  className="bg-teal-600 border-none rounded-lg"
                  onClick={() => setSelectedAssignmentId(assignment.id)}
                >
                  {myDisplayState.code === "PUBLISHED" ? "Xem kết quả" : "Mở bài tập"}
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}

      {selectedAssignmentId && (
        <StudentAssignmentModal
          assignmentId={selectedAssignmentId}
          onClose={() => setSelectedAssignmentId(null)}
        />
      )}
    </div>
  );
}

export function StudentAssignmentModal({
  assignmentId,
  onClose,
}: {
  assignmentId: string;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const viewerId = useAuthStore((state) => state.user?.userId);
  const now = useNow(60_000);
  const [textContent, setTextContent] = useState<string | null>(null);
  const [studentNote, setStudentNote] = useState<string | null>(null);
  const [attachments, setAttachments] = useState<UploadedAttachmentInput[]>([]);
  const [uploading, setUploading] = useState(false);

  const detailQuery = useQuery({
    queryKey: [...assignmentKeys, "student", "detail", assignmentId, viewerId],
    queryFn: () => assignmentApi.getStudentAssignmentDetail(assignmentId),
  });

  const assignment = detailQuery.data?.assignment;
  const submission = detailQuery.data?.submission;
  const displayState = detailQuery.data?.displayState;

  const effectiveText = textContent !== null ? textContent : submission?.draft?.textContent ?? "";
  const effectiveNote = studentNote !== null ? studentNote : submission?.draft?.studentNote ?? "";

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: assignmentKeys });
  };

  const draftMutation = useMutation({
    mutationFn: () =>
      assignmentApi.saveStudentDraft(assignmentId, {
        textContent: effectiveText,
        studentNote: effectiveNote,
        attachments,
      }),
    onSuccess: () => {
      refresh();
      message.success("Đã lưu bài làm nháp.");
    },
    onError: (err) => message.error(getFriendlyErrorMessage(err, "Không thể lưu nháp.")),
  });

  const submitMutation = useMutation({
    mutationFn: () =>
      assignmentApi.submitAssignment(
        assignmentId,
        {
          textContent: effectiveText,
          studentNote: effectiveNote,
          attachments,
        },
        `sub-${assignmentId}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
      ),
    onSuccess: () => {
      refresh();
      setTextContent("");
      setStudentNote("");
      setAttachments([]);
      message.success("Đã nộp bài tập thành công.");
    },
    onError: (err) => message.error(getFriendlyErrorMessage(err, "Không thể nộp bài tập.")),
  });

  const handleUpload = async (file: File) => {
    setUploading(true);
    try {
      const uploaded = await uploadPrivateAttachment(file, "SUBMISSION_FILE");
      setAttachments((prev) => [...prev, uploaded]);
      message.success(`Đã tải lên ${file.name}`);
    } catch (err) {
      message.error(getFriendlyErrorMessage(err, "Tệp không hợp lệ hoặc vượt quá dung lượng cho phép."));
    } finally {
      setUploading(false);
    }
    return false;
  };

  const isRevision = displayState?.code === "RETURNED_FOR_REVISION";
  const isPastDeadline = Boolean(
    assignment &&
      (isRevision
        ? submission?.resubmitDueAt && now > new Date(submission.resubmitDueAt).getTime()
        : now > new Date(assignment.dueAt).getTime() && !assignment.allowLateSubmission)
  );

  const canSubmit =
    assignment &&
    assignment.status === "PUBLISHED" &&
    assignment.classStatus !== "COMPLETED" &&
    assignment.classStatus !== "CANCELLED" &&
    submission?.workStatus !== "PUBLISHED" &&
    submission?.workStatus !== "GRADED" &&
    !isPastDeadline;

  return (
    <Modal
      open
      width={760}
      title={assignment ? assignment.title : "Chi tiết bài tập"}
      footer={null}
      onCancel={onClose}
    >
      {detailQuery.isPending ? (
        <div className="py-10 text-center">
          <Spin />
        </div>
      ) : detailQuery.isError ? (
        <Alert type="error" showIcon title={getFriendlyErrorMessage(detailQuery.error, "Không tải được bài tập.")} />
      ) : assignment && displayState ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <Tag color={DISPLAY_STATE_COLOR[displayState.code]}>{displayState.label}</Tag>
            <span>Hạn nộp: <strong>{dayjs(assignment.dueAt).format("DD/MM/YYYY HH:mm")}</strong></span>
            <span>Điểm tối đa: <strong>{assignment.maxScore}</strong></span>
            {submission && (submission.submissionCount ?? submission.versions.length) > 0 && (
              <>
                <Tag color="blue" className="!m-0">
                  Đã nộp {submission.submissionCount ?? submission.versions.length} lần
                </Tag>
                {submission.latestSubmittedAt && (
                  <span>Gần nhất: <strong>{dayjs(submission.latestSubmittedAt).format("DD/MM/YYYY HH:mm")}</strong></span>
                )}
              </>
            )}
          </div>

          <div className="rounded-xl bg-slate-50 p-3 text-sm space-y-2 border border-slate-100">
            <div className="font-semibold text-slate-800">Yêu cầu bài tập</div>
            <p className="m-0 whitespace-pre-wrap text-slate-700">{assignment.description}</p>
            {assignment.instructions && (
              <p className="m-0 text-xs text-slate-500 whitespace-pre-wrap">Hướng dẫn: {assignment.instructions}</p>
            )}
            {assignment.attachments.length > 0 && (
              <div className="pt-1">
                <AttachmentList files={assignment.attachments} compact />
              </div>
            )}
          </div>

          {displayState.code === "RETURNED_FOR_REVISION" && submission && (
            <Alert
              type="warning"
              showIcon
              title="Giáo viên yêu cầu làm lại bài tập này"
              description={
                <div className="space-y-1">
                  <div>Lý do: <strong>{submission.returnReason}</strong></div>
                  {submission.resubmitDueAt && (
                    <div>Hạn nộp lại: <strong>{dayjs(submission.resubmitDueAt).format("DD/MM/YYYY HH:mm")}</strong></div>
                  )}
                </div>
              }
            />
          )}

          {displayState.code === "PUBLISHED" && submission && (
            <Alert
              type="success"
              showIcon
              title={`Kết quả đã công bố: ${submission.score}/${submission.maxScoreSnapshot} (Thang 10: ${submission.normalizedScore10 ?? "—"})`}
              description={submission.teacherFeedback || "Giáo viên đã chấm và trả bài."}
            />
          )}

          {canSubmit && (
            <div className="space-y-3 rounded-xl border border-teal-100 bg-teal-50/30 p-4">
              <Text strong className="text-slate-800">
                {submission && submission.activeVersionNumber > 0 ? "Nộp phiên bản mới" : "Làm và nộp bài"}
              </Text>
              <Input.TextArea
                rows={4}
                value={effectiveText}
                onChange={(e) => setTextContent(e.target.value)}
                placeholder="Nhập câu trả lời hoặc nội dung bài làm của bạn..."
              />
              <Input
                value={effectiveNote}
                onChange={(e) => setStudentNote(e.target.value)}
                placeholder="Ghi chú gửi giáo viên (tùy chọn)"
              />
              <div className="flex flex-wrap items-center gap-2">
                <Upload beforeUpload={handleUpload} showUploadList={false} disabled={uploading || attachments.length >= 5}>
                  <Button icon={<UploadOutlined />} loading={uploading}>
                    Đính kèm ảnh / PDF / Word
                  </Button>
                </Upload>
                <span className="text-xs text-slate-500">Hỗ trợ JPG, PNG, PDF, DOCX (tối đa 5 tệp, 10MB/tệp)</span>
              </div>
              {attachments.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {attachments.map((att) => (
                    <Tag
                      key={att.storageKey}
                      closable
                      onClose={() => setAttachments((prev) => prev.filter((item) => item.storageKey !== att.storageKey))}
                    >
                      {att.fileName}
                    </Tag>
                  ))}
                </div>
              )}
              <Space wrap>
                <Button loading={draftMutation.isPending} onClick={() => draftMutation.mutate()}>
                  Lưu nháp
                </Button>
                <Button
                  type="primary"
                  icon={<SendOutlined />}
                  className="bg-teal-600 border-none"
                  loading={submitMutation.isPending}
                  onClick={() => submitMutation.mutate()}
                >
                  {submission && submission.activeVersionNumber > 0 ? "Nộp lại bài" : "Xác nhận nộp bài"}
                </Button>
              </Space>
            </div>
          )}

          {submission && submission.versions.length > 0 && (
            <div className="space-y-2">
              <div className="text-xs font-bold uppercase tracking-wider text-slate-400">
                Lịch sử nộp bài ({submission.versions.length} lần)
              </div>
              {submission.versions.slice().reverse().map((v) => (
                <div key={v.versionNumber} className="rounded-lg bg-slate-50 p-3 text-xs space-y-1 border border-slate-100">
                  <div className="flex flex-wrap justify-between gap-2 font-semibold text-slate-700">
                    <span>
                      Phiên bản #{v.versionNumber} {v.isLate ? `(Nộp muộn ${v.lateMinutes} phút)` : "(Đúng hạn)"}
                    </span>
                    <span>{dayjs(v.submittedAt).format("DD/MM/YYYY HH:mm")}</span>
                  </div>
                  {v.textContent && <p className="m-0 whitespace-pre-wrap text-slate-800">{v.textContent}</p>}
                  {v.attachments.length > 0 && (
                    <div className="pt-1">
                      <AttachmentList files={v.attachments} compact />
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      ) : null}
    </Modal>
  );
}
