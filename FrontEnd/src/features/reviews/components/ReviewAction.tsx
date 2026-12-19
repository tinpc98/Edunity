import { useState } from "react";
import { Button, Rate, Tag } from "antd";
import { StarFilled } from "@ant-design/icons";
import { useQuery } from "@tanstack/react-query";
import { useAuthStore } from "../../../stores/auth.store";
import { reviewKeys, reviewService } from "../../../services/review.service";
import { CreateReviewModal } from "./CreateReviewModal";

interface ReviewActionProps {
  classId: string;
  className: string;
  eligible: boolean;
  studentId?: string;
}

export default function ReviewAction({ classId, className, eligible, studentId }: ReviewActionProps) {
  const user = useAuthStore((state) => state.user);
  const [open, setOpen] = useState(false);
  const isParent = user?.role === "PARENT";
  const canReview = eligible && Boolean(user?.userId) && (!isParent || Boolean(studentId));
  const query = useQuery({
    queryKey: reviewKeys.mine(user?.userId || ""),
    queryFn: () => reviewService.getMyReviews(1, 100),
    enabled: canReview,
    retry: false,
  });
  const existing = query.data?.classReviews.find((item) =>
    item.classId === classId && (!isParent || item.studentId === studentId),
  );

  if (!canReview) return null;
  if (existing) {
    return (
      <div className="rounded-xl border border-teal-100 bg-teal-50/70 p-3">
        <div className="flex flex-wrap items-center gap-2">
          <Tag color="green" className="!m-0">Đã đánh giá</Tag>
          <Rate disabled value={existing.rating} className="text-amber-400 text-xs" />
        </div>
        {existing.comment && <p className="mb-0 mt-2 whitespace-pre-wrap text-sm text-slate-700">{existing.comment}</p>}
      </div>
    );
  }

  return (
    <>
      <Button icon={<StarFilled className="text-amber-500" />} onClick={() => setOpen(true)}>
        Đánh giá giáo viên
      </Button>
      <CreateReviewModal
        open={open}
        onClose={() => setOpen(false)}
        classId={classId}
        className={className}
        studentId={isParent ? studentId : undefined}
        onSuccess={() => void query.refetch()}
      />
    </>
  );
}
