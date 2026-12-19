import { Alert, Button, Card, Collapse, Tag } from "antd";
import { useQuery } from "@tanstack/react-query";
import { FetchError } from "../../api/apiClient";
import { useAuthStore } from "../../stores/auth.store";
import { getFriendlyErrorMessage } from "../../utils/apiErrorMap";
import { learningApi, learningKeys, type CurriculumUnit, type PlannedLearningSession } from "./learningApi";

export function UnitGoals({ unit }: { unit: CurriculumUnit }) {
  return <div className="space-y-2">
    {unit.learningObjectives && <p className="m-0 whitespace-pre-wrap">{unit.learningObjectives}</p>}
    {Boolean(unit.objectives?.length) && <ul className="my-1 pl-5">{unit.objectives?.map((entry) => <li key={entry._id}>{entry.title}</li>)}</ul>}
    {Boolean(unit.skills?.length) && <div className="flex flex-wrap items-center gap-1">
      <span className="mr-1 text-sm font-semibold text-teal-900">Kỹ năng</span>
      {unit.skills?.map((skill) => <Tag color="cyan" key={skill.skillId}>{skill.name}</Tag>)}
    </div>}
  </div>;
}

function UnitList({ units, sessions, openLesson }: {
  units: (CurriculumUnit & { sessions?: PlannedLearningSession[] })[];
  sessions?: PlannedLearningSession[];
  openLesson?: (id: string, title: string) => void;
}) {
  return <div className="space-y-4">
    {!units.length && <p className="text-slate-600">Chưa có chuyên đề trong đề cương.</p>}
    {units.map((unit, index) => <section key={unit._id} className="space-y-2">
      {unit.chapter && (index === 0 || unit.chapter !== units[index - 1].chapter) &&
        <h3 className="mb-2 rounded-lg bg-teal-50 px-3 py-2 text-base font-semibold text-teal-900">{unit.chapter}</h3>}
      <div className="rounded-xl border border-teal-100 px-3 py-3">
        <h4 className="mb-1 text-sm font-semibold text-slate-900">{unit.unitOrder}. {unit.title}</h4>
        {unit.expectedSessions && <div className="text-sm text-slate-600">Dự kiến {unit.expectedSessions} buổi</div>}
        {unit.description && <p className="mb-2 whitespace-pre-wrap">{unit.description}</p>}
        {Boolean(unit.topics?.length) && <ul className="my-2 pl-5">{unit.topics?.map((topic, i) => <li key={`${i}:${topic}`}>{topic}</li>)}</ul>}
        <UnitGoals unit={unit} />
        {Boolean(unit.sessions?.length) && <Lessons sessions={unit.sessions!} openLesson={openLesson} />}
      </div>
    </section>)}
    {Boolean(sessions?.length) && <section><h4 className="text-sm font-semibold">Buổi học chưa gắn chuyên đề</h4>
      <Lessons sessions={sessions!} openLesson={openLesson} />
    </section>}
  </div>;
}

const attendanceLabels: Record<string, string> = { PRESENT: "Có mặt", ABSENT: "Vắng", LATE: "Đi muộn", EXCUSED: "Vắng có phép" };

function Lessons({ sessions, openLesson }: { sessions: PlannedLearningSession[]; openLesson?: (id: string, title: string) => void }) {
  return <ul className="mb-0 mt-2 list-none divide-y divide-teal-50 p-0">
    {sessions.map((session) => <li className="space-y-1 py-2" key={session.id}>
      <div className="flex flex-wrap items-center gap-2">
        {openLesson ? <Button type="link" className="!h-auto !whitespace-normal !p-0 text-left" onClick={() => openLesson(session.id, session.title)}>{session.title}</Button>
          : <strong>{session.title}</strong>}
        {session.status === "COMPLETED" && <Tag>Đã diễn ra</Tag>}
        {session.attendance && <Tag color="cyan">{attendanceLabels[session.attendance] || session.attendance}</Tag>}
        {session.materialsCount > 0 && <span className="text-xs text-slate-600">{session.materialsCount} tài liệu</span>}
      </div>
      {session.status === "COMPLETED" && session.taughtContent && <p className="m-0 whitespace-pre-wrap text-sm text-slate-700">{session.taughtContent}</p>}
    </li>)}
  </ul>;
}

export function ClassSyllabusContent({ classId }: { classId: string }) {
  const userId = useAuthStore((state) => state.user?.userId);
  const query = useQuery({ queryKey: [...learningKeys, "syllabus", classId, userId], queryFn: () => learningApi.syllabus(classId), retry: false });
  if (query.isPending) return <Card loading />;
  if (query.error instanceof FetchError && query.error.code === "CLASS_SYLLABUS_SNAPSHOT_NOT_FOUND") {
    return <Alert type="info" showIcon title="Lớp chưa được gắn đề cương." />;
  }
  if (query.isError) return <Alert type="error" showIcon title={getFriendlyErrorMessage(query.error, "Không tải được đề cương.")}
    action={<Button onClick={() => void query.refetch()}>Thử lại</Button>} />;
  return <div className="space-y-3">
    <div className="flex flex-wrap items-center gap-2"><strong>{query.data.title}</strong><Tag>Phiên bản {query.data.versionNumber}</Tag></div>
    {query.data.summary && <p>{query.data.summary}</p>}
    <UnitList units={query.data.units} />
  </div>;
}

export function CurriculumOverviewPanel({ classId, studentId, openLesson }: {
  classId: string; studentId?: string; openLesson?: (id: string, title: string) => void;
}) {
  return <Collapse items={[{ key: "overview", label: "Đề cương và nội dung buổi học", children: <CurriculumOverviewBody classId={classId} studentId={studentId} openLesson={openLesson} /> }]} />;
}

function CurriculumOverviewBody({ classId, studentId, openLesson }: {
  classId: string; studentId?: string; openLesson?: (id: string, title: string) => void;
}) {
  const userId = useAuthStore((state) => state.user?.userId);
  const query = useQuery({ queryKey: [...learningKeys, "overview", classId, userId, studentId],
    queryFn: () => learningApi.overview(classId, studentId), retry: false, refetchInterval: studentId ? 10_000 : false });
  if (query.isPending) return <Card loading />;
  if (query.isError) return <Alert type="error" showIcon title={getFriendlyErrorMessage(query.error, "Không tải được nội dung lớp.")} />;
  const { syllabusVersion, units, unmappedSessions, progress } = query.data;
  return <div className="space-y-3">
    {syllabusVersion ? <div className="flex flex-wrap items-center gap-2"><strong>{syllabusVersion.title}</strong><Tag>Phiên bản {syllabusVersion.versionNumber}</Tag></div>
      : <Alert type="info" showIcon title="Lớp chưa được gắn đề cương." />}
    {progress && <div className="text-sm text-teal-900">Đã diễn ra {progress.completed}/{progress.total} buổi</div>}
    <UnitList units={units} sessions={unmappedSessions} openLesson={openLesson} />
  </div>;
}
