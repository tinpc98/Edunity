import { useState } from "react";
import { Alert, Button, Card, Collapse, Form, Input, InputNumber, Modal, Popconfirm, Select, Space, Tag } from "antd";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FetchError } from "../../api/apiClient";
import { useAuthStore } from "../../stores/auth.store";
import { getFriendlyErrorMessage } from "../../utils/apiErrorMap";
import { ClassSyllabusContent, UnitGoals } from "./CurriculumPanel";
import { learningApi, learningKeys, type CurriculumUnit, type UnitUpdate, type Version } from "./learningApi";

const statusNames = { DRAFT: "Bản nháp", PUBLISHED: "Đã công bố", ARCHIVED: "Lưu trữ" };

export default function AdminSyllabusPanel({ courseId, subjectId }: { courseId: string; subjectId: string }) {
  const client = useQueryClient();
  const [selected, setSelected] = useState<string>();
  const [createMode, setCreateMode] = useState<"new" | "clone">();
  const [title, setTitle] = useState("");
  const versions = useQuery({ queryKey: [...learningKeys, "admin-versions", courseId], queryFn: () => learningApi.versions(courseId) });
  const id = selected || versions.data?.versions[0]?._id;
  const detail = useQuery({ queryKey: [...learningKeys, "admin-version", courseId, id], queryFn: () => learningApi.version(courseId, id!), enabled: Boolean(id) });
  const refresh = () => client.invalidateQueries({ queryKey: learningKeys });
  const create = useMutation({ mutationFn: () => learningApi.createVersion(courseId, { title, ...(createMode === "clone" && { cloneFromVersionId: id }) }),
    onSuccess: async (version) => { setSelected(version._id); setCreateMode(undefined); setTitle(""); await refresh(); } });
  const transition = useMutation({ mutationFn: (action: "publish" | "archive") => learningApi.transition(courseId, id!, action), onSuccess: refresh });
  const error = versions.error || detail.error || create.error || transition.error;
  return <Card size="small" title="Phiên bản đề cương" className="border-teal-100">
    <div className="space-y-3">
      {error && <Alert showIcon type="error" title={getFriendlyErrorMessage(error, "Không thể cập nhật đề cương.")} />}
      <Space wrap>
        <Select aria-label="Phiên bản đề cương" loading={versions.isPending} value={id} style={{ minWidth: 195 }} placeholder="Chọn phiên bản"
          options={versions.data?.versions.map((version) => ({ value: version._id, label: `v${version.versionNumber} · ${statusNames[version.status]} · ${version.title}` }))}
          onChange={setSelected} />
        <Button onClick={() => { setTitle(""); setCreateMode("new"); }}>Tạo bản nháp</Button>
        {detail.data && <Button onClick={() => { setTitle(`${detail.data.title} (bản nháp)`); setCreateMode("clone"); }}>Sao chép phiên bản</Button>}
      </Space>
      {detail.isSuccess && <>
        <Space wrap><Tag color={detail.data.status === "PUBLISHED" ? "green" : "default"}>{statusNames[detail.data.status]}</Tag>
          {detail.data.status === "DRAFT" && <Popconfirm title="Công bố phiên bản đề cương này?" onConfirm={() => transition.mutateAsync("publish")}>
            <Button type="primary" loading={transition.isPending}>Công bố đề cương</Button>
          </Popconfirm>}
          {detail.data.status === "PUBLISHED" && <Popconfirm title="Lưu trữ phiên bản đề cương này?" onConfirm={() => transition.mutateAsync("archive")}>
            <Button loading={transition.isPending}>Lưu trữ phiên bản</Button>
          </Popconfirm>}
        </Space>
        <VersionUnits key={detail.data._id} version={detail.data} courseId={courseId} subjectId={subjectId} />
      </>}
      {!id && !versions.isPending && <p>Khóa học chưa có phiên bản đề cương.</p>}
      <Modal title={createMode === "clone" ? "Sao chép phiên bản" : "Tạo phiên bản đề cương"} open={Boolean(createMode)}
        onCancel={() => setCreateMode(undefined)} okText="Tạo phiên bản" cancelText="Hủy" confirmLoading={create.isPending}
        okButtonProps={{ disabled: !title.trim() }} onOk={() => create.mutate()}>
        <label className="block">Tên phiên bản<Input value={title} maxLength={250} onChange={(event) => setTitle(event.target.value)} /></label>
        {create.error && <Alert type="error" title={getFriendlyErrorMessage(create.error, "Không thể tạo phiên bản.")} />}
      </Modal>
    </div>
  </Card>;
}

