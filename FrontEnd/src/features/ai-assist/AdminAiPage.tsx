import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, App as AntdApp, Button, Card, Empty, Input, Modal, Pagination, Segmented, Select, Switch, Table, Tabs, Tag } from "antd";
import { RobotOutlined } from "@ant-design/icons";
import dayjs from "dayjs";
import AdminPageHero from "../../components/admin/AdminPageHero";
import { getFriendlyErrorMessage } from "../../utils/apiErrorMap";
import { aiAssistApi, type AiFeatureSetting, type AiFlag, type AiHandoff, type AiUsageRow } from "./aiAssistApi";

const keys = {
  settings: ["admin-ai", "settings"] as const,
  usage: (days: number) => ["admin-ai", "usage", days] as const,
  flags: (status: string, page: number) => ["admin-ai", "flags", status, page] as const,
  handoffs: (status: string, page: number) => ["admin-ai", "handoffs", status, page] as const,
};

const MODE_TEXT: Record<string, string> = {
  CLAUDE: "Đang dùng Claude API",
  SANDBOX: "Chế độ thử nghiệm (SANDBOX): trả lời mẫu, không gọi API, không tốn phí",
};
const SEVERITY: Record<AiFlag["severity"], { text: string; color: string }> = {
  CAO: { text: "Cao", color: "red" },
  TRUNG_BINH: { text: "Trung bình", color: "gold" },
  THAP: { text: "Thấp", color: "default" },
};
const CATEGORY: Record<string, string> = {
  QUAY_ROI: "Quấy rối",
  NGON_TU_KHONG_PHU_HOP: "Ngôn từ không phù hợp",
  XIN_THONG_TIN_CA_NHAN: "Xin thông tin cá nhân",
  KEO_RA_NGOAI_NEN_TANG: "Rủ liên lạc ngoài nền tảng",
  LUA_DAO: "Lừa đảo / đòi tiền",
  TU_HAI: "Dấu hiệu tự hại",
  KHAC: "Khác",
};
const tokens = (value: number) => value.toLocaleString("vi-VN");

function SettingsTab() {
  const { message } = AntdApp.useApp();
  const queryClient = useQueryClient();
  const [days, setDays] = useState(30);
  const settings = useQuery({ queryKey: keys.settings, queryFn: aiAssistApi.settings });
  const usage = useQuery({ queryKey: keys.usage(days), queryFn: () => aiAssistApi.usage(days) });
  const toggle = useMutation({
    mutationFn: ({ key, enabled }: { key: string; enabled: boolean }) => aiAssistApi.setFeature(key, enabled),
    onSuccess: (data) => queryClient.setQueryData(keys.settings, data),
    onError: (error) => message.error(getFriendlyErrorMessage(error, "Chưa đổi được trạng thái tính năng.")),
  });
  const mode = settings.data?.mode;

  return (
    <div className="flex flex-col gap-5">
      {settings.data && (
        <Alert
          type={mode === "CLAUDE" ? "success" : mode === "SANDBOX" ? "info" : "warning"}
          showIcon
          message={mode ? MODE_TEXT[mode] : "AI chưa được bật trên máy chủ (AI_ENABLED)"}
          description={`Model: ${settings.data.model}. Mọi kết quả AI chỉ là bản nháp hoặc gợi ý, người dùng luôn là người quyết định.`}
        />
      )}
      <Card title="Bật / tắt từng tính năng" className="rounded-2xl">
        <Table<AiFeatureSetting>
          rowKey="key"
          size="middle"
          loading={settings.isLoading}
          pagination={false}
          dataSource={settings.data?.features}
          columns={[
            { title: "Tính năng", dataIndex: "label" },
            {
              title: "Loại",
              dataIndex: "scheduled",
              width: 150,
              render: (scheduled: boolean) => (scheduled ? <Tag color="purple">Chạy định kỳ</Tag> : <Tag>Khi người dùng bấm</Tag>),
            },
            {
              title: "Bật",
              dataIndex: "enabled",
              width: 80,
              render: (enabled: boolean, row) => (
                <Switch
                  checked={enabled}
                  loading={toggle.isPending && toggle.variables?.key === row.key}
                  onChange={(checked) => toggle.mutate({ key: row.key, enabled: checked })}
                  aria-label={`Bật ${row.label}`}
                />
              ),
            },
          ]}
        />
        <p className="mt-3 text-xs text-slate-500">
          Tính năng chạy định kỳ tốn phí mà không cần ai bấm nên mặc định tắt. Gắn cờ nội dung gửi tin nhắn riêng và đánh giá mới cho AI đọc:
          chỉ bật khi chính sách quyền riêng tư đã nêu việc này.
        </p>
      </Card>
      <Card
        title="Mức sử dụng"
        className="rounded-2xl"
        extra={
          <Select
            value={days}
            onChange={setDays}
            options={[7, 30, 90].map((value) => ({ value, label: `${value} ngày qua` }))}
            aria-label="Khoảng thời gian"
          />
        }
      >
        <Table<AiUsageRow>
          rowKey={(row) => `${row.feature}:${row.model}`}
          size="middle"
          loading={usage.isLoading}
          pagination={false}
          dataSource={usage.data?.items}
          locale={{ emptyText: <Empty description="Chưa có lượt gọi AI nào" /> }}
          columns={[
            { title: "Tính năng", dataIndex: "label" },
            { title: "Model", dataIndex: "model" },
            { title: "Lượt gọi", dataIndex: "calls", align: "right", render: tokens },
            { title: "Token vào", dataIndex: "inputTokens", align: "right", render: tokens },
            { title: "Token ra", dataIndex: "outputTokens", align: "right", render: tokens },
            { title: "Token đọc cache", dataIndex: "cacheReadTokens", align: "right", render: tokens },
          ]}
        />
        <p className="mt-3 text-xs text-slate-500">Chỉ ghi số token theo tính năng, không lưu nội dung câu hỏi hay câu trả lời. Nhật ký giữ 180 ngày.</p>
      </Card>
    </div>
  );
}

