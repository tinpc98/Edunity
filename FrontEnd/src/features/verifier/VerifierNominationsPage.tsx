import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Alert,
  Button,
  Checkbox,
  DatePicker,
  Empty,
  Form,
  Input,
  Modal,
  Popconfirm,
  Select,
  Space,
  Table,
  Tag,
  Typography,
  Upload,
  message,
} from "antd";
import type { ColumnsType } from "antd/es/table";
import {
  DownloadOutlined,
  KeyOutlined,
  SendOutlined,
  SolutionOutlined,
  UploadOutlined,
  UserAddOutlined,
} from "@ant-design/icons";
import dayjs from "dayjs";
import { aiAssistApi } from "../ai-assist/aiAssistApi";
import {
  CSV_COLUMNS,
  CSV_TEMPLATE,
  nominationKeys,
  parseCsv,
  scholarshipNominationService as api,
  type AddNomineesResult,
  type Nominee,
  type NomineeInput,
} from "../../services/scholarshipNomination.service";
import { verificationOrganizationService, verificationOrgKeys } from "../../services/verificationOrganization.service";
import { LocationSelector } from "../../components/location/LocationSelector";
import { AdminTableCard } from "../../components/admin";
import VerifierPageHero from "./components/VerifierPageHero";

const GRADE_OPTIONS = [6, 7, 8, 9, 10, 11, 12].map((g) => ({ value: `GRADE_${g}`, label: `Lớp ${g}` }));
const RELATIONSHIP_OPTIONS = [
  { value: "FATHER", label: "Bố" },
  { value: "MOTHER", label: "Mẹ" },
  { value: "GRANDPARENT", label: "Ông/Bà" },
  { value: "SIBLING", label: "Anh/Chị" },
  { value: "LEGAL_GUARDIAN", label: "Người giám hộ hợp pháp" },
  { value: "OTHER", label: "Khác" },
];
const HARDSHIP_OPTIONS = [
  { value: "POOR_HOUSEHOLD", label: "Hộ nghèo" },
  { value: "NEAR_POOR_HOUSEHOLD", label: "Hộ cận nghèo" },
  { value: "REMOTE_AREA", label: "Vùng sâu, vùng xa" },
  { value: "ORPHANED", label: "Mồ côi" },
];

const statusTag = (n: Nominee) => {
  if (n.handoverStatus === "ADMIN_REVISION_REQUIRED") return <Tag color="orange">Admin yêu cầu sửa</Tag>;
  switch (n.status) {
    case "DRAFT":
      return <Tag>Nháp – chưa gửi</Tag>;
    case "SUBMITTED":
      return <Tag color="blue">Chờ Admin tiếp nhận</Tag>;
    case "DOSSIER_VERIFIED":
      return <Tag color="green">Admin đã chấp nhận</Tag>;
    case "APPROVED":
      return <Tag color="green">Đã nhận học bổng</Tag>;
    case "REJECTED":
      return <Tag color="red">Không được chọn</Tag>;
    case "WITHDRAWN":
      return <Tag>Đã rút</Tag>;
    default:
      return <Tag>{n.status}</Tag>;
  }
};

const toInput = (values: any): NomineeInput => ({
  fullName: values.fullName,
  dob: values.dob ? dayjs(values.dob).format("YYYY-MM-DD") : undefined,
  cccd: values.cccd,
  email: values.email,
  phone: values.phone,
  schoolName: values.schoolName,
  gradeLevel: values.gradeLevel,
  className: values.className,
  residenceProvinceCode: values.location?.provinceCode,
  residenceWardCode: values.location?.wardCode,
  guardianName: values.guardianName,
  guardianRelationship: values.guardianRelationship,
  guardianPhone: values.guardianPhone,
  hardshipCategories: values.hardshipCategories,
  statement: values.statement,
});