function VersionUnits({ version, courseId, subjectId }: { version: Version & { units: CurriculumUnit[] }; courseId: string; subjectId: string }) {
  const client = useQueryClient();
  const [editing, setEditing] = useState<CurriculumUnit | "new">();
  const editable = version.status === "DRAFT";
  const refresh = () => client.invalidateQueries({ queryKey: learningKeys });
  const update = useMutation({ mutationFn: (values: { title: string; summary?: string }) => learningApi.updateVersion(courseId, version._id, values), onSuccess: refresh });
  const remove = useMutation({ mutationFn: (id: string) => learningApi.deleteUnit(courseId, version._id, id), onSuccess: refresh });
  const error = update.error || remove.error;
  return <div className="space-y-3">
    {editable ? <Form layout="vertical" initialValues={{ title: version.title, summary: version.summary }} onFinish={update.mutate}>
      <Form.Item name="title" label="Tiêu đề đề cương" rules={[{ required: true, whitespace: true }]}><Input maxLength={250} /></Form.Item>
      <Form.Item name="summary" label="Tóm tắt"><Input.TextArea rows={2} /></Form.Item>
      <Button htmlType="submit" loading={update.isPending}>Lưu tiêu đề và tóm tắt</Button>
    </Form> : version.summary && <p>{version.summary}</p>}
    {error && <Alert showIcon type="error" title={getFriendlyErrorMessage(error, "Không thể lưu đề cương.")} />}
    {version.units.map((unit) => <div key={unit._id} className="rounded-lg border border-teal-100 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <strong>{[unit.chapter, `${unit.unitOrder}. ${unit.title}`].filter(Boolean).join(" · ")}</strong>
        {editable && <Space wrap><Button size="small" onClick={() => setEditing(unit)}>Sửa chuyên đề</Button>
          <Popconfirm title="Xóa chuyên đề khỏi bản nháp?" onConfirm={() => remove.mutateAsync(unit._id)}>
            <Button size="small" danger loading={remove.isPending}>Xóa chuyên đề</Button>
          </Popconfirm>
        </Space>}
      </div>
      {unit.description && <p>{unit.description}</p>}
      <UnitGoals unit={unit} />
    </div>)}
    {editable && <Button onClick={() => setEditing("new")}>Thêm chuyên đề</Button>}
    {editing && <UnitEditor key={editing === "new" ? "new" : editing._id} unit={editing === "new" ? undefined : editing}
      courseId={courseId} versionId={version._id} subjectId={subjectId} onClose={() => setEditing(undefined)} />}
  </div>;
}

