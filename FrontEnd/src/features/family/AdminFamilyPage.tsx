import { useState } from "react";
import { Alert, App, Button, Card, Checkbox, Input, List, Modal, Pagination, Select, Space, Table, Tag, Typography } from "antd";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useParams } from "react-router-dom";
import { getFriendlyErrorMessage } from "../../utils/apiErrorMap";
import { IdcardOutlined, SafetyCertificateOutlined } from "@ant-design/icons";
import { familyApi, familyKeys, relationLabels, sideLabels, verificationLabels, time, type DisputeAction, type EvidenceSide, type LinkItem, type RefundVerification } from "./familyApi";
import EvidenceImage from "./EvidenceImage";
import { AdminParentPhoneLinks } from "./ParentPhonePanels";

const nameOrMissing = (value?: string | null) => value?.trim() || "Chưa cập nhật họ tên";
const linkStatuses = { ALL: "Mọi trạng thái", LINKED: "Đang liên kết", PENDING: "Đang chờ", DECLINED: "Đã từ chối", CANCELLED: "Đã hủy", REMOVED: "Đã thu hồi" };
export default function AdminFamilyPage() {
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState<keyof typeof linkStatuses>("LINKED");
  const [support, setSupport] = useState<LinkItem>();
  const list = useQuery({ queryKey: [...familyKeys, "admin-links", status, page], queryFn: () => familyApi.adminLinks(page, status) });
  return <div className="space-y-4 pb-8">
    <Typography.Title level={2}>Xác minh phụ huynh</Typography.Title>
    <AdminParentPhoneLinks />
    {list.error && <Alert showIcon type="error" title={getFriendlyErrorMessage(list.error, "Không thể tải danh sách xác minh.")} />}
    <Card title="Liên kết gia đình" className="border-teal-100">
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <Select aria-label="Trạng thái liên kết" value={status} style={{ minWidth: 175 }}
          options={Object.entries(linkStatuses).map(([value, label]) => ({ value, label }))}
          onChange={(value: keyof typeof linkStatuses) => { setStatus(value); setPage(1); }} />
        {list.isSuccess && <span>{list.data.total} liên kết</span>}
      </div>
      <Table<LinkItem> rowKey="id" scroll={{ x: 720 }} dataSource={list.data?.items ?? []} loading={list.isPending}
        pagination={{ current: page, total: list.data?.total, pageSize: 20, onChange: setPage, hideOnSinglePage: true }} columns={[
          { title: "Học sinh", render: (_, row) => nameOrMissing(row.student?.fullName) },
          { title: "Phụ huynh", render: (_, row) => nameOrMissing(row.parent?.fullName) },
          { title: "Trạng thái", render: (_, row) => <Tag>{row.closedReason ? "Đã hết hạn" : linkStatuses[row.status]}</Tag> },
          { title: "Quyền hoàn tiền", render: (_, row) => row.status === "LINKED" && <Tag color={row.financialVerified ? "success" : "default"}>
            {verificationLabels[row.verificationStage ?? (row.financialVerified ? "APPROVED" : "NOT_SUBMITTED")]}
          </Tag> },
          { title: "Cập nhật", render: (_, row) => time(row.respondedAt || row.createdAt) },
          { title: "Thao tác", render: (_, row) => <Space wrap>
            {row.status === "LINKED" && row.parent && row.student && <Link to={`/admin/family/${row.id}`}><Button>Xem hồ sơ</Button></Link>}
            <Button onClick={() => setSupport(row)}>Lịch sử và hỗ trợ</Button>
          </Space> },
        ]} />
    </Card>
    {support && <FamilyLinkSupport key={support.id} item={support} close={() => setSupport(undefined)} />}
  </div>;
}

