import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { App as AntdApp, Button, Empty, Form, Input, Modal, Table, Tag } from "antd";
import { SafetyCertificateOutlined } from "@ant-design/icons";
import dayjs from "dayjs";
import { teacherBankAccountService, type AdminBankAccountItem } from "../../../services/teacherBankAccount.service";
import { getFriendlyErrorMessage } from "../../../utils/apiErrorMap";

const QUERY_KEY = ["admin-teacher-bank-accounts", "PENDING_REVIEW"];

/** BAO-09: teacher payout accounts awaiting review, shown above the payout queue. */
export default function AdminBankAccountReviewCard() {
  const { message } = AntdApp.useApp();
  const queryClient = useQueryClient();
  const [form] = Form.useForm<{ reviewNote: string }>();
  const [rejecting, setRejecting] = useState<AdminBankAccountItem | null>(null);

  const { data, isPending } = useQuery({ queryKey: QUERY_KEY, queryFn: () => teacherBankAccountService.adminList() });
  const done = (text: string) => {
    message.success(text);
    queryClient.invalidateQueries({ queryKey: QUERY_KEY });
  };

  const approveMutation = useMutation({
    mutationFn: (teacherId: string) => teacherBankAccountService.adminApprove(teacherId),
    onSuccess: () => done("Đã duyệt tài khoản ngân hàng"),
    onError: (error) => message.error(getFriendlyErrorMessage(error)),
  });
  const rejectMutation = useMutation({
    mutationFn: ({ teacherId, reviewNote }: { teacherId: string; reviewNote: string }) => teacherBankAccountService.adminReject(teacherId, reviewNote),
    onSuccess: () => {
      setRejecting(null);
      form.resetFields();
      done("Đã từ chối tài khoản ngân hàng");
    },
    onError: (error) => message.error(getFriendlyErrorMessage(error)),
  });

  const items = data?.items ?? [];

  return (
    <div className="bg-white rounded-2xl border border-[#D6E5E2] shadow-sm overflow-hidden">
      <div className="px-5 py-4 border-b border-[#E6F0EE] flex items-center justify-between">
        <span className="flex items-center gap-2 font-bold text-[#163B40] text-sm sm:text-base">
          <SafetyCertificateOutlined className="text-[#0F766E]" />
          Tài khoản nhận tiền chờ duyệt
          {items.length > 0 && <Tag color="processing">{items.length}</Tag>}
        </span>
      </div>
      <div className="p-4 sm:p-5">
      {isPending && (
        <div className="py-6 text-center text-xs text-[#64748B]">Đang tải danh sách tài khoản...</div>
      )}
      {!isPending && items.length === 0 ? (
        <Empty description="Không có tài khoản nào chờ duyệt" image={Empty.PRESENTED_IMAGE_SIMPLE} />
      ) : (
        <div className="overflow-x-auto">
        <Table
          rowKey="teacherId"
          size="small"
          pagination={false}
          dataSource={items}
          scroll={{ x: 780 }}
          columns={[
            { title: "Giáo viên", render: (_, r) => <div><div className="font-medium text-[#163B40]">{r.fullName}</div><div className="text-xs text-[#64748B]">{r.email}</div></div> },
            { title: "Ngân hàng", render: (_, r) => r.bankAccount.bankName },
            { title: "Số tài khoản", render: (_, r) => <span className="tabular-nums font-medium">{r.bankAccount.accountNumber}</span> },
            {
              title: "Chủ TK / Tên trên CCCD",
              render: (_, r) => (
                <div className="text-xs">
                  <div>{r.bankAccount.accountHolderName}</div>
                  <div className="text-slate-500">{r.identityName ?? "—"}</div>
                </div>
              ),
            },
            { title: "Gửi lúc", render: (_, r) => dayjs(r.bankAccount.submittedAt).format("DD/MM/YYYY HH:mm") },
            {
              title: "",
              render: (_, r) => (
                <div className="flex gap-2">
                  <Button size="small" type="primary" loading={approveMutation.isPending && approveMutation.variables === r.teacherId} onClick={() => approveMutation.mutate(r.teacherId)}>
                    Duyệt
                  </Button>
                  <Button size="small" danger onClick={() => setRejecting(r)}>Từ chối</Button>
                </div>
              ),
            },
          ]}
        />
        </div>
      )}

      <Modal
        title="Từ chối tài khoản ngân hàng"
        open={!!rejecting}
        onCancel={() => setRejecting(null)}
        onOk={() => form.submit()}
        okButtonProps={{ danger: true }}
        confirmLoading={rejectMutation.isPending}
      >
        <Form form={form} layout="vertical" onFinish={({ reviewNote }) => rejecting && rejectMutation.mutate({ teacherId: rejecting.teacherId, reviewNote })}>
          <Form.Item name="reviewNote" label="Lý do (gửi cho giáo viên)" rules={[{ required: true, whitespace: true, message: "Nhập lý do" }]}>
            <Input.TextArea rows={3} maxLength={1000} />
          </Form.Item>
        </Form>
      </Modal>
      </div>
    </div>
  );
}
