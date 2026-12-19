import { useState } from "react";
import { Alert, Button, Card, Input, Select, Space, Tag } from "antd";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { sessionKeys } from "../../services/session.service";
import { useAuthStore } from "../../stores/auth.store";
import { getFriendlyErrorMessage } from "../../utils/apiErrorMap";
import { UnitGoals } from "./CurriculumPanel";
import { learningApi, learningKeys, type SessionStudyContent } from "./learningApi";
import { ATTENDANCE_STATUS_LABELS, type AttendanceStatus } from "../../types/session";

type SessionData = Awaited<ReturnType<typeof learningApi.session>>;

export default function SessionLearningPanel({ sessionId, classId, studentId, editable = false }: {
  sessionId: string; classId?: string; studentId?: string; editable?: boolean;
}) {
  const userId = useAuthStore((state) => state.user?.userId);
  const query = useQuery({ queryKey: [...learningKeys, "lesson", userId, sessionId, studentId],
    queryFn: () => learningApi.session(sessionId, studentId), retry: false, refetchInterval: studentId ? 10_000 : false });
  if (query.isPending) return <Card loading />;
  if (query.isError) return <Alert type="error" showIcon title={getFriendlyErrorMessage(query.error, "Không tải được nội dung buổi học.")} />;
  const lesson = query.data;
  if (editable && classId && lesson.revision !== undefined) return <SessionLearningEditor key={`${lesson.id}:${lesson.revision}`} lesson={lesson} classId={classId} />;
  const content = lesson.content;
  return <section className="space-y-3 rounded-xl border border-teal-100 p-4">
    {studentId && <div className="flex flex-wrap items-center gap-2 text-sm text-slate-700">
      {lesson.startDatetime && <time dateTime={lesson.startDatetime}>{new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Ho_Chi_Minh" }).format(new Date(lesson.startDatetime))}</time>}
      <Tag>{lesson.attendance ? ATTENDANCE_STATUS_LABELS[lesson.attendance as AttendanceStatus] ?? "Chưa có dữ liệu điểm danh"
        : lesson.status === "SCHEDULED" ? "Buổi học chưa diễn ra" : "Chưa có kết quả điểm danh"}</Tag>
    </div>}
    {!content && <Alert type="info" showIcon title="Giáo viên chưa công bố nội dung buổi học." />}
    {content?.title && <h3 className="text-base font-semibold text-teal-900">{content.title}</h3>}
    {lesson.unit && <div>
      <h4 className="text-sm font-semibold">{[lesson.unit.chapter, lesson.unit.title].filter(Boolean).join(" · ")}</h4>
      <UnitGoals unit={lesson.unit} />
    </div>}
    {content?.content && <LearningText title="Nội dung giảng dạy" value={content.content} />}
    {content?.preparation && <LearningText title="Chuẩn bị trước buổi học" value={content.preparation} />}
    {content?.review && <LearningText title="Ôn tập sau buổi học" value={content.review} />}
  </section>;
}

function LearningText({ title, value }: { title: string; value: string }) {
  return <div><h4 className="mb-1 text-sm font-semibold">{title}</h4><p className="m-0 whitespace-pre-wrap text-slate-700">{value}</p></div>;
}

function SessionLearningEditor({ lesson, classId }: { lesson: SessionData; classId: string }) {
  const client = useQueryClient();
  const userId = useAuthStore((state) => state.user?.userId);
  const [form, setForm] = useState<SessionStudyContent>({ title: lesson.title, ...lesson.content });
  const [saved, setSaved] = useState<"draft" | "published">();
  const overview = useQuery({ queryKey: [...learningKeys, "overview", classId, userId, undefined], queryFn: () => learningApi.overview(classId), retry: false });
  const save = useMutation({ mutationFn: (publish: boolean) => learningApi.saveSession(lesson.id, { ...form, revision: lesson.revision ?? 0, publish }),
    onSuccess: async (_, publish) => {
      setSaved(publish ? "published" : "draft");
      await Promise.all([client.invalidateQueries({ queryKey: learningKeys }), client.invalidateQueries({ queryKey: sessionKeys.materials(lesson.id) })]);
    } });
  const selected = overview.data?.units.find((unit) => unit._id === form.curriculumUnitId);
  return <div className="space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <strong className="text-teal-900">Nội dung giảng dạy</strong>
      <Tag color={lesson.publishedAt ? "green" : "default"}>{lesson.publishedAt ? "Có bản công bố" : "Chưa công bố"}</Tag>
    </div>
    <label className="block">Tiêu đề nội dung<Input value={form.title ?? ""} maxLength={200} onChange={(event) => setForm({ ...form, title: event.target.value })} /></label>
    <label className="block">Chuyên đề
      <Select aria-label="Chuyên đề" className="w-full" allowClear placeholder="Chọn chuyên đề" value={form.curriculumUnitId || undefined}
        options={overview.data?.units.map((unit) => ({ label: [unit.chapter, `${unit.unitOrder}. ${unit.title}`].filter(Boolean).join(" · "), value: unit._id }))}
        onChange={(value: string | undefined) => setForm({ ...form, curriculumUnitId: value ?? null })} />
    </label>
    {overview.isError && <Alert type="warning" title="Không tải được danh sách chuyên đề." />}
    {selected && <div className="rounded-lg bg-teal-50 p-3"><strong>Mục tiêu học tập</strong><UnitGoals unit={selected} /></div>}
    {([ ["content", "Nội dung buổi học", 12000], ["preparation", "Chuẩn bị trước buổi học", 3000], ["review", "Ôn tập sau buổi học", 3000] ] as const).map(([key, label, limit]) =>
      <label className="block" key={key}>{label}<Input.TextArea value={form[key] ?? ""} maxLength={limit} rows={3}
        onChange={(event) => setForm({ ...form, [key]: event.target.value })} /></label>)}
    {save.error && <Alert type="error" showIcon title={getFriendlyErrorMessage(save.error, "Không thể lưu nội dung.")} />}
    {saved && <Alert type="success" showIcon title={saved === "published" ? "Đã công bố nội dung." : "Đã lưu bản nháp."} />}
    <Space wrap><Button disabled={save.isPending} onClick={() => save.mutate(false)}>Lưu bản nháp</Button>
      <Button type="primary" loading={save.isPending} onClick={() => save.mutate(true)}>Công bố nội dung</Button></Space>
  </div>;
}
