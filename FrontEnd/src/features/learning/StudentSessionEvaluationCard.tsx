import { Alert, Card } from "antd";
import { useQuery } from "@tanstack/react-query";
import { useAuthStore } from "../../stores/auth.store";
import { evaluationKeys, sessionEvaluationApi } from "./sessionEvaluationApi";
import SessionEvaluationCard from "./SessionEvaluationCard";

export default function StudentSessionEvaluationCard({ sessionId }: { sessionId: string }) {
  const viewerId = useAuthStore((state) => state.user?.userId);
  const query = useQuery({
    queryKey: [...evaluationKeys, "student-session", sessionId, viewerId],
    queryFn: () => sessionEvaluationApi.getStudentSessionEvaluation(sessionId),
    retry: false,
  });

  if (query.isPending) return <Card loading size="small" className="rounded-xl" />;
  if (query.isError) return null;

  const ev = query.data?.evaluation;
  if (!ev) {
    return (
      <Alert
        type="info"
        showIcon
        title="Giáo viên chưa công bố nhận xét cho buổi học này."
      />
    );
  }

  return <SessionEvaluationCard evaluation={ev} mode="full" />;
}
