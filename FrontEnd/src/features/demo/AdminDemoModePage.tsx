import { useState } from "react";
import { Alert, Button, Card, Form, InputNumber, Select, Space, Table, Tag, Typography } from "antd";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Navigate } from "react-router-dom";
import { apiClient } from "../../api/apiClient";
import type { PagedResult } from "../../types/catalog";
import { adminUserService } from "../../services/adminUser.service";
import { getFriendlyErrorMessage } from "../../utils/apiErrorMap";
import { demoHistory, demoKey, demoLabels, demoParticipants, demoStatus, demoTime } from "./demoMode";

interface FormValues { controllerIds: string[]; durationMinutes: number; courseId?: string }

export default function AdminDemoModePage() {
  const client = useQueryClient();
  const [teacherSearch, setTeacherSearch] = useState("");
  const [courseSearch, setCourseSearch] = useState("");
  const [nextTeacher, setNextTeacher] = useState<string>();
  const [selected, setSelected] = useState<string>();
  const [page, setPage] = useState(1);
  const [participantsPage, setParticipantsPage] = useState(1);
  const query = useQuery({ queryKey: [...demoKey, "admin"], queryFn: demoStatus, refetchInterval: 5_000 });
  const demoEnabled = query.data?.enabled === true;
  const demo = query.data?.configured ? query.data : null;
  const teachers = useQuery({ queryKey: [...demoKey, "teachers", teacherSearch], queryFn: () =>
    adminUserService.listUsers({ role: "TEACHER", status: "ACTIVE", pageSize: 100, search: teacherSearch }), enabled: demoEnabled });
  const courses = useQuery({ queryKey: [...demoKey, "courses", courseSearch], enabled: demoEnabled && (!demo || demo.canChangeCourse === true),
    queryFn: () => apiClient<PagedResult<{ _id: string; title: string }>>(`/courses?pageSize=50&search=${encodeURIComponent(courseSearch)}`) });
  const history = useQuery({ queryKey: [...demoKey, "history", page], queryFn: () => demoHistory(page), enabled: demoEnabled, refetchInterval: 5_000 });
  const participantSession = selected ?? demo?.session?.id;
  const participants = useQuery({ queryKey: [...demoKey, "participants", participantSession, participantsPage],
    enabled: demoEnabled && Boolean(participantSession), queryFn: () => demoParticipants(participantSession!, participantsPage), refetchInterval: 5_000 });
  const refresh = () => client.invalidateQueries({ queryKey: demoKey });
  const save = useMutation({ mutationFn: (values: FormValues) => apiClient("/admin/demo-mode", {
    method: "PUT", body: JSON.stringify({ ...values, controllerIds: values.controllerIds ?? [] }),
  }), onSuccess: refresh });
  const prepare = useMutation({ mutationFn: (teacherId: string) => apiClient("/admin/demo-mode/prepare", {
    method: "POST", body: JSON.stringify({ teacherId }),
  }), onSuccess: async () => { setSelected(undefined); setParticipantsPage(1); setPage(1); await refresh(); } });
  const teacherOptions = teachers.data?.items.filter((item) => item.verificationStatus === "VERIFIED").map((item) => ({
    value: item.id, label: `${item.fullName || item.email} · ${item.email}`,
  })) ?? [];
  const courseOptions = (courses.data?.items ?? []).map((item) => ({ value: item._id, label: item.title }));
  if (demo?.courseId && !courseOptions.some((option) => option.value === demo.courseId)) {
    courseOptions.unshift({ value: demo.courseId, label: demo.courseTitle || demo.courseId });
  }
  const nameOf = (id?: string) => teacherOptions.find((item) => item.value === id)?.label ?? id ?? "—";
  const error = query.error || save.error || prepare.error || history.error || participants.error;
  if (query.isSuccess && !demoEnabled) return <Navigate to="/admin/classes" replace />;
  return <div className="space-y-4 pb-8">
    <Typography.Title level={2}>Quản lý lớp demo</Typography.Title>
    {error && <Alert type="error" showIcon title={getFriendlyErrorMessage(error, "Không thể cập nhật lớp demo.")} />}
    {query.isSuccess && <Card title={demo?.className ?? "Thiết lập lớp demo"}>
      {demo && <Space wrap className="mb-4">
        <Tag color={demo.state === "LIVE" ? "success" : "default"}>{demoLabels[demo.state]}</Tag>
        {demo.session && <span>Giáo viên phụ trách: {nameOf(demo.session.teacherId)}</span>}
      </Space>}
      <Form<FormValues> key={JSON.stringify([demo?.classId, demo?.controllerIds, demo?.durationMinutes])} layout="vertical"
        initialValues={{ courseId: demo?.courseId, controllerIds: demo?.controllerIds ?? [], durationMinutes: demo?.durationMinutes ?? 60 }}
        onFinish={(values) => save.mutate(values)}>
        <Form.Item name="courseId" label="Khóa học" rules={[{ required: true }]}
          extra={demo && (demo.canChangeCourse ? "Đổi khóa học sẽ tạo lớp demo mới cho danh sách học sinh hiện tại. Lịch sử buổi cũ vẫn xem được."
            : "Kết thúc buổi demo hiện tại để đổi khóa học.")}>
          <Select showSearch filterOption={false} onSearch={setCourseSearch} loading={courses.isFetching}
            disabled={Boolean(demo && !demo.canChangeCourse)} options={courseOptions} />
        </Form.Item>
        <Form.Item name="controllerIds" label="Giáo viên điều khiển" rules={demo ? [] : [{ required: true }]}>
          <Select mode="multiple" showSearch filterOption={false} onSearch={setTeacherSearch} loading={teachers.isFetching} options={teacherOptions} />
        </Form.Item>
        <Form.Item name="durationMinutes" label="Thời lượng mỗi buổi (phút)" rules={[{ required: true, type: "integer", min: 15, max: 180 }]}>
          <InputNumber min={15} max={180} />
        </Form.Item>
        <Button type="primary" htmlType="submit" loading={save.isPending}>Lưu cấu hình</Button>
      </Form>
    </Card>}
    {demo && <Card title="Lịch sử buổi demo">
      {demo.canPrepare && <Space wrap className="mb-3">
        <Select aria-label="Giáo viên phụ trách buổi tiếp theo" placeholder="Chọn giáo viên cho buổi tiếp theo" value={nextTeacher}
          onChange={setNextTeacher} className="min-w-60" options={(demo.controllerIds ?? []).map((id) => ({ value: id, label: nameOf(id) }))} />
        <Button loading={prepare.isPending} disabled={!nextTeacher || !demo.controllerIds?.includes(nextTeacher)}
          onClick={() => nextTeacher && prepare.mutate(nextTeacher)}>Chuẩn bị buổi tiếp theo</Button>
      </Space>}
      <Table rowKey="id" dataSource={history.data?.items ?? []} pagination={{ current: page, total: history.data?.total, onChange: setPage, pageSize: 20, showSizeChanger: false }}
        columns={[
          { title: "Giáo viên", render: (_, row) => nameOf(row.teacherId) },
          { title: "Bắt đầu", render: (_, row) => row.actualStartAt ? demoTime(row.actualStartAt) : "—" },
          { title: "Kết thúc", render: (_, row) => row.actualEndAt ? demoTime(row.actualEndAt) : "—" },
          { title: "Trạng thái", render: (_, row) => row.status === "WAITING" ? "Chưa bắt đầu" : row.roomState === "LIVE" ? "LIVE" : row.roomState === "ENDED" || row.status === "CANCELLED" ? "Đã kết thúc" : "Đang xử lý" },
          { title: "Tham gia", render: (_, row) => <Button onClick={() => { setSelected(row.id); setParticipantsPage(1); }}>Xem học sinh</Button> },
        ]} />
    </Card>}
    {participantSession && <Card title={selected ? "Học sinh của buổi đã chọn" : "Học sinh của buổi hiện tại"}>
      <Table rowKey="_id" dataSource={participants.data?.items ?? []} pagination={{ current: participantsPage,
        total: participants.data?.total, onChange: setParticipantsPage, pageSize: 20, showSizeChanger: false }} columns={[
        { title: "Học sinh", render: (_, row) => row.studentId?.studentProfile?.fullName ?? "—" },
        { title: "Kết nối", render: (_, row) => row.isCurrentlyConnected ? "Trong phòng" : "Đã rời" },
        { title: "Điểm danh", render: (_, row) => `${row.attendancePercentage ?? 0}%` },
      ]} />
    </Card>}
  </div>;
}