function FlagsTab() {
  const { message, modal } = AntdApp.useApp();
  const queryClient = useQueryClient();
  const [status, setStatus] = useState("OPEN");
  const [page, setPage] = useState(1);
  const flags = useQuery({ queryKey: keys.flags(status, page), queryFn: () => aiAssistApi.flags(status, page) });
  const resolve = useMutation({
    mutationFn: ({ id, ...body }: { id: string; status: "RESOLVED" | "DISMISSED"; hide?: boolean }) => aiAssistApi.resolveFlag(id, body),
    onSuccess: () => {
      message.success("Đã cập nhật cờ");
      void queryClient.invalidateQueries({ queryKey: ["admin-ai", "flags"] });
    },
    onError: (error) => message.error(getFriendlyErrorMessage(error, "Chưa cập nhật được cờ.")),
  });
  const hide = (flag: AiFlag) =>
    modal.confirm({
      title: flag.sourceType === "REVIEW" ? "Ẩn đánh giá này?" : "Gỡ tin nhắn này?",
      content: flag.sourceType === "REVIEW"
        ? "Đánh giá sẽ bị ẩn khỏi trang công khai (có thể khôi phục ở mục Đánh giá & Bình luận)."
        : "Người trong cuộc trò chuyện sẽ thấy tin nhắn ở trạng thái đã thu hồi. Dữ liệu không bị xóa.",
      okText: "Xác nhận",
      cancelText: "Hủy",
      onOk: () => resolve.mutateAsync({ id: flag.id, status: "RESOLVED", hide: true }),
    });

  return (
    <div className="flex flex-col gap-4">
      <Segmented
        value={status}
        onChange={(value) => { setStatus(String(value)); setPage(1); }}
        options={[
          { value: "OPEN", label: "Đang mở" },
          { value: "RESOLVED", label: "Đã xử lý" },
          { value: "DISMISSED", label: "Đã bỏ qua" },
          { value: "ALL", label: "Tất cả" },
        ]}
      />
      {flags.isError && <Alert type="error" showIcon message={getFriendlyErrorMessage(flags.error, "Không tải được danh sách cờ.")} />}
      {flags.data?.items.length === 0 && <Empty description="Không có cờ nào" />}
      <ul className="flex flex-col gap-3">
        {flags.data?.items.map((flag) => (
          <li key={flag.id} className="rounded-xl border border-slate-200 bg-white p-4 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <Tag color={SEVERITY[flag.severity].color} className="font-bold">{SEVERITY[flag.severity].text}</Tag>
              <Tag>{flag.sourceType === "MESSAGE" ? "Tin nhắn" : "Đánh giá"}</Tag>
              <span className="font-semibold text-slate-800">{CATEGORY[flag.category] ?? flag.category}</span>
              <span className="text-xs text-slate-400">{dayjs(flag.createdAt).format("DD/MM/YYYY HH:mm")}</span>
            </div>
            {flag.excerpt && <p className="mt-2 text-slate-700">“{flag.excerpt}”</p>}
            <p className="mt-1 text-xs text-slate-500">AI nhận định: {flag.reason}</p>
            {flag.status === "OPEN" && (
              <div className="mt-3 flex flex-wrap gap-2">
                <Button size="small" danger onClick={() => hide(flag)}>{flag.sourceType === "REVIEW" ? "Ẩn đánh giá" : "Gỡ tin nhắn"}</Button>
                <Button size="small" onClick={() => resolve.mutate({ id: flag.id, status: "RESOLVED" })}>Đã xử lý (không ẩn)</Button>
                <Button size="small" type="text" onClick={() => resolve.mutate({ id: flag.id, status: "DISMISSED" })}>Bỏ qua</Button>
              </div>
            )}
          </li>
        ))}
      </ul>
      {(flags.data?.total ?? 0) > (flags.data?.pageSize ?? 20) && (
        <Pagination current={page} pageSize={flags.data?.pageSize} total={flags.data?.total} onChange={setPage} showSizeChanger={false} />
      )}
    </div>
  );
}