function FamilyLinkSupport({ item, close }: { item: LinkItem; close: () => void }) {
  const client = useQueryClient();
  const [page, setPage] = useState(1);
  const [action, setAction] = useState<DisputeAction>("RECORD_NOTE");
  const [reason, setReason] = useState("");
  const [status, setStatus] = useState(item.status);
  const [confirm, setConfirm] = useState(false);
  const history = useQuery({ queryKey: [...familyKeys, "admin-link-history", item.id, page], queryFn: () => familyApi.adminLinkHistory(item.id, page) });
  const resolve = useMutation({ mutationFn: () => familyApi.resolveLinkDispute(item.id, action, reason), onSuccess: () => {
    if (action === "REVOKE_LINK") setStatus("REMOVED");
    setConfirm(false);
    setReason("");
    setAction("RECORD_NOTE");
    setPage(1);
    void client.invalidateQueries({ queryKey: familyKeys });
  } });
  const error = resolve.error || history.error;
  return <Modal open title="Lịch sử và hỗ trợ liên kết" footer={null} onCancel={close}>
    <div className="space-y-3">
      <div>{nameOrMissing(item.student?.fullName)} · {nameOrMissing(item.parent?.fullName)}</div>
      <Tag>{linkStatuses[status]}</Tag>
      <div>Ngày gửi {time(item.createdAt)}</div>
      {item.linkedAt && <div>Đã xác nhận {time(item.linkedAt)}</div>}
      {item.status === "REMOVED" && <div>Đã thu hồi {time(item.respondedAt)}</div>}
      {error && <Alert showIcon type="error" title={getFriendlyErrorMessage(error, "Không thể xử lý hồ sơ liên kết.")} />}
      <List size="small" loading={history.isPending} rowKey="_id" dataSource={history.isSuccess ? history.data.items : []}
        locale={{ emptyText: "Chưa có thao tác hỗ trợ hoặc thu hồi" }} renderItem={(record) => <List.Item>
          <div><strong>{record.afterState?.action === "RECORD_NOTE" ? "Ghi chú hỗ trợ" : "Thu hồi liên kết"}</strong>
            <div>{time(record.createdAt)}</div>{record.afterState?.reason && <div>{record.afterState.reason}</div>}</div>
        </List.Item>} />
      {Boolean(history.data?.total && history.data.total > 20) && <Pagination current={page} pageSize={20} total={history.data?.total} onChange={setPage} />}
      <Select aria-label="Thao tác hỗ trợ" className="w-full" value={action} onChange={(value) => { setAction(value); setConfirm(false); }}
        options={[{ value: "RECORD_NOTE", label: "Ghi chú hỗ trợ" }, ...(status === "LINKED" ? [{ value: "REVOKE_LINK", label: "Thu hồi liên kết" }] : [])]} />
      <label htmlFor="family-support-reason">Lý do hỗ trợ</label>
      <Input.TextArea id="family-support-reason" rows={3} maxLength={300} value={reason} onChange={(event) => setReason(event.target.value)} />
      {confirm && <Alert type="warning" showIcon title="Thu hồi sẽ dừng ngay quyền truy cập dữ liệu qua liên kết này." />}
      <Button type="primary" danger={action === "REVOKE_LINK"} disabled={!reason.trim()} loading={resolve.isPending}
        onClick={() => { if (action === "REVOKE_LINK" && !confirm) setConfirm(true); else resolve.mutate(); }}>
        {action === "REVOKE_LINK" ? (confirm ? "Xác nhận thu hồi" : "Thu hồi liên kết") : "Lưu ghi chú"}
      </Button>
    </div>
  </Modal>;
}

const fieldLabels = { NAME: "Họ tên", RELATIONSHIP: "Quan hệ", PHONE: "Điện thoại" };
const matchLabels = { MATCH: "Khớp", MISMATCH: "Không khớp", MISSING: "Thiếu dữ liệu" };
const reviewActions = { NEEDS_SUPPLEMENT: "Yêu cầu bổ sung", REJECT: "Từ chối" };
type DossierDecision = "APPROVE" | keyof typeof reviewActions;

export function AdminFamilyDetailPage() {
  const { linkId } = useParams();
  const query = useQuery({ queryKey: [...familyKeys, "admin-verification", linkId],
    queryFn: () => familyApi.adminVerification(linkId!), enabled: Boolean(linkId) });
  return <div className="mx-auto max-w-5xl space-y-4 pb-8">
    <Space><Link className="font-medium text-teal-700" to="/admin/family">Xác minh phụ huynh</Link><span>/</span><span>Xem hồ sơ</span></Space>
    <Typography.Title level={2} className="!mb-0">Đối chiếu hồ sơ phụ huynh</Typography.Title>
    {query.error && <Alert showIcon type="error" title={getFriendlyErrorMessage(query.error, "Không thể tải hồ sơ xác minh.")} />}
    {query.isPending && <Card loading />}
    {query.data && !query.error && <AdminReview key={query.data.reviewVersion} item={query.data} reload={() => void query.refetch()} />}
  </div>;
}

