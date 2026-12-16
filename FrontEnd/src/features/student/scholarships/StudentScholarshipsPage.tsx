import { useNow } from "../../../hooks/useNow";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Typography,
  Card,
  Tag,
  Button,
  Skeleton,
  Empty,
  Alert,
  Progress,
} from "antd";
import {
  GiftOutlined,
  CalendarOutlined,
  CheckCircleOutlined,
  BookOutlined,
} from "@ant-design/icons";
import { Link } from "react-router-dom";
import { scholarshipService, scholarshipKeys } from "../../../services/scholarship.service";
import { scholarshipNominationService } from "../../../services/scholarshipNomination.service";
import {
  SCHOLARSHIP_STATUS_LABELS,
  SCHOLARSHIP_STATUS_COLORS,
} from "../../../types/scholarship";
import { formatVND } from "../../../types/payment";
import { ROUTES } from "../../../routes/routePaths";

const { Title } = Typography;
const pendingLinksKey = ["scholarship", "pending-nomination-links"] as const;

function PendingNominationLinks() {
  const queryClient = useQueryClient();
  const links = useQuery({
    queryKey: pendingLinksKey,
    queryFn: scholarshipNominationService.listPendingLinks,
  });
  const respond = useMutation({
    mutationFn: ({ id, accept }: { id: string; accept: boolean }) =>
      scholarshipNominationService.respondToLink(id, accept),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: pendingLinksKey }),
  });

  if (links.isError) {
    return <Alert type="error" showIcon title="Không tải được yêu cầu xác nhận đề cử" action={
      <Button onClick={() => links.refetch()}>Thử lại</Button>
    } />;
  }
  if (!links.data?.length) return null;

  return (
    <Card title="Đề cử chờ bạn xác nhận">
      {respond.isError && <Alert type="error" showIcon title="Không lưu được lựa chọn. Vui lòng thử lại." />}
      {links.data.map(({ id, campaignTitle, organizationName }) => (
        <div key={id} className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 py-3">
          <div>
            <div className="font-semibold">{campaignTitle || "Chiến dịch học bổng"}</div>
            <div>{organizationName || "Đơn vị đề cử"}</div>
          </div>
          <div className="flex gap-2">
            <Button disabled={respond.isPending} onClick={() => respond.mutate({ id, accept: false })}>Từ chối</Button>
            <Button type="primary" disabled={respond.isPending} onClick={() => respond.mutate({ id, accept: true })}>
              Xác nhận đề cử
            </Button>
          </div>
        </div>
      ))}
    </Card>
  );
}