function UnitEditor({ unit, courseId, versionId, subjectId, onClose }: {
  unit?: CurriculumUnit; courseId: string; versionId: string; subjectId: string; onClose: () => void;
}) {
  const client = useQueryClient();
  const [form] = Form.useForm<UnitUpdate & { topicText?: string }>();
  const [skillName, setSkillName] = useState("");
  const skillsKey = [...learningKeys, "skills", subjectId];
  const skills = useQuery({ queryKey: skillsKey, queryFn: () => learningApi.skills(subjectId), enabled: Boolean(subjectId) });
  const addSkill = useMutation({ mutationFn: () => learningApi.addSkill(subjectId, skillName), onSuccess: async () => {
    setSkillName(""); await client.invalidateQueries({ queryKey: skillsKey });
  } });
  const save = useMutation({ mutationFn: ({ topicText, ...values }: UnitUpdate & { topicText?: string }) =>
    learningApi.saveUnit(courseId, versionId, { ...values, topics: topicText?.split("\n") || [] }, unit?._id),
    onSuccess: async () => { await client.invalidateQueries({ queryKey: learningKeys }); onClose(); } });
  const error = save.error || addSkill.error || skills.error;
  return <Modal title={unit ? "Sửa chuyên đề" : "Thêm chuyên đề"} open onCancel={onClose} onOk={() => form.submit()}
    okText="Lưu chuyên đề" cancelText="Hủy" confirmLoading={save.isPending}>
    <Form form={form} layout="vertical" onFinish={save.mutate} initialValues={{
      ...unit, objectives: unit?.objectives?.map((item) => ({ id: item._id, title: item.title })) || [],
      skillIds: unit?.skills?.map((item) => item.skillId) || [], topicText: unit?.topics?.join("\n"),
    }}>
      <Form.Item name="chapter" label="Tên chương"><Input maxLength={200} /></Form.Item>
      <Form.Item name="title" label="Tên chuyên đề" rules={[{ required: true, whitespace: true }]}><Input maxLength={200} /></Form.Item>
      <Space wrap align="start">
        <Form.Item name="unitOrder" label="Thứ tự"><InputNumber min={1} precision={0} /></Form.Item>
        <Form.Item name="expectedSessions" label="Số buổi dự kiến"><InputNumber min={1} max={366} precision={0} /></Form.Item>
      </Space>
      <Form.Item name="description" label="Nội dung kiến thức"><Input.TextArea rows={2} /></Form.Item>
      <Form.Item name="topicText" label="Chủ đề, mỗi dòng một mục"><Input.TextArea rows={2} /></Form.Item>
      <Form.Item name="learningObjectives" label="Mô tả mục tiêu"><Input.TextArea rows={2} /></Form.Item>
      <Form.List name="objectives">{(fields, { add, remove }) => <div className="mb-4 space-y-2">
        {fields.map(({ key, name }) => <div key={key} className="flex items-start gap-2">
          <Form.Item name={[name, "id"]} hidden><Input /></Form.Item>
          <Form.Item className="!mb-0 flex-1" name={[name, "title"]} rules={[{ required: true, whitespace: true }]}>
            <Input aria-label={`Mục tiêu ${name + 1}`} placeholder={`Mục tiêu ${name + 1}`} maxLength={300} />
          </Form.Item>
          <Button onClick={() => remove(name)}>Xóa mục tiêu</Button>
        </div>)}
        <Button type="dashed" onClick={() => add({ title: "" })}>Thêm mục tiêu</Button>
      </div>}</Form.List>
      <Form.Item name="skillIds" label="Kỹ năng của môn học">
        <Select mode="multiple" placeholder="Chọn kỹ năng" options={skills.data?.learningSkills?.map((item) => ({ value: item._id, label: item.name }))} />
      </Form.Item>
      <Space.Compact className="w-full">
        <Input aria-label="Tên kỹ năng mới" placeholder="Tên kỹ năng mới" value={skillName} maxLength={120} onChange={(event) => setSkillName(event.target.value)} />
        <Button disabled={!skillName.trim() || !subjectId} loading={addSkill.isPending} onClick={() => addSkill.mutate()}>Thêm vào môn</Button>
      </Space.Compact>
      {error && <Alert className="mt-3" type="error" showIcon title={getFriendlyErrorMessage(error, "Không thể lưu chuyên đề.")} />}
    </Form>
  </Modal>;
}

export function AdminClassSyllabus({ classId, courseId }: { classId: string; courseId: string }) {
  return <Collapse items={[{ key: "syllabus", label: "Đề cương cố định của lớp", children: <ClassSnapshot classId={classId} courseId={courseId} /> }]} />;
}

function ClassSnapshot({ classId, courseId }: { classId: string; courseId: string }) {
  const client = useQueryClient();
  const userId = useAuthStore((state) => state.user?.userId);
  const [versionId, setVersionId] = useState<string>();
  const current = useQuery({ queryKey: [...learningKeys, "syllabus", classId, userId], queryFn: () => learningApi.syllabus(classId), retry: false });
  const missing = current.error instanceof FetchError && current.error.code === "CLASS_SYLLABUS_SNAPSHOT_NOT_FOUND";
  const versions = useQuery({ queryKey: [...learningKeys, "admin-versions", courseId], queryFn: () => learningApi.versions(courseId), enabled: missing && Boolean(courseId) });
  const attach = useMutation({ mutationFn: (id: string) => learningApi.attach(classId, id), onSuccess: () => client.invalidateQueries({ queryKey: learningKeys }) });
  return <div className="space-y-3"><ClassSyllabusContent classId={classId} />
    {missing && <Space wrap>
      <Select aria-label="Chọn đề cương cố định" style={{ minWidth: 230 }} value={versionId} loading={versions.isPending}
        options={versions.data?.versions.filter((version) => version.status !== "DRAFT").map((version) => ({ label: `v${version.versionNumber} · ${version.title}`, value: version._id }))}
        onChange={setVersionId} placeholder="Chọn phiên bản đã công bố" />
      <Button type="primary" loading={attach.isPending} disabled={!versionId} onClick={() => { if (versionId) attach.mutate(versionId); }}>Gắn đề cương</Button>
    </Space>}
    {(versions.error || attach.error) && <Alert showIcon type="error" title={getFriendlyErrorMessage(versions.error || attach.error, "Không thể gắn đề cương.")} />}
  </div>;
}