function AdminReview({ item, reload }: { item: RefundVerification; reload: () => void }) {
  const client = useQueryClient();
  const { message } = App.useApp();
  const [identityChecked, setIdentityChecked] = useState(false);
  const [side, setSide] = useState<EvidenceSide>();
  const [dialog, setDialog] = useState<keyof typeof reviewActions>();
  const [reason, setReason] = useState("");
  const evidence = useQuery({
    queryKey: [...familyKeys, "admin-evidence", item.id, item.reviewVersion, side],
    queryFn: () => familyApi.adminEvidence(item.id, side!, item.reviewVersion),
    enabled: Boolean(side), gcTime: 0, retry: false,
  });
  const decision = useMutation({
    mutationFn: (action: DossierDecision) => familyApi.refundDecision(item.id, {
      decision: action, note: action === "APPROVE" ? undefined : reason, reviewVersion: item.reviewVersion, identityChecked,
    }),
    onSuccess: async (_, action) => {
      setDialog(undefined);
      await Promise.all([
        client.invalidateQueries({ queryKey: [...familyKeys, "admin-verification", item.id] }),
        client.invalidateQueries({ queryKey: [...familyKeys, "admin-links"] }),
      ]);
      void message.success(action === "APPROVE" ? `${verificationLabels[item.sandbox ? "SANDBOX_APPROVED" : "APPROVED"]}.` :
        "Đã gửi quyết định và lý do cho phụ huynh.");
    },
  });
  const decisionError = decision.error && getFriendlyErrorMessage(decision.error, "Không thể lưu quyết định.");
  const mayRespond = ["PENDING_REVIEW", "CONTACT_REVIEW"].includes(item.stage);
  const approved = item.stage === "APPROVED" || item.stage === "SANDBOX_APPROVED";
  const bothSides = item.evidence.FRONT && item.evidence.BACK;
  const canCheck = item.stage === "PENDING_REVIEW" && bothSides;
  const missingReason = item.approvalIssue || (!identityChecked && !approved ? "Xác nhận đã đối chiếu cả hai ảnh căn cước." : null);
  const labelCell = (value: string | null, relationship: boolean) => value ?
    (relationship ? relationLabels[value] || value : value) : "Chưa có dữ liệu";
  const studentName = nameOrMissing(item.student.fullName);

  return <>
    <Card className="border-teal-100">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <Typography.Title level={3} className="!mb-1">{studentName}</Typography.Title>
          <p className="m-0 text-slate-600">Phụ huynh <strong className="text-slate-900">{nameOrMissing(item.parent.fullName)}</strong></p>
          {item.submittedAt && <p className="m-0 text-sm text-slate-600">Nộp lúc {time(item.submittedAt)}</p>}
        </div>
        <Tag color={approved ? "success" : item.stage === "REJECTED" ? "error" : mayRespond ? "processing" : "default"}>
          {verificationLabels[item.stage]}
        </Tag>
      </div>
    </Card>
    <Card title="Thông tin đối chiếu" className="border-teal-100">
      <Table rowKey="field" size="middle" pagination={false} scroll={{ x: 560 }} dataSource={item.rows} columns={[
        { title: "Thông tin", render: (_, row) => <strong>{fieldLabels[row.field]}</strong> },
        { title: "Phụ huynh đã khai", render: (_, row) => labelCell(row.declared, row.field === "RELATIONSHIP") },
        { title: "Hồ sơ đã xác minh", render: (_, row) => labelCell(row.verified, row.field === "RELATIONSHIP") },
        { title: "Kết quả", render: (_, row) => <Tag color={row.result === "MATCH" ? "success" : row.result === "MISMATCH" ? "error" : "default"}>{matchLabels[row.result]}</Tag> },
      ]} />
      <p className="mb-0 mt-4 text-sm text-slate-600">
        <strong>Nguồn đối chiếu</strong> · {item.source.label || "Chưa có hồ sơ học sinh đã xác minh"}
        {item.source.approvedAt && ` · Duyệt lúc ${time(item.source.approvedAt)}`}
      </p>
    </Card>
    <div className="grid gap-4 md:grid-cols-2">
      <Card title={<Space><IdcardOutlined /> Minh chứng căn cước</Space>} className="border-teal-100">
        <div className="space-y-3">
          <Space wrap>
            {(["FRONT", "BACK"] as const).map((entry) => <Button key={entry} disabled={!item.evidence[entry]} onClick={() => setSide(entry)}>
              Mở {sideLabels[entry].toLowerCase()}
            </Button>)}
          </Space>
          {item.decision.identityChecked ? <p className="m-0 text-teal-800">Đã đối chiếu cả hai mặt căn cước lúc {time(item.decision.reviewedAt ?? undefined)}.</p> :
            canCheck ? <Checkbox checked={identityChecked} onChange={(event) => setIdentityChecked(event.target.checked)}>
              Tôi đã đối chiếu cả hai ảnh căn cước với hồ sơ này
            </Checkbox> : !bothSides && <p className="m-0 text-slate-600">Chưa có đủ hai ảnh căn cước đã nộp.</p>}
        </div>
      </Card>
      <Card title={<Space><SafetyCertificateOutlined /> Xác thực OTP</Space>} className="border-teal-100">
        <Tag color={item.otpVerifiedAt ? "success" : "default"}>{item.otpVerifiedAt ?
          (item.sandbox ? "Đã nhập đúng OTP sandbox" : "Đã xác thực OTP") : "Chưa có OTP hợp lệ"}</Tag>
        {item.otpVerifiedAt && <p className="mb-0 mt-3 text-slate-600">Xác thực lúc {time(item.otpVerifiedAt)}</p>}
      </Card>
    </div>
    <Card title={`Quyết định cho ${studentName}`} className="border-teal-100">
      <Space wrap>
        <Button type="primary" disabled={Boolean(missingReason) || approved || decision.isPending}
          loading={decision.isPending && decision.variables === "APPROVE"} onClick={() => decision.mutate("APPROVE")}>
          {item.sandbox ? "Duyệt hồ sơ sandbox" : "Cấp quyền hoàn tiền"}
        </Button>
        <Button disabled={!mayRespond || decision.isPending} onClick={() => { setReason(""); setDialog("NEEDS_SUPPLEMENT"); }}>Yêu cầu bổ sung</Button>
        <Button danger disabled={!mayRespond || decision.isPending} onClick={() => { setReason(""); setDialog("REJECT"); }}>Từ chối</Button>
      </Space>
      {missingReason && <p className="mb-0 mt-3 text-sm text-slate-600">{missingReason}</p>}
      {item.decision.note && <p className="mb-0 mt-3">Lý do đã gửi phụ huynh · {item.decision.note}</p>}
      {decisionError && !dialog && <Alert className="mt-3" showIcon type="error" title={decisionError}
        action={<Button onClick={reload}>Tải lại hồ sơ</Button>} />}
    </Card>
    <Modal title={side ? `${sideLabels[side]} căn cước` : undefined} open={Boolean(side)} footer={null} onCancel={() => setSide(undefined)} destroyOnHidden>
      {evidence.isFetching && <Card loading />}
      {evidence.error && <Alert type="error" showIcon title={getFriendlyErrorMessage(evidence.error, "Không thể mở ảnh căn cước.")}
        action={<Button onClick={() => { setSide(undefined); reload(); }}>Tải lại hồ sơ</Button>} />}
      {evidence.data && side && <EvidenceImage image={evidence.data} alt={`${sideLabels[side]} căn cước`}
        className="mx-auto max-h-[65vh] max-w-full rounded-lg object-contain" />}
    </Modal>
    <Modal title={dialog ? reviewActions[dialog] : undefined} open={Boolean(dialog)} okText="Gửi quyết định" cancelText="Hủy"
      confirmLoading={decision.isPending} okButtonProps={{ disabled: !reason.trim(), danger: dialog === "REJECT" }}
      onCancel={() => { if (!decision.isPending) { setDialog(undefined); decision.reset(); } }}
      onOk={() => { if (dialog) decision.mutate(dialog); }}>
      <label className="mb-2 block" htmlFor="family-review-reason">Lý do gửi phụ huynh</label>
      <Input.TextArea id="family-review-reason" value={reason} onChange={(event) => setReason(event.target.value)} showCount maxLength={500} rows={4} />
      {decisionError && <Alert className="mt-3" showIcon type="error" title={decisionError}
        action={<Button onClick={reload}>Tải lại hồ sơ</Button>} />}
    </Modal>
  </>;
}
