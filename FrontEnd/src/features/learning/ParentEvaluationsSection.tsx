import { useMemo, useState } from "react";
import { Alert, Card, Empty, Select } from "antd";
import { CommentOutlined } from "@ant-design/icons";
import { useQuery } from "@tanstack/react-query";
import { useAuthStore } from "../../stores/auth.store";
import {
  evaluationKeys,
  sessionEvaluationApi,
} from "./sessionEvaluationApi";
import { getFriendlyErrorMessage } from "../../utils/apiErrorMap";
import SessionEvaluationCard from "./SessionEvaluationCard";

export default function ParentEvaluationsSection({
  studentId,
  classId,
  sessionId,
}: {
  studentId: string;
  classId?: string;
  sessionId?: string;
}) {
  const [selectedClassId, setSelectedClassId] = useState<string>(classId || "ALL");

  const viewerId = useAuthStore((state) => state.user?.userId);
  const query = useQuery({
    queryKey: [...evaluationKeys, "parent", studentId, classId, sessionId, viewerId],
    queryFn: () => sessionEvaluationApi.listParentChildEvaluations(studentId, { classId, sessionId, pageSize: 50 }),
    retry: false,
    refetchInterval: 10_000,
  });

  const items = useMemo(() => query.data?.items ?? [], [query.data?.items]);
  const classOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of items) {
      if (item.classId && item.className) map.set(item.classId, item.className);
    }
    return [
      { value: "ALL", label: "Tất cả các lớp" },
      ...[...map.entries()].map(([value, label]) => ({ value, label })),
    ];
  }, [items]);

  const visibleItems = useMemo(
    () => (selectedClassId === "ALL" ? items : items.filter((i) => i.classId === selectedClassId)),
    [items, selectedClassId]
  );

  if (query.isPending) {
    return <Card loading className="rounded-2xl border border-slate-200/80" />;
  }
  if (query.isError) {
    return (
      <Alert
        type="warning"
        showIcon
        title={getFriendlyErrorMessage(query.error, "Không tải được nhận xét buổi học của con.")}
      />
    );
  }

  return (
    <Card
      className="rounded-2xl border border-slate-200/80 shadow-2xs"
      title={
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2 text-base font-semibold text-slate-900">
            <CommentOutlined className="text-teal-600" />
            Nhận xét sau từng buổi học của con
          </span>
          {classOptions.length > 2 && (
            <Select
              aria-label="Lọc nhận xét theo lớp"
              size="small"
              value={selectedClassId}
              onChange={setSelectedClassId}
              style={{ width: 200 }}
              options={classOptions}
            />
          )}
        </div>
      }
    >
      {visibleItems.length === 0 ? (
        <Empty description="Chưa có nhận xét buổi học nào được giáo viên công bố." />
      ) : (
        <div className="space-y-3">
          {visibleItems.map((ev) => (
            <SessionEvaluationCard key={ev.id} evaluation={ev} mode="full" />
          ))}
        </div>
      )}
    </Card>
  );
}
