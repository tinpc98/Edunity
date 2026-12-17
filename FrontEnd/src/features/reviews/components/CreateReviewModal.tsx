import React from "react";
import { Modal, Form, Rate, Input, Button, App as AntdApp } from "antd";
import { StarFilled } from "@ant-design/icons";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { reviewService, reviewKeys } from "../../../services/review.service";

const { TextArea } = Input;

interface CreateReviewModalProps {
  open: boolean;
  onClose: () => void;
  classId: string;
  className?: string;
  studentId?: string;
  onSuccess?: () => void;
}

export const CreateReviewModal: React.FC<CreateReviewModalProps> = ({
  open,
  onClose,
  classId,
  className,
  studentId,
  onSuccess,
}) => {
  const [form] = Form.useForm();
  const { message } = AntdApp.useApp();
  const queryClient = useQueryClient();

  const createMutation = useMutation({
    mutationFn: (values: { teachingQuality: number; teachingMethod: number; attitudeSupport: number; overallSatisfaction: number; comment?: string }) =>
      reviewService.createReview(classId, {
        teachingQuality: values.teachingQuality,
        teachingMethod: values.teachingMethod,
        attitudeSupport: values.attitudeSupport,
        overallSatisfaction: values.overallSatisfaction,
        comment: values.comment?.trim() || undefined,
        ...(studentId ? { studentId } : {}),
      }),
    onSuccess: () => {
      message.success("Cảm ơn bạn đã gửi đánh giá cho lớp học!");
      queryClient.invalidateQueries({ queryKey: reviewKeys.byClass(classId) });
      queryClient.invalidateQueries({ queryKey: reviewKeys.mine(""), exact: false });
      queryClient.invalidateQueries({ queryKey: reviewKeys.all });
      form.resetFields();
      onClose();
      if (onSuccess) onSuccess();
    },
    onError: (err: any) => {
      if (err.code === "DUPLICATE_REVIEW") {
        message.warning("Bạn đã gửi đánh giá cho lớp học này rồi.");
      } else if (err.code === "REVIEW_NOT_ALLOWED") {
        message.error("Bạn chỉ có thể đánh giá lớp đã hoàn thành và đủ điều kiện.");
      } else {
        message.error(err.message || "Không thể gửi đánh giá.");
      }
    },
  });

  const handleSubmit = async () => {
    try {
      const values = await form.validateFields();
      createMutation.mutate(values);
    } catch {
      // Form validation error
    }
  };

  return (
    <Modal
      open={open}
      onCancel={() => {
        form.resetFields();
        onClose();
      }}
      title={
        <div className="flex items-center gap-2 text-slate-800 font-bold">
          <StarFilled className="text-amber-500 text-lg" />
          <span>Đánh giá giáo viên</span>
        </div>
      }
      footer={[
        <Button
          key="cancel"
          onClick={() => {
            form.resetFields();
            onClose();
          }}
          disabled={createMutation.isPending}
        >
          Hủy
        </Button>,
        <Button
          key="submit"
          type="primary"
          onClick={handleSubmit}
          loading={createMutation.isPending}
          className="bg-[#0D9488] hover:bg-[#0F766E] border-none"
        >
          Gửi đánh giá
        </Button>,
      ]}
      centered
      destroyOnClose
    >
      <div className="py-2">
        {className && (
          <p className="text-sm text-slate-600 mb-4">
            Đánh giá trải nghiệm học tập của bạn tại lớp{" "}
            <span className="font-semibold text-slate-800">{className}</span>
          </p>
        )}

        <Form form={form} layout="vertical" initialValues={{ teachingQuality: 5, teachingMethod: 5, attitudeSupport: 5, overallSatisfaction: 5 }}>
          {([
            ["teachingQuality", "Chất lượng giảng dạy"],
            ["teachingMethod", "Phương pháp truyền đạt"],
            ["attitudeSupport", "Thái độ và hỗ trợ học viên"],
            ["overallSatisfaction", "Mức độ hài lòng chung"],
          ] as const).map(([name, label]) => (
            <Form.Item key={name} name={name} label={<span className="font-semibold text-sm">{label}</span>}
              rules={[{ required: true, message: "Vui lòng chọn từ 1 đến 5 sao" }]}>
              <Rate className="text-amber-400 text-xl" />
            </Form.Item>
          ))}

          <Form.Item
            name="comment"
            label={<span className="font-semibold text-sm">Nhận xét chi tiết (tùy chọn)</span>}
          >
            <TextArea
              rows={4}
              placeholder="Chia sẻ thêm trải nghiệm của bạn..."
              maxLength={1000}
              showCount
              className="rounded-xl border-slate-200"
            />
          </Form.Item>
        </Form>
      </div>
    </Modal>
  );
};
