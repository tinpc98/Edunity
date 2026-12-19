import React, { useState } from "react";
import {
  Card,
  Rate,
  Avatar,
  Pagination,
  Empty,
  Spin,
  Typography,
  Tag,
  Row,
  Col,
  Select,
} from "antd";
import {
  StarFilled,
  UserOutlined,
  BookOutlined,
  SmileOutlined,
} from "@ant-design/icons";
import { useQuery } from "@tanstack/react-query";
import { useAuthStore } from "../../../stores/auth.store";
import { reviewService, reviewKeys } from "../../../services/review.service";
import { classService, classKeys } from "../../../services/class.service";

const { Title, Text, Paragraph } = Typography;

export const TeacherReviewsPage: React.FC = () => {
  const { user } = useAuthStore();
  const teacherId = user?.userId || (user as any)?.id;
  const [page, setPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(10);
  const [classId, setClassId] = useState<string>();
  const [rating, setRating] = useState<number>();
  const { data: classData } = useQuery({
    queryKey: classKeys.teacherList({ pageSize: 100 }),
    queryFn: () => classService.listMyClasses({ pageSize: 100 }),
    enabled: Boolean(teacherId),
  });

  // Fetch reviews for current teacher
  const { data, isLoading } = useQuery({
    queryKey: reviewKeys.byTeacher(teacherId || "", { page, pageSize, classId, rating }),
    queryFn: () =>
      reviewService.getTeacherReviews(teacherId || "", { page, pageSize, classId, rating }),
    enabled: Boolean(teacherId),
  });

  const items = data?.items || [];
  const total = data?.total || 0;
  const ratingAverage = data?.ratingAverage || 0;
  const ratingCount = data?.ratingCount || 0;

  return (
    <div>
      {/* Header */}
      <div className="mb-8">
        <Title level={2} className="!text-2xl !mb-0 flex items-center gap-2">
          <StarFilled className="text-amber-500" />
          Đánh giá từ học viên
        </Title>
      </div>

      {/* Aggregate Stats Cards */}
      <Row gutter={[16, 16]} className="mb-8">
        <Col xs={24} sm={12} md={8}>
          <Card className="rounded-2xl border-slate-200/80 shadow-2xs bg-gradient-to-br from-amber-50/50 to-orange-50/30">
            <div className="flex items-center gap-4">
              <div className="w-14 h-14 rounded-2xl bg-amber-500/10 flex items-center justify-center text-amber-500 text-2xl font-black">
                <StarFilled />
              </div>
              <div>
                <Text type="secondary" className="text-xs font-semibold uppercase tracking-wider">
                  Điểm trung bình
                </Text>
                <div className="flex items-baseline gap-2 mt-0.5">
                  <span className="text-2xl font-black text-slate-800">
                    {ratingAverage > 0 ? ratingAverage.toFixed(1) : "0.0"}
                  </span>
                  <span className="text-xs text-slate-400 font-medium">/ 5.0</span>
                </div>
                <Rate
                  disabled
                  allowHalf
                  value={ratingAverage}
                  className="text-amber-400 text-xs mt-1"
                />
              </div>
            </div>
          </Card>
        </Col>

        <Col xs={24} sm={12} md={8}>
          <Card className="rounded-2xl border-slate-200/80 shadow-2xs bg-gradient-to-br from-teal-50/50 to-blue-50/30">
            <div className="flex items-center gap-4">
              <div className="w-14 h-14 rounded-2xl bg-teal-500/10 flex items-center justify-center text-teal-600 text-2xl">
                <SmileOutlined />
              </div>
              <div>
                <Text type="secondary" className="text-xs font-semibold uppercase tracking-wider">
                  Tổng lượt đánh giá
                </Text>
                <div className="text-2xl font-black text-slate-800 mt-0.5">
                  {ratingCount}
                </div>
                <Text type="secondary" className="text-xs mt-1 block">
                  Từ học sinh và phụ huynh
                </Text>
              </div>
            </div>
          </Card>
        </Col>
      </Row>

      <Card className="mb-6 rounded-2xl border-slate-200/80 shadow-2xs" size="small">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          {[1, 2, 3, 4, 5].map((stars) => (
            <div key={stars} className="rounded-xl bg-slate-50 px-3 py-2 text-center">
              <div className="text-xs text-slate-500">{stars} sao</div>
              <div className="text-lg font-bold text-slate-800">{data?.ratingDistribution?.[stars as 1 | 2 | 3 | 4 | 5] ?? 0}</div>
            </div>
          ))}
        </div>
        <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
          {([
            ["teachingQuality", "Chất lượng giảng dạy"],
            ["teachingMethod", "Phương pháp truyền đạt"],
            ["attitudeSupport", "Thái độ và hỗ trợ"],
            ["overallSatisfaction", "Hài lòng chung"],
          ] as const).map(([key, label]) => (
            <div key={key} className="rounded-xl border border-slate-100 p-3">
              <Text type="secondary" className="text-xs">{label}</Text>
              <div className="mt-1 flex items-center gap-2"><strong>{data?.criterionAverages?.[key]?.toFixed(2) ?? "0.00"}</strong><Rate disabled allowHalf value={data?.criterionAverages?.[key] ?? 0} className="text-amber-400 text-xs" /></div>
            </div>
          ))}
        </div>
        <div className="mt-3 text-xs text-slate-500">
          {data?.reviewerCounts?.STUDENT ?? 0} đánh giá từ học sinh · {data?.reviewerCounts?.PARENT ?? 0} từ phụ huynh
        </div>
      </Card>

      {/* Reviews List */}
      <Card className="rounded-2xl border-slate-200 shadow-sm overflow-hidden">
        <div className="p-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <h3 className="font-bold text-slate-800 text-base">
            Danh sách nhận xét ({total})
          </h3>
          <div className="flex gap-2">
            <Select allowClear value={classId} placeholder="Tất cả lớp" className="min-w-44" onChange={(value) => { setClassId(value); setPage(1); }}
              options={(classData?.items ?? []).map((item) => ({ value: item.id, label: item.className }))} />
            <Select allowClear value={rating} placeholder="Tất cả mức sao" className="min-w-36" onChange={(value) => { setRating(value); setPage(1); }}
              options={[1, 2, 3, 4, 5].map((value) => ({ value, label: `${value} sao` }))} />
          </div>
        </div>

        {isLoading ? (
          <div className="py-20 flex justify-center items-center">
            <Spin />
          </div>
        ) : items.length === 0 ? (
          <div className="py-20 text-center">
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description="Chưa có học viên nào gửi đánh giá."
            />
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {items.map((review) => (
              <div key={review.id} className="p-5 hover:bg-slate-50/50 transition-colors">
                <div className="flex items-start justify-between gap-4">
                  <div className="flex items-start gap-3">
                    <Avatar
                      src={review.student.avatarUrl}
                      icon={<UserOutlined />}
                      size={42}
                      className="bg-teal-600 shrink-0 mt-0.5"
                    />
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-sm text-slate-800">
                          {review.reviewerRole === "PARENT" ? "Phụ huynh" : "Học sinh"}
                        </span>
                        {review.className && (
                          <Tag
                            color="cyan"
                            className="text-[11px] font-medium rounded-full px-2 py-0 border-0 flex items-center gap-1"
                          >
                            <BookOutlined className="text-[10px]" />
                            {review.className}
                          </Tag>
                        )}
                      </div>
                      <div className="flex items-center gap-2 mt-1">
                        <Rate
                          disabled
                          value={review.rating}
                          className="text-amber-400 text-xs"
                        />
                        <span className="text-xs text-slate-400">
                          {new Date(review.createdAt).toLocaleDateString("vi-VN")}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                {review.comment ? (
                  <Paragraph className="text-slate-600 text-sm mt-3 ml-13 leading-relaxed whitespace-pre-line mb-0">
                    {review.comment}
                  </Paragraph>
                ) : (
                  <Text italic className="text-slate-400 text-xs mt-2 ml-13 block">
                    (Không có nhận xét viết kèm)
                  </Text>
                )}
              </div>
            ))}
          </div>
        )}

        {total > pageSize && (
          <div className="p-4 border-t border-slate-100 flex justify-end">
            <Pagination
              current={page}
              pageSize={pageSize}
              total={total}
              onChange={(p, ps) => {
                setPage(p);
                setPageSize(ps);
              }}
              showSizeChanger
              pageSizeOptions={["10", "20", "50"]}
            />
          </div>
        )}
      </Card>
    </div>
  );
};