const toFormValues = (n: Nominee) => ({
  ...n,
  cccd: "",
  dob: n.dob ? dayjs(n.dob) : undefined,
  location: {
    provinceCode: n.residenceProvinceCode || undefined,
    provinceName: n.residenceProvinceName || undefined,
    wardCode: n.residenceWardCode || undefined,
    wardName: n.residenceWardName || undefined,
  },
  guardianRelationship: n.guardianRelationship || undefined,
});

export default function VerifierNominationsPage() {
  const queryClient = useQueryClient();
  const [pickedCampaignId, setCampaignId] = useState<string>();
  const [editing, setEditing] = useState<Nominee | "new" | null>(null);
  const [submitOpen, setSubmitOpen] = useState(false);
  const [importResult, setImportResult] = useState<AddNomineesResult | null>(null);
  const [columnMapping, setColumnMapping] = useState<{ rows: Record<string, string>[]; items: { header: string; column: string | null }[] } | null>(null);
  const [credentials, setCredentials] = useState<{ fullName: string; loginEmail: string; temporaryPassword: string } | null>(null);
  const [form] = Form.useForm();
  const [submitForm] = Form.useForm();
  const [letter, setLetter] = useState<{ storageKey: string; originalFileName: string } | null>(null);
  const [uploading, setUploading] = useState(false);

  const { data: me } = useQuery({
    queryKey: verificationOrgKeys.verifierMe(),
    queryFn: () => verificationOrganizationService.getVerifierMe(),
  });
  const isManager = me?.member?.memberRole === "MANAGER";

  const { data: campaigns = [], isLoading: campaignsLoading } = useQuery({
    queryKey: nominationKeys.campaigns,
    queryFn: api.listCampaigns,
  });
  const campaignId = pickedCampaignId ?? campaigns[0]?.id;

  const { data, isLoading } = useQuery({
    queryKey: nominationKeys.nominees(campaignId || ""),
    queryFn: () => api.getNominees(campaignId!),
    enabled: Boolean(campaignId),
  });
  const nominees = useMemo(() => data?.nominees ?? [], [data]);
  const pendingCount = nominees.filter((n) => n.editable).length;

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: nominationKeys.nominees(campaignId || "") });
    queryClient.invalidateQueries({ queryKey: nominationKeys.campaigns });
  };
  const onError = (err: any) => message.error(err?.message || "Thao tác thất bại");

  const saveMutation = useMutation({
    mutationFn: async (values: any) => {
      if (editing && editing !== "new") return api.updateNominee(editing.id, toInput(values));
      const res = await api.addNominees(campaignId!, [toInput(values)]);
      if (res.errors.length > 0) throw new Error(res.errors[0].message);
      return res;
    },
    onSuccess: () => {
      message.success("Đã lưu học sinh");
      setEditing(null);
      refresh();
    },
    onError,
  });

  const importMutation = useMutation({
    mutationFn: async (file: File) => {
      const rows = parseCsv(await file.text());
      if (rows.length === 0) throw new Error("File CSV không có dòng dữ liệu nào");
      const headers = Object.keys(rows[0]);
      if (headers.every((h) => CSV_COLUMNS.includes(h))) return api.addNominees(campaignId!, rows);
      // Headers differ from the template: AI suggests a mapping from the header names only, the user confirms it
      const { items } = await aiAssistApi.csvMapping(headers).catch((err) => {
        throw new Error(`Tiêu đề cột không khớp file mẫu và chưa ghép cột tự động được (${err?.message || "lỗi"}). Hãy dùng file mẫu.`);
      });
      setColumnMapping({ rows: rows as unknown as Record<string, string>[], items });
      return null;
    },
    onSuccess: (res) => {
      if (!res) return;
      setImportResult(res);
      refresh();
    },
    onError,
  });

  const mappedImportMutation = useMutation({
    mutationFn: () => {
      const { rows, items } = columnMapping!;
      const mapped = items.filter((item) => item.column);
      return api.addNominees(campaignId!, rows.map((row) =>
        Object.fromEntries(mapped.map((item) => [item.column, row[item.header] ?? ""])) as NomineeInput));
    },
    onSuccess: (res) => {
      setColumnMapping(null);
      setImportResult(res);
      refresh();
    },
    onError,
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.deleteNominee(id),
    onSuccess: () => {
      message.success("Đã xóa học sinh khỏi danh sách nháp");
      refresh();
    },
    onError,
  });

  const submitMutation = useMutation({
    mutationFn: (values: any) =>
      api.submitList(campaignId!, {
        confirmationDocument: letter!,
        isConfirmed: values.isConfirmed === true,
        submissionNote: values.submissionNote,
      }),
    onSuccess: (res) => {
      message.success(`Đã gửi ${res.count} học sinh cho Edunity (đợt ${res.batchCode})`);
      setSubmitOpen(false);
      setLetter(null);
      submitForm.resetFields();
      refresh();
    },
    onError,
  });

  const credentialsMutation = useMutation({
    mutationFn: (n: Nominee) => api.issueCredentials(n.id).then((c) => ({ ...c, fullName: n.fullName })),
    onSuccess: (c) => {
      setCredentials(c);
      refresh();
    },
    onError,
  });

  const openEditor = (target: Nominee | "new") => {
    form.resetFields();
    if (target !== "new") form.setFieldsValue(toFormValues(target));
    setEditing(target);
  };

  const downloadTemplate = () => {
    const url = URL.createObjectURL(new Blob([CSV_TEMPLATE], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "mau-danh-sach-de-cu.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  const uploadLetter = async (file: File) => {
    setUploading(true);
    try {
      const { storageKey } = await api.uploadConfirmation(file);
      setLetter({ storageKey, originalFileName: file.name });
    } catch (err) {
      onError(err);
    } finally {
      setUploading(false);
    }
    return false;
  };

  const columns: ColumnsType<Nominee> = [
    { title: "Mã hồ sơ", dataIndex: "applicationCode", width: 160 },
    {
      title: "Học sinh",
      key: "student",
      render: (_, n) => (
        <div>
          <div className="font-semibold text-[#163B40]">{n.fullName}</div>
          <div className="text-xs text-[#64748B]">
            {n.dob ? dayjs(n.dob).format("DD/MM/YYYY") : ""} · {n.cccdMasked}
          </div>
        </div>
      ),
    },
    {
      title: "Trường / Lớp",
      key: "school",
      render: (_, n) => `${n.schoolName} · ${n.className || n.gradeLevel?.replace("GRADE_", "Lớp ")}`,
    },
    {
      title: "Trạng thái",
      key: "status",
      render: (_, n) => (
        <div>
          {statusTag(n)}
          {n.adminRevisionReason && <div className="text-xs text-orange-600 mt-1">Lý do: {n.adminRevisionReason}</div>}
        </div>
      ),
    },
    {
      title: "Tài khoản",
      key: "account",
      render: (_, n) =>
        n.studentAccountCreated ? (
          <div className="text-xs">
            <div>{n.loginEmail}</div>
            <div className="text-[#64748B]">
              {n.accountStatus === "ACTIVE" ? "Đã kích hoạt" : "Mở khi Admin chấp nhận"}
              {n.credentialsIssuedAt ? " · đã cấp mật khẩu" : ""}
            </div>
          </div>
        ) : (
          <span className="text-xs text-[#64748B]">Học sinh dùng tài khoản sẵn có</span>
        ),
    },
    ...(isManager
      ? [
          {
            title: "Thao tác",
            key: "actions",
            fixed: "right" as const,
            render: (_: unknown, n: Nominee) => (
              <Space size="small">
                {n.editable && (
                  <Button size="small" onClick={() => openEditor(n)}>
                    Sửa
                  </Button>
                )}
                {n.status === "DRAFT" && (
                  <Popconfirm title="Xóa học sinh khỏi danh sách nháp?" onConfirm={() => deleteMutation.mutate(n.id)}>
                    <Button size="small" danger>
                      Xóa
                    </Button>
                  </Popconfirm>
                )}
                {n.canIssueCredentials && (
                  <Button
                    size="small"
                    icon={<KeyOutlined />}
                    loading={credentialsMutation.isPending}
                    onClick={() => credentialsMutation.mutate(n)}
                  >
                    {n.credentialsIssuedAt ? "Cấp lại mật khẩu" : "Cấp mật khẩu"}
                  </Button>
                )}
              </Space>
            ),
          },
        ]
      : []),
  ];

  return (
    <div className="space-y-5">
      <VerifierPageHero
        icon={<SolutionOutlined />}
        title="Đề cử học bổng"
        description="Đơn vị lập danh sách học sinh đủ điều kiện, gửi kèm văn bản xác nhận có dấu/chữ ký. Đơn vị chịu trách nhiệm về tính xác thực của danh sách."
      />

      {!campaignsLoading && campaigns.length === 0 ? (
        <AdminTableCard>
          <Empty className="py-10" description="Admin Edunity chưa giao hạn mức đề cử cho đơn vị trong chiến dịch nào" />
        </AdminTableCard>
      ) : (
        <AdminTableCard>
          <div className="p-4 sm:p-5 bg-[#F0F8F6] border-b border-[#D6E5E2] flex flex-wrap items-center gap-3 justify-between">
            <Space wrap>
              <Select
                className="min-w-[280px]"
                value={campaignId}
                onChange={setCampaignId}
                loading={campaignsLoading}
                options={campaigns.map((c) => ({ value: c.id, label: c.title }))}
              />
              {data && (
                <Tag color={data.used >= data.quota ? "red" : "cyan"}>
                  Đã dùng {data.used}/{data.quota} suất
                </Tag>
              )}
              {data && !data.campaign.isAcceptingNominations && <Tag color="orange">Chiến dịch đang không nhận đề cử</Tag>}
            </Space>
            {isManager && (
              <Space wrap>
                <Button icon={<DownloadOutlined />} onClick={downloadTemplate}>
                  Tải file mẫu CSV
                </Button>
                <Upload
                  accept=".csv,text/csv"
                  showUploadList={false}
                  beforeUpload={(file) => {
                    importMutation.mutate(file);
                    return false;
                  }}
                >
                  <Button icon={<UploadOutlined />} loading={importMutation.isPending}>
                    Nhập từ CSV
                  </Button>
                </Upload>
                <Button icon={<UserAddOutlined />} onClick={() => openEditor("new")}>
                  Thêm học sinh
                </Button>
                <Button
                  type="primary"
                  icon={<SendOutlined />}
                  disabled={pendingCount === 0}
                  onClick={() => setSubmitOpen(true)}
                >
                  Gửi danh sách ({pendingCount})
                </Button>
              </Space>
            )}
          </div>
          <div className="overflow-x-auto">
            <Table<Nominee>
              rowKey="id"
              columns={columns}
              dataSource={nominees}
              loading={isLoading}
              scroll={{ x: "max-content" }}
              pagination={nominees.length > 20 ? { pageSize: 20 } : false}
              locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Chưa có học sinh nào trong danh sách" /> }}
            />
          </div>
        </AdminTableCard>
      )}

      <Modal
        title={editing === "new" ? "Thêm học sinh vào danh sách" : "Sửa thông tin học sinh"}
        open={editing !== null}
        onCancel={() => setEditing(null)}
        onOk={() => form.submit()}
        okText="Lưu"
        confirmLoading={saveMutation.isPending}
        width={760}
        destroyOnHidden
      >
        <Form form={form} layout="vertical" onFinish={(v) => saveMutation.mutate(v)}>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4">
            <Form.Item name="fullName" label="Họ tên học sinh" rules={[{ required: true, min: 2 }]}>
              <Input />
            </Form.Item>
            <Form.Item name="dob" label="Ngày sinh" rules={[{ required: true }]}>
              <DatePicker className="w-full" format="DD/MM/YYYY" />
            </Form.Item>
            <Form.Item
              name="cccd"
              label="Số định danh cá nhân (12 số)"
              rules={[{ required: editing === "new", pattern: /^\d{12}$/, message: "Gồm đúng 12 chữ số" }]}
              extra={editing !== "new" ? "Để trống nếu giữ nguyên" : undefined}
            >
              <Input maxLength={12} />
            </Form.Item>
            <Form.Item
              name="email"
              label="Email học sinh (nếu có)"
              rules={[{ type: "email" }]}
              extra="Trùng email tài khoản học sinh có sẵn thì học bổng gắn vào tài khoản đó"
            >
              <Input disabled={editing !== "new"} />
            </Form.Item>
            <Form.Item name="phone" label="Số điện thoại học sinh" rules={[{ pattern: /^\d{10}$/, message: "Gồm đúng 10 chữ số" }]}>
              <Input maxLength={10} />
            </Form.Item>
            <Form.Item name="schoolName" label="Trường" rules={[{ required: true, min: 2 }]}>
              <Input />
            </Form.Item>
            <Form.Item name="gradeLevel" label="Khối lớp" rules={[{ required: true }]}>
              <Select options={GRADE_OPTIONS} />
            </Form.Item>
            <Form.Item name="className" label="Lớp">
              <Input placeholder="VD: 8A" />
            </Form.Item>
          </div>
          <Form.Item name="location" label="Nơi cư trú">
            <LocationSelector />
          </Form.Item>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-x-4">
            <Form.Item name="guardianName" label="Người giám hộ">
              <Input />
            </Form.Item>
            <Form.Item name="guardianRelationship" label="Quan hệ">
              <Select allowClear options={RELATIONSHIP_OPTIONS} />
            </Form.Item>
            <Form.Item name="guardianPhone" label="SĐT người giám hộ" rules={[{ pattern: /^\d{10}$/, message: "Gồm đúng 10 chữ số" }]}>
              <Input maxLength={10} />
            </Form.Item>
          </div>
          <Form.Item name="hardshipCategories" label="Diện khó khăn">
            <Select mode="multiple" allowClear options={HARDSHIP_OPTIONS} />
          </Form.Item>
          <Form.Item name="statement" label="Hoàn cảnh học sinh">
            <Input.TextArea rows={3} maxLength={2000} showCount />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title="Gửi danh sách đề cử cho Edunity"
        open={submitOpen}
        onCancel={() => setSubmitOpen(false)}
        onOk={() => submitForm.submit()}
        okText={`Gửi ${pendingCount} học sinh`}
        okButtonProps={{ disabled: !letter }}
        confirmLoading={submitMutation.isPending}
      >
        <Alert
          className="mb-4"
          type="info"
          showIcon
          message="Edunity chỉ kiểm tra văn bản xác nhận của đơn vị, không thẩm định lại từng học sinh."
        />
        <Form form={submitForm} layout="vertical" onFinish={(v) => submitMutation.mutate(v)}>
          <Form.Item label="Văn bản xác nhận danh sách (PDF/ảnh, có dấu hoặc chữ ký)" required>
            <Upload accept=".pdf,.jpg,.jpeg,.png" maxCount={1} showUploadList={false} beforeUpload={uploadLetter}>
              <Button icon={<UploadOutlined />} loading={uploading}>
                {letter ? "Chọn file khác" : "Tải lên văn bản"}
              </Button>
            </Upload>
            {letter && <div className="text-xs mt-2 text-[#0F766E]">Đã tải lên: {letter.originalFileName}</div>}
          </Form.Item>
          <Form.Item name="submissionNote" label="Ghi chú">
            <Input.TextArea rows={2} maxLength={1000} />
          </Form.Item>
          <Form.Item
            name="isConfirmed"
            valuePropName="checked"
            rules={[{ validator: (_, v) => (v ? Promise.resolve() : Promise.reject(new Error("Vui lòng xác nhận"))) }]}
          >
            <Checkbox>Đơn vị xác nhận các học sinh trong danh sách đủ điều kiện và chịu trách nhiệm về thông tin đã cung cấp.</Checkbox>
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title="Ghép cột file CSV"
        open={columnMapping !== null}
        onCancel={() => setColumnMapping(null)}
        okText={`Nhập ${columnMapping?.rows.length ?? 0} dòng`}
        cancelText="Hủy"
        okButtonProps={{ loading: mappedImportMutation.isPending, disabled: !columnMapping?.items.some((item) => item.column) }}
        onOk={() => mappedImportMutation.mutate()}
        width={640}
      >
        <p className="mb-3 text-xs text-slate-500">
          Tiêu đề cột trong file khác file mẫu. AI đã gợi ý cột tương ứng chỉ dựa trên tên cột (không đọc dữ liệu học sinh). Hãy kiểm tra
          từng cột trước khi nhập; giá trị trong ô vẫn phải đúng định dạng của file mẫu.
        </p>
        <Table
          size="small"
          pagination={false}
          rowKey="header"
          dataSource={columnMapping?.items}
          columns={[
            { title: "Cột trong file", dataIndex: "header" },
            {
              title: "Tương ứng với",
              dataIndex: "column",
              width: 260,
              render: (column: string | null, item: { header: string }) => (
                <Select
                  className="w-full"
                  value={column ?? ""}
                  aria-label={`Cột tương ứng với ${item.header}`}
                  options={[{ value: "", label: "Bỏ qua cột này" }, ...CSV_COLUMNS.map((c) => ({ value: c, label: c }))]}
                  onChange={(value) => setColumnMapping((current) => current && {
                    ...current,
                    items: current.items.map((row) => (row.header === item.header ? { ...row, column: value || null } : row)),
                  })}
                />
              ),
            },
          ]}
        />
      </Modal>

      <Modal
        title="Kết quả nhập file CSV"
        open={importResult !== null}
        onCancel={() => setImportResult(null)}
        footer={<Button onClick={() => setImportResult(null)}>Đóng</Button>}
      >
        {importResult && (
          <div className="space-y-3">
            <Alert type="success" showIcon message={`Đã thêm ${importResult.created.length} học sinh`} />
            {importResult.errors.length > 0 && (
              <Alert
                type="warning"
                showIcon
                message={`${importResult.errors.length} dòng không thêm được`}
                description={
                  <ul className="list-disc pl-4 max-h-60 overflow-auto">
                    {importResult.errors.map((e) => (
                      <li key={e.row}>
                        Dòng {e.row + 1}
                        {e.fullName ? ` (${e.fullName})` : ""}: {e.message}
                      </li>
                    ))}
                  </ul>
                }
              />
            )}
          </div>
        )}
      </Modal>

      <Modal
        title="Thông tin đăng nhập của học sinh"
        open={credentials !== null}
        onCancel={() => setCredentials(null)}
        footer={<Button onClick={() => setCredentials(null)}>Đã ghi lại</Button>}
      >
        {credentials && (
          <div className="space-y-2">
            <Alert
              type="warning"
              showIcon
              message="Mật khẩu chỉ hiển thị một lần. Học sinh phải đổi mật khẩu ở lần đăng nhập đầu tiên."
            />
            <div>Học sinh: <strong>{credentials.fullName}</strong></div>
            <div>
              Tên đăng nhập: <Typography.Text copyable>{credentials.loginEmail}</Typography.Text>
            </div>
            <div>
              Mật khẩu tạm: <Typography.Text copyable code>{credentials.temporaryPassword}</Typography.Text>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
