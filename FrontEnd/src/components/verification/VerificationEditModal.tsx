import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, App, Button, Checkbox, Form, Input, InputNumber, Modal, Select, Upload } from "antd";
import type { UploadFile } from "antd";
import { PlusOutlined, UploadOutlined } from "@ant-design/icons";
import dayjs from "dayjs";
import { FetchError } from "../../api/apiClient";
import { invalidateTeacherVerificationState, teacherVerificationKeys } from "../../hooks/useTeacherVerification";
import { catalogKeys, catalogService } from "../../services/catalog.service";
import { teacherVerificationService } from "../../services/teacherVerification.service";
import { useAuthStore } from "../../stores/auth.store";
import { GRADE_LEVEL_LABELS, SUPPORTED_GRADE_LEVELS } from "../../types/catalog";
import { TEACHER_DEGREE_LABELS } from "../../types/teacherVerification";
import type {
  DocumentType,
  FileSide,
  SubmitVerificationRequest,
  TeacherVerificationStatus,
  TeachingProfile,
} from "../../types/teacherVerification";
import { getFriendlyErrorMessage } from "../../utils/apiErrorMap";
import { PRIVATE_DOCUMENT_ACCEPT, validatePrivateDocument } from "../../utils/fileValidation";
import { toIdentityPayload, type IdentityFormValues } from "../../utils/identityPayload";
import { groupVerificationSubmissions } from "../../utils/verificationSubmissions";
import PrivateDocumentCard from "../common/PrivateDocumentCard";
import IdentityFields from "./IdentityFields";

interface EditValues {
  fullName: string;
  biography?: string;
  qualificationSummary?: string;
  identity?: IdentityFormValues;
  teachingProfile?: TeachingProfile;
}

const cccdSides = [
  { side: "FRONT", label: "Mặt trước CCCD" },
  { side: "BACK", label: "Mặt sau CCCD" },
] as const;