export default function StudentScholarshipsPage() {
  const now = useNow();
  const { data: scholarships, isLoading, isError, refetch } = useQuery({
    queryKey: scholarshipKeys.myList(),
    queryFn: () => scholarshipService.getMyScholarships(),
  });

  return (
    <div className="max-w-6xl mx-auto space-y-6 pb-12">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <Title level={2} className="!mb-0 !text-2xl font-black text-slate-900 tracking-tight">
            Học bổng của tôi
          </Title>
        </div>

        <div className="flex items-center gap-2">
          <Link to={ROUTES.CLASSES}>
            <Button type="primary" className="bg-teal-600 font-semibold text-xs rounded-xl h-10 px-5 shadow-2xs">
              Tìm lớp học phù hợp
            </Button>
          </Link>
        </div>
      </div>

      <PendingNominationLinks />

      {isLoading ? (
        <div className="space-y-4">
          <Skeleton active paragraph={{ rows: 3 }} />
          <Skeleton active paragraph={{ rows: 3 }} />
        </div>
      ) : isError ? (
        <Alert
          type="error"
          showIcon
          title="Lỗi tải dữ liệu học bổng"
          description="Không thể tải danh sách học bổng. Vui lòng thử lại."
          action={
            <Button size="small" type="primary" onClick={() => refetch()}>
              Thử lại
            </Button>
          }
        />
      ) : !scholarships || scholarships.length === 0 ? (
        <Card className="rounded-2xl border-dashed border-slate-200 text-center py-12">
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description="Bạn chưa được cấp học bổng."
          >
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Bạn chưa được cấp học bổng. Học bổng Edunity được cấp dựa trên danh sách đề cử từ nhà trường hoặc đơn vị đối tác.
            </p>
          </Empty>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {scholarships.map((sch) => {
            const usagePercent = sch.allocatedAmount > 0
              ? Math.min(100, Math.round((sch.usedAmount / sch.allocatedAmount) * 100))
              : 0;

            const isExpired = Boolean(sch.expiresAt && new Date(sch.expiresAt).getTime() < now);

            const scope = sch.campaign?.scope;
            const hasScopeRestriction = Boolean(
              sch.benefitScope !== "ALL_COURSES" &&
                scope &&
                ((scope.categoryIds?.length ?? 0) > 0 ||
                  (scope.subjectIds?.length ?? 0) > 0 ||
                  (scope.courseIds?.length ?? 0) > 0)
            );
            const scopeDescription =
              sch.benefitScope === "ALL_COURSES"
                ? "Áp dụng cho mọi khóa học trên Edunity · Số dư không hết hạn"
                : hasScopeRestriction
                  ? "Áp dụng theo phạm vi khóa học giới hạn của chiến dịch"
                  : "Áp dụng cho mọi khóa học hỗ trợ thanh toán học bổng trên Edunity";

            return (
              <Card
                key={sch.id}
                className={`rounded-2xl border transition-all shadow-2xs hover:shadow-xs overflow-hidden ${
                  sch.isUsable
                    ? "border-teal-200 bg-white"
                    : "border-slate-200 bg-slate-50/50"
                }`}
              >
                {/* Header ribbon */}
                <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-100 mb-4">
                  <div className="flex items-center gap-3">
                    <div className={`w-10 h-10 rounded-xl flex items-center justify-center text-lg ${
                      sch.isUsable ? "bg-teal-50 text-teal-600" : "bg-slate-100 text-slate-400"
                    }`}>
                      <GiftOutlined />
                    </div>
                    <div>
                      <div className="font-bold text-sm text-slate-900 leading-snug">
                        {sch.campaignTitle || "Học bổng Edunity"}
                      </div>
                      <div className="text-[11px] text-teal-800 font-mono font-semibold bg-teal-50 px-2 py-0.5 rounded mt-0.5 inline-block">
                        {sch.code || `SCH-${sch.id.slice(-6).toUpperCase()}`}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-col items-end gap-1">
                    <Tag
                      color={SCHOLARSHIP_STATUS_COLORS[sch.status]}
                      className="text-[11px] font-bold border-none !m-0"
                    >
                      {SCHOLARSHIP_STATUS_LABELS[sch.status]}
                    </Tag>
                    {sch.isUsable && (
                      <span className="text-[10px] font-semibold text-emerald-600 flex items-center gap-1">
                        <CheckCircleOutlined /> Sẵn sàng sử dụng
                      </span>
                    )}
                  </div>
                </div>

                {/* Balance breakdown */}
                <div className="space-y-4">
                  <div className="bg-teal-50/40 border border-teal-100/60 rounded-xl p-4">
                    <div className="mb-3 text-xs font-medium text-teal-800">
                      {scopeDescription}
                    </div>
                    <div className="text-xs text-slate-500 mb-1 flex items-center justify-between">
                      <span>Số dư khả dụng:</span>
                      <span className="font-bold text-teal-900 text-lg">
                        {formatVND(sch.remainingAmount)}
                      </span>
                    </div>

                    <div className="space-y-1.5 pt-2">
                      <div className="flex justify-between text-[11px] text-slate-400">
                        <span>Đã sử dụng: {formatVND(sch.usedAmount)}</span>
                        <span>Tổng cấp: {formatVND(sch.allocatedAmount)}</span>
                      </div>
                      <Progress
                        percent={usagePercent}
                        showInfo={false}
                        size={["100%", 6]}
                        strokeColor="#0D9488"
                        railColor="#e2e8f0"
                        className="!m-0"
                      />
                    </div>
                  </div>

                  {/* Date details */}
                  <div className="text-xs text-slate-500 space-y-1.5 pt-1">
                    <div className="flex items-center justify-between">
                      <span className="flex items-center gap-1.5 text-slate-400">
                        <CalendarOutlined /> Hiệu lực từ:
                      </span>
                      <span className="font-medium text-slate-700">
                        {new Date(sch.validFrom).toLocaleDateString("vi-VN")}
                      </span>
                    </div>

                    <div className="flex items-center justify-between">
                      <span className="flex items-center gap-1.5 text-slate-400">
                        <CalendarOutlined /> Hết hạn vào:
                      </span>
                      <span className={`font-medium ${isExpired ? "text-rose-600 font-bold" : "text-slate-700"}`}>
                        {sch.expiresAt ? new Date(sch.expiresAt).toLocaleDateString("vi-VN") : "Không thời hạn"}
                      </span>
                    </div>
                  </div>

                  {sch.usageHistory.length > 0 && (
                    <div className="border-t border-slate-100 pt-3">
                      <div className="text-xs font-semibold text-slate-700 mb-1">Lịch sử sử dụng</div>
                      <div className="space-y-1.5">
                        {sch.usageHistory.map((usage) => (
                          <div key={usage.id} className="flex flex-wrap justify-between gap-2 text-[11px] text-slate-500">
                            <span>{usage.className || "Lớp học"} · {usage.isReverted ? "Đã hoàn trả" : usage.status === "CONFIRMED" ? "Đã sử dụng" : usage.status}
                              {usage.transferCount ? ` · ${usage.transferCount} lần chuyển lớp` : ""}</span>
                            <span>{formatVND(usage.amount)} · {new Date(usage.usedAt).toLocaleDateString("vi-VN")}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Action */}
                  <div className="pt-2">
                    {sch.isUsable ? (
                      <Link to={ROUTES.CLASSES} className="block">
                        <Button
                          type="primary"
                          block
                          icon={<BookOutlined />}
                          className="h-10 rounded-xl bg-teal-600 hover:bg-teal-700 text-xs font-bold shadow-2xs"
                        >
                          Chọn lớp học để đăng ký ngay
                        </Button>
                      </Link>
                    ) : (
                      <Button
                        disabled
                        block
                        className="h-10 rounded-xl text-xs font-medium bg-slate-100 text-slate-400"
                      >
                        {sch.status === "EXHAUSTED"
                          ? "Học bổng đã dùng hết số dư"
                          : isExpired
                          ? "Học bổng đã hết hạn sử dụng"
                          : "Học bổng không khả dụng"}
                      </Button>
                    )}
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