const ROLE_TEXT: Record<string, string> = { STUDENT: "Học viên", PARENT: "Phụ huynh", TEACHER: "Giáo viên", SPONSOR: "Nhà tài trợ" };

function HandoffsTab() {
  const { message } = AntdApp.useApp();
  const queryClient = useQueryClient();
  const [status, setStatus] = useState("OPEN");
  const [page, setPage] = useState(1);
  const [replying, setReplying] = useState<AiHandoff | null>(null);
  const [reply, setReply] = useState("");
  const handoffs = useQuery({ queryKey: keys.handoffs(status, page), queryFn: () => aiAssistApi.handoffs(status, page) });
  const resolve = useMutation({
    mutationFn: () => aiAssistApi.resolveHandoff(replying!.id, reply.trim()),
    onSuccess: () => {
      message.success("Đã gửi phản hồi cho người dùng");
      setReplying(null);
      setReply("");
      void queryClient.invalidateQueries({ queryKey: ["admin-ai", "handoffs"] });
    },
    onError: (error) => message.error(getFriendlyErrorMessage(error, "Chưa gửi được phản hồi.")),
  });

  return (
    <div className="flex flex-col gap-4">
      <Segmented
        value={status}
        onChange={(value) => { setStatus(String(value)); setPage(1); }}
        options={[{ value: "OPEN", label: "Chờ phản hồi" }, { value: "RESOLVED", label: "Đã phản hồi" }, { value: "ALL", label: "Tất cả" }]}
      />
      {handoffs.isError && <Alert type="error" showIcon message={getFriendlyErrorMessage(handoffs.error, "Không tải được yêu cầu.")} />}
      {handoffs.data?.items.length === 0 && <Empty description="Không có yêu cầu nào" />}
      <ul className="flex flex-col gap-3">
        {handoffs.data?.items.map((item) => (
          <li key={item.id} className="rounded-xl border border-slate-200 bg-white p-4 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <Tag color="blue">{ROLE_TEXT[item.role] ?? item.role}</Tag>
              <span className="font-semibold text-slate-800">{item.userName || item.userEmail || "Người dùng"}</span>
              {item.userName && item.userEmail && <span className="text-xs text-slate-400">{item.userEmail}</span>}
              <span className="text-xs text-slate-400">{dayjs(item.createdAt).format("DD/MM/YYYY HH:mm")}</span>
            </div>
            <p className="mt-2 whitespace-pre-wrap text-slate-700">{item.summary}</p>
            {item.reply && <p className="mt-2 rounded-lg bg-teal-50 px-3 py-2 text-xs text-teal-800">Đã phản hồi: {item.reply}</p>}
            {item.status === "OPEN" && (
              <Button size="small" type="primary" className="mt-3" onClick={() => setReplying(item)}>Phản hồi</Button>
            )}
          </li>
        ))}
      </ul>
      {(handoffs.data?.total ?? 0) > (handoffs.data?.pageSize ?? 20) && (
        <Pagination current={page} pageSize={handoffs.data?.pageSize} total={handoffs.data?.total} onChange={setPage} showSizeChanger={false} />
      )}
      <Modal
        open={Boolean(replying)}
        title="Phản hồi yêu cầu hỗ trợ"
        okText="Gửi phản hồi"
        cancelText="Hủy"
        okButtonProps={{ disabled: !reply.trim(), loading: resolve.isPending }}
        onOk={() => resolve.mutate()}
        onCancel={() => setReplying(null)}
      >
        <p className="mb-2 whitespace-pre-wrap text-sm text-slate-600">{replying?.summary}</p>
        <Input.TextArea
          value={reply}
          onChange={(event) => setReply(event.target.value)}
          rows={5}
          maxLength={2000}
          showCount
          placeholder="Nội dung sẽ được gửi tới người dùng dưới dạng thông báo"
          aria-label="Nội dung phản hồi"
        />
      </Modal>
    </div>
  );
}

/** Admin > AI: switches, usage, content flags and chat hand-offs. */
export default function AdminAiPage() {
  return (
    <div className="flex w-full flex-col gap-5 pb-10">
      <AdminPageHero
        icon={<RobotOutlined />}
        title="Trợ lý AI"
        description="Bật/tắt từng tính năng AI, theo dõi mức sử dụng, xem nội dung AI gắn cờ và các yêu cầu người dùng chuyển từ khung chat."
      />
      <Tabs
        items={[
          { key: "settings", label: "Cài đặt & mức dùng", children: <SettingsTab /> },
          { key: "flags", label: "Nội dung bị gắn cờ", children: <FlagsTab /> },
          { key: "handoffs", label: "Yêu cầu hỗ trợ từ chat", children: <HandoffsTab /> },
        ]}
      />
    </div>
  );
}
