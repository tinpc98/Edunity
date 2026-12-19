import React, { useState } from "react";
import { Alert, Card, Rate, Avatar, Empty, Spin, Pagination, Progress, Typography } from "antd";
import { UserOutlined } from "@ant-design/icons";
import { useQuery } from "@tanstack/react-query";
import { reviewService, reviewKeys } from "../../../services/review.service";

const { Paragraph } = Typography;

interface ClassReviewsTabProps {
  classId: string;
  teacherId?: string;
}

export const ClassReviewsTab: React.FC<ClassReviewsTabProps> = ({
  classId,
  teacherId,
}) => {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(5);

  const { data, isLoading, isError } = useQuery({
    queryKey: teacherId
      ? reviewKeys.byTeacher(teacherId, { page, pageSize })
      : reviewKeys.byClass(classId, { page, pageSize }),
    queryFn: () => teacherId
      ? reviewService.getTeacherReviews(teacherId, { page, pageSize })
      : reviewService.getClassReviews(classId, { page, pageSize }),
    enabled: Boolean(classId),
  });

  const items = data?.items || [];
  const total = data?.total || 0;
  const ratingAverage = data?.ratingAverage ?? null;
  const ratingCount = data?.ratingCount ?? null;
  const ratingDistribution = teacherId
    ? (data as Awaited<ReturnType<typeof reviewService.getTeacherReviews>> | undefined)?.ratingDistribution
    : undefined;

  return (
    <div className="flex flex-col gap-6">
      {/* Overview Card */}
      {isError ? (
        <Alert type="warning" showIcon message="Không thể tải đánh giá giáo viên lúc này." />
      ) : isLoading ? (
        <Card className="rounded-2xl border-slate-200/80 shadow-2xs"><div className="py-5 flex justify-center"><Spin /></div></Card>
      ) : null}
      {!isLoading && !isError && !data && (
        <Alert type="warning" showIcon message="Không thể tải đánh giá giáo viên lúc này." />
      )}
      {data && !isError && (
      <Card className="rounded-2xl border-slate-200/80 shadow-2xs bg-gradient-to-br from-amber-50/40 via-white to-slate-50/40">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-6">
          <div className="flex items-center gap-6">
            <div className="text-center sm:text-left">
              {ratingCount && ratingCount > 0 ? <>
                <div className="text-4xl font-black text-slate-800 tracking-tight">{ratingAverage?.toFixed(1)}</div>
                <Rate disabled allowHalf value={ratingAverage ?? 0} className="text-amber-400 text-sm mt-1" />
                <div className="text-xs text-slate-500 mt-1">{ratingCount} đánh giá của giáo viên</div>
              </> : <div className="text-sm text-slate-500">Chưa có đánh giá</div>}
            </div>
          </div>


        </div>
        {ratingDistribution && ratingCount != null && ratingCount > 0 && (
          <div className="mt-5 max-w-xl space-y-2" aria-label="Phân bố đánh giá theo số sao">
            {[5, 4, 3, 2, 1].map((stars) => {
              const count = ratingDistribution[stars as 1 | 2 | 3 | 4 | 5] || 0;
              return <div key={stars} className="grid grid-cols-[36px_1fr_32px] items-center gap-2 text-xs text-slate-500">
                <span>{stars} sao</span>
                <Progress percent={Math.round((count / ratingCount) * 100)} showInfo={false} size="small" strokeColor="#F59E0B" />
                <span className="text-right">{count}</span>
              </div>;
            })}
          </div>
        )}
      </Card>
      )}

      {/* Reviews List */}
      <Card className="rounded-2xl border-slate-200/80 shadow-2xs overflow-hidden">
        {isError ? (
          <Alert type="warning" showIcon message="Không thể tải danh sách đánh giá lúc này." />
        ) : isLoading ? (
          <div className="py-12 flex justify-center items-center">
            <Spin size="default" />
          </div>
        ) : !data ? (
          <Alert type="warning" showIcon message="Không thể tải đánh giá giáo viên lúc này." />
        ) : items.length === 0 ? (
          <div className="py-12 text-center">
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description={teacherId ? "Giáo viên chưa có đánh giá được công bố." : "Lớp học chưa có đánh giá nào."}
            />
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {items.map((review) => (
              <div key={review.id} className="py-4 first:pt-0 last:pb-0">
                <div className="flex items-start justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <Avatar
                      src={review.student.avatarUrl}
                      icon={<UserOutlined />}
                      size={36}
                      className="bg-[#0D9488]"
                    />
                    <div>
                      <h4 className="font-semibold text-sm text-slate-800">
                        {review.student.fullName || (review.reviewerRole === "PARENT" ? "Phụ huynh" : "Học sinh")}
                      </h4>
                      <div className="flex items-center gap-2 mt-0.5">
                        <span className="text-xs text-slate-400">{review.reviewerRole === "PARENT" ? "Phụ huynh" : "Học sinh"}</span>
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

                {review.className && <div className="text-xs text-teal-700 font-medium mt-2 ml-12">Lớp: {review.className}</div>}

                {review.comment && (
                  <Paragraph className="text-slate-600 text-sm mt-2.5 ml-12 mb-0 leading-relaxed whitespace-pre-line">
                    {review.comment}
                  </Paragraph>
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
              size="small"
            />
          </div>
        )}
      </Card>


    </div>
  );
};
