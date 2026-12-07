import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Table,
  Button,
  Input,
  Select,
  Modal,
  Alert,
  Descriptions,
  message,
  Tooltip,
  Rate,
  Avatar,
} from "antd";
import {
  CommentOutlined,
  SearchOutlined,
  EyeOutlined,
  ExclamationCircleOutlined,
  ReloadOutlined,
  DeleteOutlined,
  EyeInvisibleOutlined,
  UserOutlined,
  BookOutlined,
  StarFilled,
  WarningOutlined,
  CheckCircleOutlined,
  HistoryOutlined,
} from "@ant-design/icons";
import dayjs from "dayjs";
import AdminPageHero from "../../../components/admin/AdminPageHero";
import { AdminFilterBar, AdminFilterField, AdminTableCard } from "../../../components/admin/AdminFilterBar";
import AdminStatusBadge from "../../../components/admin/AdminStatusBadge";
import { reviewService } from "../../../services/review.service";
import type { AdminReviewItem, AdminReviewDetail } from "../../../types/communication";

const AUDIT_REVIEW_ACTION_LABELS: Record<string, string> = {
  HIDE: "Ẩn bình luận",
  UNHIDE: "Hiển thị lại",
  DELETE: "Chuyển vào thùng rác",
};

export default function AdminReviewsPage() {
  const queryClient = useQueryClient();

  // Filter state
  const [statusFilter, setStatusFilter] = useState<"ALL" | "VISIBLE" | "HIDDEN" | "REPORTED">("ALL");
  const [ratingFilter, setRatingFilter] = useState<number | undefined>(undefined);
  const [searchKeyword, setSearchKeyword] = useState<string>("");
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(10);

  // Detail Modal state
  const [detailItem, setDetailItem] = useState<AdminReviewDetail | null>(null);
  const [isDetailModalOpen, setIsDetailModalOpen] = useState<boolean>(false);
  const [detailLoading, setDetailLoading] = useState<boolean>(false);

  // Hide Modal state
  const [hideTarget, setHideTarget] = useState<AdminReviewItem | null>(null);
  const [isHideModalOpen, setIsHideModalOpen] = useState<boolean>(false);
  const [hideReason, setHideReason] = useState<string>("");

  // Unhide Modal state
  const [unhideTarget, setUnhideTarget] = useState<AdminReviewItem | null>(null);
  const [isUnhideModalOpen, setIsUnhideModalOpen] = useState<boolean>(false);

  // Soft Delete Modal state
  const [deleteTarget, setDeleteTarget] = useState<AdminReviewItem | null>(null);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState<boolean>(false);
  const [deleteReason, setDeleteReason] = useState<string>("");

  // Query reviews
  const { data, isLoading, isError, refetch, isFetching } = useQuery({
    queryKey: ["adminReviews", statusFilter, ratingFilter, searchKeyword, currentPage, pageSize],
    queryFn: () =>
      reviewService.adminListReviews({
        status: statusFilter,
        rating: ratingFilter,
        search: searchKeyword.trim() || undefined,
        page: currentPage,
        pageSize,
      }),
  });

  // Hide mutation
  const hideMutation = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason?: string }) =>
      reviewService.hideReview(id, reason),
    onSuccess: () => {
      message.success("Đã ẩn đánh giá khỏi trang công khai thành công!");
      setIsHideModalOpen(false);
      setIsDetailModalOpen(false);
      setHideTarget(null);
      setHideReason("");
      queryClient.invalidateQueries({ queryKey: ["adminReviews"] });
    },
    onError: (err: any) => {
      message.error(err?.message || "Không thể ẩn đánh giá này");
    },
  });

  // Unhide mutation
  const unhideMutation = useMutation({
    mutationFn: (id: string) => reviewService.unhideReview(id),
    onSuccess: () => {
      message.success("Đã hiển thị lại đánh giá công khai thành công!");
      setIsUnhideModalOpen(false);
      setIsDetailModalOpen(false);
      setUnhideTarget(null);
      queryClient.invalidateQueries({ queryKey: ["adminReviews"] });
    },
    onError: (err: any) => {
      message.error(err?.message || "Không thể hiển thị lại đánh giá này");
    },
  });

  // Soft delete mutation
  const deleteMutation = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason?: string }) =>
      reviewService.deleteReview(id, reason),
    onSuccess: () => {
      message.success("Đã chuyển đánh giá vào Thùng rác thành công!");
      setIsDeleteModalOpen(false);
      setIsDetailModalOpen(false);
      setDeleteTarget(null);
      setDeleteReason("");
      queryClient.invalidateQueries({ queryKey: ["adminReviews"] });
      queryClient.invalidateQueries({ queryKey: ["adminTrash"] });
    },
    onError: (err: any) => {
      message.error(err?.message || "Không thể chuyển vào Thùng rác");
    },
  });

  // Open detail
  const handleOpenDetail = async (record: AdminReviewItem) => {
    setDetailLoading(true);
    setIsDetailModalOpen(true);
    try {
      const fullDetail = await reviewService.adminGetReviewDetail(record.id);
      setDetailItem(fullDetail);
    } catch {
      setDetailItem(record as unknown as AdminReviewDetail);
    } finally {
      setDetailLoading(false);
    }
  };

  const columns = [
    {
      title: "Học viên",
      key: "student",
      width: 200,
      render: (_: any, record: AdminReviewItem) => (
        <div className="flex items-center gap-2.5">
          <Avatar
            src={record.student?.avatarUrl}
            icon={<UserOutlined />}
            className="bg-[#0D9488] shrink-0"
            size="small"
          />
          <div className="truncate">
            <div className="font-semibold text-xs text-[#163B40] truncate">
              {record.student?.fullName || "Học viên"}
            </div>
            {record.student?.email && (
              <div className="text-[11px] text-slate-500 truncate">{record.student.email}</div>
            )}
          </div>
        </div>
      ),
    },
    {
      title: "Lớp học / Giảng viên",
      key: "class",
      width: 220,
      render: (_: any, record: AdminReviewItem) => (
        <div className="space-y-0.5">
          <div className="text-xs font-semibold text-teal-800 flex items-center gap-1">
            <BookOutlined className="text-[11px]" />
            <span className="truncate">{record.class?.className || "Lớp học"}</span>
          </div>
          <div className="text-[11px] text-slate-500">
            GV: <span className="font-medium text-slate-700">{record.teacher?.fullName || "Chưa rõ"}</span>
          </div>
        </div>
      ),
    },
    {
      title: "Nội dung bình luận",
      key: "comment",
      width: 260,
      render: (_: any, record: AdminReviewItem) => (
        <div className="space-y-1 max-w-md">
          <div className="text-xs text-slate-700 line-clamp-2">
            {record.comment ? (
              record.comment
            ) : (
              <span className="text-slate-400 italic">Không có bình luận chữ, chỉ chấm sao</span>
            )}
          </div>
          {record.hasReports && (
            <div className="flex items-center gap-1 text-[11px] text-red-600 font-semibold">
              <WarningOutlined />
              <span>Có {record.reportsCount} báo cáo vi phạm</span>
            </div>
          )}
        </div>
      ),
    },
    {
      title: "Đánh giá",
      dataIndex: "rating",
      key: "rating",
      width: 125,
      align: "center" as const,
      render: (rating: number) => (
        <span className="inline-flex items-center justify-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 font-bold text-xs tabular-nums">
          <StarFilled className="text-amber-500 text-[11px]" />
          <span>{rating}/5</span>
        </span>
      ),
    },
    {
      title: "Trạng thái",
      key: "status",
      width: 135,
      align: "center" as const,
      render: (_: any, record: AdminReviewItem) => {
        if (record.isDeleted) {
          return <AdminStatusBadge label="Thùng rác" type="error" />;
        }
        if (record.isHidden) {
          return (
            <Tooltip title={record.hideReason ? `Lý do: ${record.hideReason}` : "Đang bị ẩn"}>
              <span>
                <AdminStatusBadge label="Đã ẩn" type="warning" />
              </span>
            </Tooltip>
          );
        }
        return <AdminStatusBadge label="Hiển thị" type="success" />;
      },
    },
    {
      title: "Ngày đăng",
      dataIndex: "createdAt",
      key: "createdAt",
      width: 145,
      render: (val: string) => (
        <span className="text-xs text-[#64748B] tabular-nums whitespace-nowrap">
          {val ? dayjs(val).format("DD/MM/YYYY HH:mm") : "—"}
        </span>
      ),
    },
    {
      title: "Thao tác",
      key: "actions",
      width: 210,
      align: "center" as const,
      render: (_: any, record: AdminReviewItem) => (
        <div className="flex items-center justify-center gap-1.5">
          <Tooltip title="Xem chi tiết & lịch sử kiểm duyệt">
            <button
              type="button"
              onClick={() => handleOpenDetail(record)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold text-[#0F766E] bg-[#E5F5F1] hover:bg-[#0D9488] hover:text-white transition-colors cursor-pointer whitespace-nowrap"
            >
              <EyeOutlined className="text-[11px]" />
              <span>Chi tiết</span>
            </button>
          </Tooltip>

          {!record.isDeleted && (
            <>
              {record.isHidden ? (
                <Tooltip title="Hiển thị lại công khai">
                  <Button
                    type="primary"
                    size="small"
                    onClick={() => {
                      setUnhideTarget(record);
                      setIsUnhideModalOpen(true);
                    }}
                    className="rounded-lg text-xs font-medium"
                  >
                    Hiện lại
                  </Button>
                </Tooltip>
              ) : (
                <Tooltip title="Ẩn khỏi trang công khai">
                  <Button
                    size="small"
                    onClick={() => {
                      setHideTarget(record);
                      setHideReason("");
                      setIsHideModalOpen(true);
                    }}
                    className="border-amber-400 text-amber-700 hover:bg-amber-50 rounded-lg text-xs font-medium"
                  >
                    Ẩn
                  </Button>
                </Tooltip>
              )}

              <Tooltip title="Chuyển vào Thùng rác">
                <Button
                  danger
                  size="small"
                  icon={<DeleteOutlined />}
                  onClick={() => {
                    setDeleteTarget(record);
                    setDeleteReason("");
                    setIsDeleteModalOpen(true);
                  }}
                  className="rounded-lg text-xs"
                />
              </Tooltip>
            </>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-5 w-full pb-10">
      <AdminPageHero
        icon={<CommentOutlined />}
        title="Đánh giá & Bình luận"
        crumb="Đánh giá & Bình luận"
        description="Kiểm duyệt, ẩn hoặc khôi phục các đánh giá và bình luận của học viên đối với lớp học và giảng viên."
        extra={
          <Button
            icon={<ReloadOutlined spin={isFetching} />}
            onClick={() => refetch()}
            loading={isFetching}
            className="rounded-xl"
          >
            Làm mới
          </Button>
        }
      />

      <AdminTableCard>
        <AdminFilterBar
          title="Bộ lọc đánh giá và bình luận"
          gridClassName="grid-cols-1 sm:grid-cols-2 lg:grid-cols-[200px_180px_minmax(0,1fr)_auto]"
          hasFilter={statusFilter !== "ALL" || Boolean(ratingFilter) || Boolean(searchKeyword)}
          onReset={() => {
            setStatusFilter("ALL");
            setRatingFilter(undefined);
            setSearchKeyword("");
            setCurrentPage(1);
          }}
          summary={
            <>
              Tổng số <span className="font-semibold text-[#0F766E]">{data?.total ?? 0}</span> đánh giá
            </>
          }
        >
          <AdminFilterField label="Trạng thái">
            <Select
              value={statusFilter}
              onChange={(val) => {
                setStatusFilter(val);
                setCurrentPage(1);
              }}
              className="w-full"
              options={[
                { value: "ALL", label: "Tất cả trạng thái" },
                { value: "VISIBLE", label: "Đang hiển thị" },
                { value: "HIDDEN", label: "Đã ẩn" },
                { value: "REPORTED", label: "Bị báo cáo vi phạm" },
              ]}
            />
          </AdminFilterField>

          <AdminFilterField label="Số sao">
            <Select
              value={ratingFilter}
              onChange={(val) => {
                setRatingFilter(val);
                setCurrentPage(1);
              }}
              allowClear
              placeholder="Tất cả mức sao"
              className="w-full"
              options={[
                { value: 5, label: "5 sao" },
                { value: 4, label: "4 sao" },
                { value: 3, label: "3 sao" },
                { value: 2, label: "2 sao" },
                { value: 1, label: "1 sao" },
              ]}
            />
          </AdminFilterField>

          <AdminFilterField label="Từ khóa">
            <Input
              placeholder="Tìm theo nội dung bình luận..."
              prefix={<SearchOutlined className="text-[#64748B]" />}
              value={searchKeyword}
              onChange={(e) => {
                setSearchKeyword(e.target.value);
                setCurrentPage(1);
              }}
              allowClear
              className="w-full rounded-xl"
            />
          </AdminFilterField>
        </AdminFilterBar>

        <div className="overflow-x-auto">
          <Table
            rowKey="id"
            columns={columns}
            dataSource={data?.items || []}
            loading={isLoading}
            scroll={{ x: 960 }}
            locale={{
              emptyText: isError ? (
                <div className="py-12 text-center">
                  <ExclamationCircleOutlined className="text-3xl text-red-500 mb-2" />
                  <div className="font-bold text-[#163B40] text-base">Không thể tải danh sách đánh giá</div>
                  <div className="text-xs text-[#64748B] mt-1 max-w-sm mx-auto">
                    Đã xảy ra lỗi khi kết nối máy chủ. Vui lòng thử lại sau.
                  </div>
                  <Button
                    type="primary"
                    size="small"
                    onClick={() => refetch()}
                    className="mt-4 rounded-lg"
                  >
                    Thử lại
                  </Button>
                </div>
              ) : searchKeyword.trim() || statusFilter !== "ALL" || ratingFilter ? (
                <div className="py-12 text-center">
                  <SearchOutlined className="text-3xl text-[#94A3B8] mb-2" />
                  <div className="font-bold text-[#163B40] text-base">Không tìm thấy đánh giá phù hợp</div>
                  <div className="text-xs text-[#64748B] mt-1">
                    Không có bản ghi nào khớp với điều kiện tìm kiếm hoặc bộ lọc.
                  </div>
                </div>
              ) : (
                <div className="py-12 text-center">
                  <CommentOutlined className="text-3xl text-[#CBD5E1] mb-2" />
                  <div className="font-bold text-[#163B40] text-base">Chưa có đánh giá nào</div>
                  <div className="text-xs text-[#64748B] mt-1">Chưa có học viên nào gửi đánh giá hoặc bình luận.</div>
                </div>
              ),
            }}
            pagination={{
              current: currentPage,
              pageSize,
              total: data?.total || 0,
              onChange: (p, ps) => {
                setCurrentPage(p);
                if (ps) setPageSize(ps);
              },
              showTotal: (total) => `Tổng số ${total} đánh giá`,
              className: "px-5 pb-4",
            }}
          />
        </div>
      </AdminTableCard>

      {/* Detail Modal */}
      <Modal
        title={
          <div className="flex items-center gap-2 text-[#163B40] font-bold text-base">
            <EyeOutlined className="text-[#0D9488]" />
            <span>Chi tiết đánh giá & kiểm duyệt</span>
          </div>
        }
        open={isDetailModalOpen}
        onCancel={() => setIsDetailModalOpen(false)}
        footer={[
          <Button key="close" onClick={() => setIsDetailModalOpen(false)}>
            Đóng
          </Button>,
          detailItem && !detailItem.isDeleted && detailItem.isHidden && (
            <Button
              key="unhide"
              type="primary"
              onClick={() => {
                setUnhideTarget(detailItem);
                setIsUnhideModalOpen(true);
              }}
              className="bg-[#0D9488] hover:bg-[#0B746C] text-white"
            >
              Hiện lại công khai
            </Button>
          ),
          detailItem && !detailItem.isDeleted && !detailItem.isHidden && (
            <Button
              key="hide"
              onClick={() => {
                setHideTarget(detailItem);
                setHideReason("");
                setIsHideModalOpen(true);
              }}
              className="border-amber-400 text-amber-700 hover:bg-amber-50"
            >
              Ẩn bình luận
            </Button>
          ),
          detailItem && !detailItem.isDeleted && (
            <Button
              key="delete"
              danger
              icon={<DeleteOutlined />}
              onClick={() => {
                setDeleteTarget(detailItem);
                setDeleteReason("");
                setIsDeleteModalOpen(true);
              }}
            >
              Chuyển vào Thùng rác
            </Button>
          ),
        ]}
        width={680}
      >
        {detailLoading ? (
          <div className="py-8 text-center text-slate-500">Đang tải chi tiết...</div>
        ) : detailItem ? (
          <div className="space-y-4 pt-2">
            {/* Status alerts */}
            {detailItem.isDeleted ? (
              <Alert
                type="error"
                showIcon
                title="Đánh giá đang nằm trong Thùng rác (Xóa mềm)"
                description={`Xóa bởi: ${detailItem.deletedBy?.fullName || "Quản trị viên"}. Lý do: ${detailItem.deleteReason || "Chưa có lý do"}`}
                className="rounded-xl border-red-200"
              />
            ) : detailItem.isHidden ? (
              <Alert
                type="warning"
                showIcon
                icon={<EyeInvisibleOutlined />}
                title="Đánh giá này đang bị Ẩn khỏi trang công khai"
                description={`Người ẩn: ${detailItem.hiddenBy?.fullName || "Quản trị viên"} lúc ${detailItem.hiddenAt ? dayjs(detailItem.hiddenAt).format("DD/MM/YYYY HH:mm") : "—"}. Lý do: ${detailItem.hideReason || "Nội dung không phù hợp"}`}
                className="rounded-xl border-amber-200 bg-amber-50 text-amber-900"
              />
            ) : (
              <Alert
                type="success"
                showIcon
                icon={<CheckCircleOutlined />}
                title="Đang hiển thị công khai"
                description="Học viên và công chúng có thể nhìn thấy đánh giá này trên trang chi tiết lớp học và giảng viên."
                className="rounded-xl border-emerald-200"
              />
            )}

            <Descriptions bordered size="small" column={1}>
              <Descriptions.Item label="Người đánh giá">
                <div className="flex items-center gap-2">
                  <Avatar src={detailItem.student?.avatarUrl} icon={<UserOutlined />} size="small" />
                  <div>
                    <strong className="text-slate-800">{detailItem.student?.fullName || "Học viên"}</strong>
                    {detailItem.student?.email && (
                      <span className="text-slate-500 text-xs ml-2">({detailItem.student.email})</span>
                    )}
                  </div>
                </div>
              </Descriptions.Item>
              <Descriptions.Item label="Lớp học">
                <span className="font-semibold text-teal-800">{detailItem.class?.className || "Lớp học"}</span>
              </Descriptions.Item>
              <Descriptions.Item label="Giảng viên">
                <span>{detailItem.teacher?.fullName || "Giảng viên"}</span>
              </Descriptions.Item>
              <Descriptions.Item label="Số sao đánh giá">
                <div className="flex items-center gap-2">
                  <Rate disabled value={detailItem.rating} className="text-amber-500 text-sm" />
                  <span className="font-bold text-xs text-slate-700">({detailItem.rating}/5 sao)</span>
                </div>
              </Descriptions.Item>
              <Descriptions.Item label="Nội dung bình luận">
                <div className="p-2.5 bg-slate-50 rounded-lg text-slate-800 text-sm whitespace-pre-wrap leading-relaxed border border-slate-200">
                  {detailItem.comment || <span className="text-slate-400 italic">Không có bình luận chữ</span>}
                </div>
              </Descriptions.Item>
              <Descriptions.Item label="Thời gian đăng">
                {detailItem.createdAt ? dayjs(detailItem.createdAt).format("DD/MM/YYYY HH:mm:ss") : "—"}
              </Descriptions.Item>
            </Descriptions>

            {/* Reports list */}
            {detailItem.reports && detailItem.reports.length > 0 && (
              <div className="space-y-2 pt-2 border-t border-slate-100">
                <div className="text-xs font-bold text-red-600 flex items-center gap-1.5">
                  <WarningOutlined />
                  <span>Danh sách báo cáo vi phạm ({detailItem.reports.length})</span>
                </div>
                <div className="space-y-2 max-h-48 overflow-y-auto">
                  {detailItem.reports.map((rep) => (
                    <div key={rep.id} className="p-2 rounded-lg bg-red-50 border border-red-200 text-xs space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-red-800">
                          {rep.type === "INAPPROPRIATE_BEHAVIOR"
                            ? "Hành vi không phù hợp"
                            : rep.type === "FRAUD"
                            ? "Gian lận"
                            : rep.type === "SPAM"
                            ? "Nội dung rác"
                            : rep.type === "HARASSMENT"
                            ? "Quấy rối"
                            : "Báo cáo vi phạm"}
                        </span>
                        <AdminStatusBadge
                          label={rep.status === "OPEN" ? "Chờ xử lý" : "Đã xử lý"}
                          type={rep.status === "OPEN" ? "error" : "neutral"}
                        />
                      </div>
                      <div className="text-slate-700">{rep.description}</div>
                      <div className="text-[11px] text-slate-500">
                        Bởi: {rep.reporter?.fullName || rep.reporter?.email || "Người dùng"} • {dayjs(rep.createdAt).format("DD/MM/YYYY HH:mm")}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Audit log history */}
            {detailItem.auditLogs && detailItem.auditLogs.length > 0 && (
              <div className="space-y-2 pt-2 border-t border-slate-100">
                <div className="text-xs font-bold text-[#163B40] flex items-center gap-1.5">
                  <HistoryOutlined />
                  <span>Lịch sử kiểm duyệt (Nhật ký quản trị)</span>
                </div>
                <div className="space-y-1.5 max-h-40 overflow-y-auto">
                  {detailItem.auditLogs.map((log) => (
                    <div key={log.id} className="p-2 rounded-lg bg-[#F5FAF9] border border-[#D6E5E2] text-xs flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <AdminStatusBadge
                          label={AUDIT_REVIEW_ACTION_LABELS[log.action] || log.action}
                          type="teal"
                        />
                        <span className="text-[#64748B]">bởi {log.adminEmail}</span>
                      </div>
                      <span className="text-[#94A3B8] text-[11px] tabular-nums">{dayjs(log.createdAt).format("DD/MM/YYYY HH:mm:ss")}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : null}
      </Modal>

      {/* Hide Confirmation Modal */}
      <Modal
        title={
          <div className="flex items-center gap-2 text-amber-700 font-bold text-base">
            <EyeInvisibleOutlined />
            <span>Xác nhận ẩn bình luận</span>
          </div>
        }
        open={isHideModalOpen}
        onCancel={() => {
          setIsHideModalOpen(false);
          setHideTarget(null);
          setHideReason("");
        }}
        confirmLoading={hideMutation.isPending}
        okText="Xác nhận ẩn"
        cancelText="Hủy"
        okButtonProps={{ className: "bg-amber-600 hover:bg-amber-700 text-white" }}
        onOk={() => {
          if (hideTarget) {
            hideMutation.mutate({ id: hideTarget.id, reason: hideReason.trim() || undefined });
          }
        }}
        width={480}
      >
        {hideTarget && (
          <div className="space-y-3 pt-2">
            <p className="text-sm text-slate-700 leading-relaxed">
              Bạn có chắc chắn muốn ẩn bình luận của học viên{" "}
              <strong className="text-[#163B40]">{hideTarget.student?.fullName || "Học viên"}</strong>{" "}
              khỏi trang công khai không?
            </p>
            <Alert
              type="info"
              showIcon
              title="Tự động tính lại điểm đánh giá"
              description="Nội dung sẽ không xuất hiện công khai. Điểm đánh giá trung bình của lớp và giảng viên sẽ được tự động cập nhật trừ bớt đánh giá này."
              className="rounded-xl border-amber-200 bg-amber-50 text-xs text-amber-900"
            />
            <div>
              <div className="text-xs text-slate-700 mb-1 font-medium">Lý do ẩn (ghi nhận kiểm duyệt):</div>
              <Input.TextArea
                placeholder="Nhập lý do ẩn bình luận (ví dụ: chứa nội dung quấy rối, ngôn từ không phù hợp...)"
                rows={2}
                value={hideReason}
                onChange={(e) => setHideReason(e.target.value)}
                className="rounded-xl border-[#D6E5E2] text-xs"
              />
            </div>
          </div>
        )}
      </Modal>

      {/* Unhide Confirmation Modal */}
      <Modal
        title={
          <div className="flex items-center gap-2 text-[#0D9488] font-bold text-base">
            <CheckCircleOutlined />
            <span>Xác nhận hiển thị lại bình luận</span>
          </div>
        }
        open={isUnhideModalOpen}
        onCancel={() => {
          setIsUnhideModalOpen(false);
          setUnhideTarget(null);
        }}
        confirmLoading={unhideMutation.isPending}
        okText="Hiển thị lại"
        cancelText="Hủy"
        okButtonProps={{ className: "bg-[#0D9488] hover:bg-[#0B746C] text-white" }}
        onOk={() => {
          if (unhideTarget) {
            unhideMutation.mutate(unhideTarget.id);
          }
        }}
        width={480}
      >
        {unhideTarget && (
          <div className="space-y-3 pt-2">
            <p className="text-sm text-slate-700 leading-relaxed">
              Khôi phục trạng thái hiển thị công khai cho đánh giá của học viên{" "}
              <strong className="text-[#163B40]">{unhideTarget.student?.fullName || "Học viên"}</strong>?
            </p>
            <Alert
              type="info"
              showIcon
              title="Khôi phục điểm số công khai"
              description="Bình luận sẽ xuất hiện trở lại trên trang chi tiết lớp học và hồ sơ giảng viên. Điểm số sẽ được cộng dồn lại vào số liệu thống kê."
              className="rounded-xl border-[#CCFBF1] bg-[#F0FDFA] text-xs text-slate-700"
            />
          </div>
        )}
      </Modal>

      {/* Soft Delete Modal */}
      <Modal
        title={
          <div className="flex items-center gap-2 text-red-600 font-bold text-base">
            <DeleteOutlined />
            <span>Chuyển đánh giá vào Thùng rác</span>
          </div>
        }
        open={isDeleteModalOpen}
        onCancel={() => {
          setIsDeleteModalOpen(false);
          setDeleteTarget(null);
          setDeleteReason("");
        }}
        confirmLoading={deleteMutation.isPending}
        okText="Chuyển vào Thùng rác"
        cancelText="Hủy"
        okButtonProps={{ danger: true, type: "primary" }}
        onOk={() => {
          if (deleteTarget) {
            deleteMutation.mutate({ id: deleteTarget.id, reason: deleteReason.trim() || undefined });
          }
        }}
        width={480}
      >
        {deleteTarget && (
          <div className="space-y-3 pt-2">
            <p className="text-sm text-slate-700 leading-relaxed">
              Bạn có chắc chắn muốn xóa mềm đánh giá của{" "}
              <strong className="text-[#163B40]">{deleteTarget.student?.fullName || "Học viên"}</strong>{" "}
              vào Thùng rác không?
            </p>
            <Alert
              type="warning"
              showIcon
              title="Chính sách Xóa mềm an toàn"
              description="Đánh giá sẽ được chuyển vào Thùng rác hệ thống và có thể khôi phục bất cứ lúc nào từ Quản trị -> Thùng rác."
              className="rounded-xl border-amber-200 bg-amber-50 text-xs text-amber-900"
            />
            <div>
              <div className="text-xs text-slate-700 mb-1 font-medium">Lý do xóa mềm:</div>
              <Input.TextArea
                placeholder="Nhập lý do xóa đánh giá này..."
                rows={2}
                value={deleteReason}
                onChange={(e) => setDeleteReason(e.target.value)}
                className="rounded-xl border-[#D6E5E2] text-xs"
              />
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
