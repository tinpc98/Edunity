import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Alert, Button, Card, Empty, Select, Skeleton, Tabs, Tag, Typography } from "antd";
import { ArrowRightOutlined, BookOutlined } from "@ant-design/icons";
import { useAuthStore } from "../../stores/auth.store";
import { ROUTES } from "../../routes/routePaths";
import { progressApi, type LearningClass } from "../learning/progressApi";
import { usePermissions } from "./permissions";
import { familyApi, familyKeys } from "./familyApi";
import { getFriendlyErrorMessage } from "../../utils/apiErrorMap";

const { Title, Text } = Typography;

export default function ParentClassesPage() {
  const viewerId = useAuthStore((state) => state.user?.userId);
  const { can } = usePermissions();
  const [pickedStudentId, setPickedStudentId] = useState<string | null>(null);
  const [filterTab, setFilterTab] = useState<"ALL" | "ACTIVE" | "UPCOMING" | "COMPLETED">("ALL");

  const linksQuery = useQuery({
    queryKey: [...familyKeys, viewerId, "parent"],
    queryFn: familyApi.parentLinks,
    enabled: Boolean(viewerId && can("parent.children")),
    retry: false,
    refetchInterval: 10_000,
  });

  const linkedStudents = useMemo(
    () => (linksQuery.data ?? []).filter((item) => item.status === "LINKED" && item.student),
    [linksQuery.data]
  );

  const activeStudentId = useMemo(() => {
    if (pickedStudentId && linkedStudents.some((s) => s.student?.id === pickedStudentId)) return pickedStudentId;
    return linkedStudents[0]?.student?.id ?? null;
  }, [linkedStudents, pickedStudentId]);

  const progressQuery = useQuery({
    queryKey: ["parent-classes-list", viewerId, activeStudentId],
    queryFn: () => progressApi.overview({}, activeStudentId!),
    enabled: Boolean(activeStudentId && can("parent.learning")),
    retry: false,
  });

  const allClasses = useMemo(
    () => (progressQuery.data?.subjects ?? []).flatMap((sub) => sub.classes.map((c) => ({ ...c, subjectName: sub.name }))),
    [progressQuery.data]
  );

  const filteredClasses = useMemo(
    () => (filterTab === "ALL" ? allClasses : allClasses.filter((c) => c.status === filterTab)),
    [allClasses, filterTab]
  );

  const classLink = (classId: string) =>
    ROUTES.PARENT.CHILD_CLASS_DETAIL
      .replace(":studentId", encodeURIComponent(activeStudentId || ""))
      .replace(":classId", encodeURIComponent(classId));

  const statusTag = (status: LearningClass["status"]) => {
    if (status === "ACTIVE") return <Tag color="teal" className="!m-0">Đang học</Tag>;
    if (status === "UPCOMING") return <Tag color="blue" className="!m-0">Sắp khai giảng</Tag>;
    return <Tag color="green" className="!m-0">Đã hoàn thành</Tag>;
  };

  if (linksQuery.isPending) return <Skeleton active paragraph={{ rows: 4 }} />;

  return (
    <div className="max-w-6xl mx-auto space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Title level={3} className="!m-0 text-slate-900">Lớp học của con</Title>
          <Text className="text-sm text-slate-500">Theo dõi đầy đủ buổi học, bài tập, kiểm tra, bảng điểm và tiến độ từng lớp.</Text>
        </div>
        {linkedStudents.length > 0 && (
          <Select
            value={activeStudentId ?? undefined}
            onChange={setPickedStudentId}
            style={{ minWidth: 200 }}
            options={linkedStudents.map((item) => ({
              value: item.student!.id,
              label: item.student!.fullName,
            }))}
          />
        )}
      </div>

      {linkedStudents.length === 0 ? (
        <Card className="rounded-2xl border-teal-100 text-center py-8">
          <Empty description="Bạn chưa liên kết với học sinh nào.">
            <Link to={ROUTES.PARENT.CHILDREN}>
              <Button type="primary" className="bg-teal-700 border-none rounded-xl">Quản lý liên kết con</Button>
            </Link>
          </Empty>
        </Card>
      ) : (
        <>
          <Tabs
            activeKey={filterTab}
            onChange={(key) => setFilterTab(key as typeof filterTab)}
            items={[
              { key: "ALL", label: `Tất cả (${allClasses.length})` },
              { key: "ACTIVE", label: `Đang học (${allClasses.filter((c) => c.status === "ACTIVE").length})` },
              { key: "UPCOMING", label: `Sắp khai giảng (${allClasses.filter((c) => c.status === "UPCOMING").length})` },
              { key: "COMPLETED", label: `Đã hoàn thành (${allClasses.filter((c) => c.status === "COMPLETED").length})` },
            ]}
          />

          {progressQuery.isError && (
            <Alert type="error" showIcon title={getFriendlyErrorMessage(progressQuery.error, "Không tải được danh sách lớp học.")} />
          )}

          {progressQuery.isPending ? (
            <Skeleton active paragraph={{ rows: 4 }} />
          ) : filteredClasses.length === 0 ? (
            <Card className="rounded-2xl border-teal-100">
              <Empty description="Không có lớp học nào trong nhóm này." />
            </Card>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {filteredClasses.map((cls) => (
                <Card key={cls.id} className="rounded-2xl border-teal-100 shadow-2xs hover:border-teal-300 transition-colors">
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-[11px] font-semibold uppercase tracking-wide text-teal-600">{cls.subjectName || cls.courseTitle}</div>
                        <div className="text-base font-bold text-slate-900 break-words">{cls.name}</div>
                        {cls.courseTitle && <div className="text-xs text-slate-500">{cls.courseTitle}</div>}
                      </div>
                      {statusTag(cls.status)}
                    </div>

                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
                      <span>Tiến độ: <strong>{cls.program.completed}/{cls.program.total} buổi</strong></span>
                      <span>Chuyên cần: <strong>{cls.attendance.attendanceRate != null ? `${cls.attendance.attendanceRate}%` : "Chưa có"}</strong></span>
                      <span>Điểm tổng hợp: <strong className="text-teal-800">{cls.scores.current ?? "Chưa có"}</strong></span>
                    </div>

                    <div className="pt-2 border-t border-slate-100 flex items-center justify-between">
                      <span className="inline-flex items-center gap-1.5 text-xs text-slate-500">
                        <BookOutlined /> Chỉ đọc · Không thao tác thay con
                      </span>
                      <Link to={classLink(cls.id)}>
                        <Button type="primary" size="small" className="bg-teal-700 border-none rounded-lg" icon={<ArrowRightOutlined />} iconPosition="end">
                          Xem chi tiết
                        </Button>
                      </Link>
                    </div>
                  </div>
                </Card>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