export default function VerificationEditModal({
  dossier,
  onClose,
}: {
  dossier: TeacherVerificationStatus;
  onClose: () => void;
}) {
  const { message } = App.useApp();
  const { user, updateUser } = useAuthStore();
  const queryClient = useQueryClient();
  const [form] = Form.useForm<EditValues>();
  const [newIdentityFiles, setNewIdentityFiles] = useState<Partial<Record<"FRONT" | "BACK", File>>>({});
  const [removedQualifications, setRemovedQualifications] = useState<string[]>([]);
  const [newDiplomaFile, setNewDiplomaFile] = useState<UploadFile[]>([]);
  const [newQualifications, setNewQualifications] = useState<UploadFile[]>([]);
  const [editIdentity, setEditIdentity] = useState(false);
  const [editTeaching, setEditTeaching] = useState(Boolean(dossier.teachingProfile));
  const pending = dossier.verificationStatus === "PENDING";
  const rejected = dossier.verificationStatus === "REJECTED";
  const revision = dossier.verificationRevision ?? 0;
  const previous = groupVerificationSubmissions(dossier.documents).find(
    (submission) => submission.status === dossier.verificationStatus &&
      (submission.documents[0]?.verificationRevision ?? 0) === revision
  );
  const identityFiles = previous?.documents.find((doc) => doc.documentType === "IDENTITY")?.files ?? [];
  const qualifications = previous?.documents
    .filter((doc) => doc.documentType === "QUALIFICATION")
    .flatMap((doc) => doc.files) ?? [];
  const keptQualifications = qualifications.filter((file) => file.url && !removedQualifications.includes(file.storageKey));
  const hasKeptDiploma = keptQualifications.some((file) => file.qualificationEvidenceType === "GRADUATION_DIPLOMA");
  const oldIdentityFile = (side: "FRONT" | "BACK") => identityFiles.find((file) => file.side === side && file.url);
  const needsIdentity = !dossier.identity || cccdSides.some(({ side }) => newIdentityFiles[side] || !oldIdentityFile(side));
  const showIdentity = needsIdentity || editIdentity;
  const identity = dossier.identity;

  const { data: subjectOptions = [] } = useQuery({
    queryKey: catalogKeys.teachingSubjects(),
    queryFn: () => catalogService.getTeachingSubjectOptions(),
    enabled: editTeaching,
  });

  const checkFile = (file: File) => {
    const error = validatePrivateDocument(file);
    if (error) message.error(error);
    return !error;
  };

  const mutation = useMutation({
    mutationFn: async (values: EditValues) => {
      const upload = async (
        purpose: DocumentType,
        file: File,
        side: FileSide,
        qualificationEvidenceType?: "GRADUATION_DIPLOMA" | "PROFESSIONAL_CERTIFICATE",
      ) => {
        const { storageKey, mimeType } = await teacherVerificationService.uploadPrivateFile(
          purpose, file, pending ? revision : undefined
        );
        return { storageKey, mimeType, side, ...(qualificationEvidenceType ? { qualificationEvidenceType } : {}) };
      };
      const cccd = await Promise.all(cccdSides.map(async ({ side, label }) => {
        const replacement = newIdentityFiles[side];
        if (replacement) return upload("IDENTITY", replacement, side);
        const original = oldIdentityFile(side);
        if (!original) throw new Error(`Vui lòng tải lên ${label.toLocaleLowerCase("vi")}.`);
        return { storageKey: original.storageKey, side, mimeType: original.mimeType };
      }));
      const addedDiploma = newDiplomaFile[0]?.originFileObj
        ? await upload("QUALIFICATION", newDiplomaFile[0].originFileObj, "SINGLE", "GRADUATION_DIPLOMA")
        : null;
      const addedCertificates = await Promise.all(newQualifications.map(({ originFileObj }) =>
        upload("QUALIFICATION", originFileObj!, "SINGLE", "PROFESSIONAL_CERTIFICATE")
      ));
      const payload: SubmitVerificationRequest = {
        verificationRevision: pending || rejected ? revision : undefined,
        documents: [
          { documentType: "IDENTITY", files: cccd },
          {
            documentType: "QUALIFICATION",
            files: [
              ...keptQualifications.map(({ storageKey, side, mimeType, qualificationEvidenceType }) => ({
                storageKey, side, mimeType, qualificationEvidenceType,
              })),
              ...(addedDiploma ? [addedDiploma] : []),
              ...addedCertificates,
            ],
          },
        ],
        identity: showIdentity && values.identity ? toIdentityPayload(values.identity) : undefined,
        fullName: values.fullName.trim() === dossier.fullName ? undefined : values.fullName.trim(),
        qualificationSummary: values.qualificationSummary ?? "",
        biography: values.biography ?? "",
        teachingProfile: editTeaching ? values.teachingProfile : undefined,
      };
      return pending
        ? teacherVerificationService.updatePendingVerification(payload)
        : teacherVerificationService.submitVerification(payload);
    },
    onSuccess: (updated) => {
      queryClient.setQueryData(teacherVerificationKeys.my(user?.userId), updated);
      updateUser({ fullName: updated.fullName });
      void invalidateTeacherVerificationState(queryClient, user?.userId);
      message.success(pending ? "Đã gửi bản cập nhật. Hồ sơ đang chờ duyệt." : "Đã gửi hồ sơ xác minh để xét duyệt.");
      onClose();
    },
    onError: (error) => {
      message.error(getFriendlyErrorMessage(error, "Gửi hồ sơ xác minh thất bại."));
      if (error instanceof FetchError && ["VERIFICATION_SUBMISSION_CONFLICT", "VERIFICATION_PENDING", "ALREADY_VERIFIED"].includes(error.code ?? "")) {
        void invalidateTeacherVerificationState(queryClient, user?.userId);
        onClose();
      }
    },
  });

  const title = pending ? "Chỉnh sửa hồ sơ chờ duyệt" : rejected ? "Cập nhật và nộp lại hồ sơ" : "Nộp hồ sơ xác minh";
  const hasRequiredFiles = cccdSides.every(({ side }) => newIdentityFiles[side] || oldIdentityFile(side)) &&
    (hasKeptDiploma || newDiplomaFile.length > 0) &&
    keptQualifications.length + newDiplomaFile.length + newQualifications.length > 0;

  return (
    <Modal
      open
      title={title}
      onCancel={() => !mutation.isPending && onClose()}
      onOk={() => form.submit()}
      okText={pending ? "Lưu và gửi bản cập nhật" : "Gửi hồ sơ xác minh"}
      cancelText="Hủy"
      okButtonProps={{ disabled: !hasRequiredFiles }}
      cancelButtonProps={{ disabled: mutation.isPending }}
      confirmLoading={mutation.isPending}
      maskClosable={false}
      width={760}
    >
      <Form
        form={form}
        layout="vertical"
        disabled={mutation.isPending}
        initialValues={{
          fullName: dossier.fullName,
          qualificationSummary: dossier.qualificationSummary,
          biography: dossier.biography,
          teachingProfile: dossier.teachingProfile ?? { certificates: [], subjects: [], gradeLevels: [] },
          identity: identity && {
            fullName: identity.fullName,
            dateOfBirth: dayjs(identity.dateOfBirth),
            issueDate: identity.issueDate ? dayjs(identity.issueDate) : null,
            expiryDate: identity.expiryDate ? dayjs(identity.expiryDate) : null,
          },
        }}
        onFinish={(values) => mutation.mutate(values)}
      >
        {rejected && dossier.reviewNote && <p className="mb-4 text-rose-700">Lý do từ chối: {dossier.reviewNote}</p>}
        <Form.Item name="fullName" label="Tên hiển thị trên website" rules={[{ required: true, whitespace: true, max: 120 }]}>
          <Input maxLength={120} />
        </Form.Item>
        <Form.Item name="qualificationSummary" label="Tóm tắt chuyên môn">
          <Input maxLength={2000} />
        </Form.Item>
        <Form.Item name="biography" label="Tiểu sử và phương pháp giảng dạy">
          <Input.TextArea rows={3} maxLength={5000} />
        </Form.Item>

        <section className="mb-5 space-y-3 rounded-xl border border-slate-200 p-4">
          <h3 className="font-semibold text-slate-800">Căn cước công dân</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            {cccdSides.map(({ side, label }) => {
              const original = oldIdentityFile(side);
              const replacement = newIdentityFiles[side];
              return (
                <div key={side} className="min-w-0 space-y-2">
                  {original && !replacement && <PrivateDocumentCard file={original} title={label} variant="row" />}
                  <Upload
                    accept={PRIVATE_DOCUMENT_ACCEPT}
                    beforeUpload={(file) => {
                      if (checkFile(file)) setNewIdentityFiles((files) => ({ ...files, [side]: file }));
                      return Upload.LIST_IGNORE;
                    }}
                    showUploadList={false}
                  >
                    <Button icon={<UploadOutlined />}>{original ? `Thay ${label.toLocaleLowerCase("vi")}` : `Tải ${label.toLocaleLowerCase("vi")}`}</Button>
                  </Upload>
                  {replacement && (
                    <div className="text-sm break-all">
                      {replacement.name}{" "}
                      <Button type="link" size="small" onClick={() => setNewIdentityFiles((files) => ({ ...files, [side]: undefined }))}>
                        Hủy thay tệp
                      </Button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          {identity && !needsIdentity && (
            <Checkbox checked={editIdentity} onChange={(event) => setEditIdentity(event.target.checked)}>
              Chỉnh sửa thông tin trên CCCD
            </Checkbox>
          )}
          {showIdentity && <IdentityFields frontImage={newIdentityFiles.FRONT} />}
        </section>

        <section className="mb-5 space-y-3 rounded-xl border border-slate-200 p-4">
          <h3 className="font-semibold text-slate-800">Bằng tốt nghiệp và chứng chỉ bổ sung</h3>
          <p className="text-sm text-slate-600">Bằng tốt nghiệp là minh chứng bắt buộc về trình độ học vấn. Chứng chỉ chuyên môn chỉ là tài liệu bổ sung; thẻ sinh viên không thay thế bằng tốt nghiệp. Các giấy tờ lịch sử được giữ nguyên.</p>
          {qualifications.map((file, index) => {
            if (!file.url) return null;
            const removed = removedQualifications.includes(file.storageKey);
            const fileTitle = file.qualificationEvidenceType === "GRADUATION_DIPLOMA"
              ? "Bằng tốt nghiệp"
              : file.qualificationEvidenceType === "PROFESSIONAL_CERTIFICATE"
                ? "Chứng chỉ chuyên môn"
                : `Giấy tờ lịch sử chưa phân loại ${index + 1}`;
            return (
              <div key={file.storageKey} className="flex flex-wrap items-center gap-2">
                {!removed && <div className="min-w-0 flex-1"><PrivateDocumentCard file={file} title={fileTitle} variant="row" /></div>}
                <Button size="small" danger={!removed} onClick={() => setRemovedQualifications((keys) => removed
                  ? keys.filter((key) => key !== file.storageKey)
                  : [...keys, file.storageKey])}>
                  {removed ? `Giữ lại giấy tờ ${index + 1}` : `Bỏ giấy tờ ${index + 1}`}
                </Button>
              </div>
            );
          })}
          {!hasKeptDiploma && (
            <Alert
              type="warning"
              showIcon
              title="Cần bổ sung bằng tốt nghiệp"
              description="Hồ sơ đang lưu chưa có tệp được phân loại là bằng tốt nghiệp. Tải bằng tốt nghiệp lên để gửi; giấy tờ cũ vẫn được bảo toàn trong lịch sử."
            />
          )}
          <Upload
            accept={PRIVATE_DOCUMENT_ACCEPT}
            maxCount={1}
            fileList={newDiplomaFile}
            beforeUpload={(file) => checkFile(file) ? false : Upload.LIST_IGNORE}
            onChange={({ fileList }) => setNewDiplomaFile(fileList.slice(-1))}
          >
            <Button icon={<UploadOutlined />}>{hasKeptDiploma ? "Thay / bổ sung bằng tốt nghiệp" : "Tải bằng tốt nghiệp lên"}</Button>
          </Upload>
          <Upload
            multiple
            accept={PRIVATE_DOCUMENT_ACCEPT}
            fileList={newQualifications}
            beforeUpload={(file) => checkFile(file) ? false : Upload.LIST_IGNORE}
            onChange={({ fileList }) => setNewQualifications(fileList)}
          >
            <Button icon={<UploadOutlined />}>Tải chứng chỉ chuyên môn bổ sung lên</Button>
          </Upload>
        </section>

        {!editTeaching && (
          <Button onClick={() => setEditTeaching(true)}>Bổ sung thông tin giảng dạy</Button>
        )}
        {editTeaching && (
          <section className="mb-3 rounded-xl border border-slate-200 p-4">
            <h3 className="mb-3 font-semibold text-slate-800">Thông tin giảng dạy</h3>
            <div className="grid gap-x-4 sm:grid-cols-2">
              <Form.Item name={["teachingProfile", "degree"]} label="Trình độ" rules={[{ required: true }]}>
                <Select options={Object.entries(TEACHER_DEGREE_LABELS).map(([value, label]) => ({ value, label }))} />
              </Form.Item>
              <Form.Item name={["teachingProfile", "yearsOfExperience"]} label="Số năm kinh nghiệm" rules={[{ required: true }]}>
                <InputNumber min={0} max={60} precision={0} className="w-full" />
              </Form.Item>
              <Form.Item name={["teachingProfile", "major"]} label="Chuyên ngành">
                <Input maxLength={150} />
              </Form.Item>
              <Form.Item name={["teachingProfile", "school"]} label="Trường đào tạo">
                <Input maxLength={150} />
              </Form.Item>
            </div>
            <Form.List name={["teachingProfile", "certificates"]}>
              {(fields, { add, remove }) => (
                <div className="mb-4">
                  {fields.map(({ key, name, ...field }) => (
                    <div key={key} className="flex flex-wrap items-end gap-x-2">
                      <Form.Item {...field} name={[name, "name"]} label="Tên chứng chỉ" rules={[{ required: true, whitespace: true }]} className="min-w-40 flex-1">
                        <Input maxLength={150} />
                      </Form.Item>
                      <Form.Item {...field} name={[name, "year"]} label="Năm cấp">
                        <InputNumber min={1950} max={new Date().getFullYear()} precision={0} />
                      </Form.Item>
                      <Button className="mb-6" danger onClick={() => remove(name)}>Bỏ chứng chỉ</Button>
                    </div>
                  ))}
                  <Button icon={<PlusOutlined />} onClick={() => add()} disabled={fields.length >= 10 || mutation.isPending}>Thêm thông tin chứng chỉ</Button>
                </div>
              )}
            </Form.List>
            <Form.Item name={["teachingProfile", "achievements"]} label="Thành tích giảng dạy">
              <Input.TextArea rows={2} maxLength={2000} />
            </Form.Item>
            <Form.Item name={["teachingProfile", "subjects"]} label="Môn học nhận dạy" rules={[{ required: true, type: "array", min: 1, max: 30 }]}>
              <Select mode="tags" options={subjectOptions} tokenSeparators={[","]} />
            </Form.Item>
            <Form.Item name={["teachingProfile", "gradeLevels"]} label="Khối lớp nhận dạy" extra="Chọn ít nhất một khối nếu dạy môn phổ thông.">
              <Select mode="multiple" options={SUPPORTED_GRADE_LEVELS.map((value) => ({ value, label: GRADE_LEVEL_LABELS[value] }))} />
            </Form.Item>
            <Form.Item name={["teachingProfile", "studentNote"]} label="Đối tượng học sinh phù hợp" rules={[{ required: true, whitespace: true }]}>
              <Input.TextArea rows={2} maxLength={1000} />
            </Form.Item>
          </section>
        )}
      </Form>
    </Modal>
  );
}
