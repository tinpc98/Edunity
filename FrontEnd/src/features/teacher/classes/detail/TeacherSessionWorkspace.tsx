import { Alert } from "antd";
import type { Session } from "../../../../types/session";
import SessionMaterials from "../../../../components/common/SessionMaterials";
import { TeacherAttendancePanel } from "../../../classroom/components/TeacherAttendanceModal";
import SessionLearningPanel from "../../../learning/SessionLearningPanel";
import TeacherAssignmentsTab from "../../../learning/TeacherAssignmentsTab";
import TeacherAssessmentsTab from "../../../learning/TeacherAssessmentsTab";
import { SessionEvaluationWorkspaceModal } from "../../../learning/TeacherEvaluationsTab";
import SessionTabs from "../../../learning/SessionTabs";

export default function TeacherSessionWorkspace({ session, classId, classStatus, verified, canEvaluate, canEditContent, canManageMaterials, activeTab, onTabChange }: {
  session: Session; classId: string; classStatus: string; verified: boolean; canEvaluate: boolean;
  canEditContent: boolean; canManageMaterials: boolean; activeTab?: string; onTabChange?: (key: string) => void;
}) {
  const completed = session.status === "COMPLETED";
  const cancelled = session.status === "CANCELLED";
  const inProgress = session.status === "IN_PROGRESS";
  const supportsAttendance = verified && !cancelled;
  const taskProps = { classId, classStatus, sessions: [session], sessionId: session.id, canManage: verified && !cancelled };

  return <SessionTabs activeKey={activeTab} onChange={onTabChange} items={[
    { key: "content", label: "Nội dung", children: <SessionLearningPanel sessionId={session.id} classId={classId} editable={canEditContent} /> },
    { key: "materials", label: "Tài liệu", children: <SessionMaterials sessionId={session.id} canManage={canManageMaterials} stageForPublication /> },
    { key: "assignments", label: "Bài tập", children: <TeacherAssignmentsTab {...taskProps} /> },
    { key: "assessments", label: "Kiểm tra", children: <TeacherAssessmentsTab {...taskProps} /> },
    { key: "attendance", label: "Điểm danh", children: supportsAttendance ? <TeacherAttendancePanel sessionId={session.id}
      includeRoster isSessionActive={inProgress} upcoming={session.status === "SCHEDULED" || session.status === "WAITING"}
      canOpenPresenceCheck={inProgress && (session.roomState === "LIVE" || session.roomState === "GRACE_PERIOD")} />
      : <Alert type="info" showIcon title={cancelled ? "Buổi học đã hủy." : "Cần xác minh giáo viên để xem điểm danh."} /> },
    { key: "evaluation", label: "Đánh giá", children: !canEvaluate ? <Alert type="info" showIcon title="Bạn chưa có quyền xem đánh giá." />
      : completed ? <SessionEvaluationWorkspaceModal sessionId={session.id} canManage={verified} />
      : <Alert type="info" showIcon title="Có thể đánh giá học viên sau khi buổi học kết thúc." /> },
  ]} />;
}
