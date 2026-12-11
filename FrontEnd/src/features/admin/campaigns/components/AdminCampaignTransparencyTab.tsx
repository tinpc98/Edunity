import React, { useState, useEffect, useRef } from "react";
import {
  Card,
  Tag,
  Button,
  Input,
  Form,
  Space,
  Alert,
  Modal,
  Table,
  Skeleton,
  message,
  Switch,
  Image,
  Upload,
  Progress,
} from "antd";
import type { UploadProps } from "antd";
import {
  FileDoneOutlined,
  CheckCircleOutlined,
  EyeOutlined,
  EyeInvisibleOutlined,
  SaveOutlined,
  DeleteOutlined,
  HistoryOutlined,
  ExclamationCircleOutlined,
  PictureOutlined,
  InboxOutlined,
  SwapOutlined,
  ArrowRightOutlined,
  SafetyCertificateOutlined,
} from "@ant-design/icons";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  campaignTransparencyService,
  campaignTransparencyKeys,
} from "../../../../services/campaignTransparency.service";
import { invalidateAllScholarshipWorkflowCaches } from "../../scholarships/scholarshipStatusDisplay";
import type { ActivityImageItem } from "../../../../types/campaignTransparency";
import { formatGradeLevelVN } from "../../../../types/verificationAssignment";
import { AiTransparencyDraftButton } from "../../../ai-assist/AiAdminTools";

const ALLOWED_IMAGE_MIME_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
]);
const ALLOWED_IMAGE_EXT_REGEX = /\.(jpe?g|png|webp)$/i;
const MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024;

const REVISION_ACTION_LABELS: Record<string, string> = {
  DRAFT_SAVED: "Lưu bản nháp",
  PUBLISHED: "Công bố chính thức",
  UNPUBLISHED: "Ẩn báo cáo",
};

interface UploadingImageItem {
  uid: string;
  name: string;
  percent: number;
}

function validateActivityImageFile(file: File): string | null {
  const mime = (file.type || "").toLowerCase();
  const hasValidMime = mime ? ALLOWED_IMAGE_MIME_TYPES.has(mime) : false;
  const hasValidExt = ALLOWED_IMAGE_EXT_REGEX.test(file.name || "");
  if (!hasValidMime && !hasValidExt) {
    return `Tệp "${file.name}" không đúng định dạng. Chỉ hỗ trợ ảnh JPG, JPEG, PNG hoặc WebP.`;
  }
  if (file.size > MAX_IMAGE_SIZE_BYTES) {
    return `Ảnh "${file.name}" vượt quá dung lượng tối đa 5MB.`;
  }
  return null;
}

interface AdminCampaignTransparencyTabProps {
  campaignId: string;
  onGoToAwards?: () => void;
}

export const AdminCampaignTransparencyTab: React.FC<
  AdminCampaignTransparencyTabProps
> = ({ campaignId, onGoToAwards }) => {
  const queryClient = useQueryClient();
  const [form] = Form.useForm();
  const [unpublishModalOpen, setUnpublishModalOpen] = useState(false);
  const [unpublishReason, setUnpublishReason] = useState("");
  const [publishModalOpen, setPublishModalOpen] = useState(false);
  const [publishNotes, setPublishNotes] = useState("");
  const [customImages, setCustomImages] = useState<ActivityImageItem[] | null>(
    null
  );
  const [uploadingFiles, setUploadingFiles] = useState<UploadingImageItem[]>([]);
  const [replacingIndex, setReplacingIndex] = useState<number | null>(null);
  const uploadSeqRef = useRef(0);

  const { data, isLoading } = useQuery({
    queryKey: campaignTransparencyKeys.adminTransparency(campaignId),
    queryFn: () => campaignTransparencyService.getAdminTransparency(campaignId),
    enabled: Boolean(campaignId),
  });

  const activityImages = customImages ?? data?.report?.activityImages ?? [];
  const latestImagesRef = useRef<ActivityImageItem[]>(activityImages);

  useEffect(() => {
    latestImagesRef.current = activityImages;
  }, [activityImages]);

  useEffect(() => {
    if (data?.report) {
      form.setFieldsValue({
        title: data.report.title,
        summaryContent: data.report.summaryContent,
        communityMessage: data.report.communityMessage,
      });
    }
  }, [data, form]);

  const buildDraftPayload = (imagesOverride?: ActivityImageItem[]) => {
    const values = form.getFieldsValue();
    return {
      title: values.title ?? data?.report?.title,
      summaryContent: values.summaryContent ?? data?.report?.summaryContent,
      communityMessage: values.communityMessage ?? data?.report?.communityMessage,
      activityImages: imagesOverride ?? activityImages,
    };
  };

  const persistImages = async (nextImages: ActivityImageItem[], successMsg?: string) => {
    latestImagesRef.current = nextImages;
    setCustomImages(nextImages);
    try {
      await campaignTransparencyService.saveAdminDraft(
        campaignId,
        buildDraftPayload(nextImages)
      );
      queryClient.invalidateQueries({
        queryKey: campaignTransparencyKeys.adminTransparency(campaignId),
      });
      if (successMsg) {
        message.success(successMsg);
      }
    } catch (err: any) {
      message.error(err?.message || "Không thể lưu danh sách ảnh hoạt động");
    }
  };

  const saveDraftMutation = useMutation({
    mutationFn: (values: any) =>
      campaignTransparencyService.saveAdminDraft(campaignId, {
        title: values.title,
        summaryContent: values.summaryContent,
        communityMessage: values.communityMessage,
        activityImages,
      }),
    onSuccess: () => {
      message.success("Đã lưu bản nháp báo cáo công khai.");
      setCustomImages(null);
      queryClient.invalidateQueries({
        queryKey: campaignTransparencyKeys.adminTransparency(campaignId),
      });
    },
    onError: (err: any) => {
      message.error(err.message || "Lỗi lưu bản nháp báo cáo");
    },
  });

  const publishMutation = useMutation({
    mutationFn: () =>
      campaignTransparencyService.publishReport(campaignId, {
        ...buildDraftPayload(),
        notes: publishNotes,
      }),
    onSuccess: () => {
      message.success(
        "Đã chính thức công bố kết quả chiến dịch lên cổng công khai."
      );
      setPublishModalOpen(false);
      setPublishNotes("");
      setCustomImages(null);
      queryClient.invalidateQueries({
        queryKey: campaignTransparencyKeys.adminTransparency(campaignId),
      });
      queryClient.invalidateQueries({
        queryKey: campaignTransparencyKeys.publicTransparency(campaignId),
      });
      invalidateAllScholarshipWorkflowCaches(queryClient);
    },
    onError: (err: any) => {
      message.error(err.message || "Lỗi công bố báo cáo");
    },
  });

  const unpublishMutation = useMutation({
    mutationFn: () =>
      campaignTransparencyService.unpublishReport(campaignId, {
        reason: unpublishReason,
      }),
    onSuccess: () => {
      message.success("Đã ẩn báo cáo công khai khỏi trang công khai.");
      setUnpublishModalOpen(false);
      setUnpublishReason("");
      queryClient.invalidateQueries({
        queryKey: campaignTransparencyKeys.adminTransparency(campaignId),
      });
      queryClient.invalidateQueries({
        queryKey: campaignTransparencyKeys.publicTransparency(campaignId),
      });
      invalidateAllScholarshipWorkflowCaches(queryClient);
    },
    onError: (err: any) => {
      message.error(err.message || "Lỗi ẩn báo cáo công khai");
    },
  });

  if (isLoading) {
    return <Skeleton active paragraph={{ rows: 8 }} />;
  }

  if (!data) return null;

  const {
    report,
    liveFinancial,
    liveProgress,
    canPublish,
    publishBlockReason,
  } = data;
  const isPublished = report?.status === "PUBLISHED";

  const formatVND = (amt: number) =>
    `${Math.round(amt || 0).toLocaleString("vi-VN")} đ`;

  const uploadSingleImageFile = async (
    file: File,
    replaceAtIndex?: number
  ): Promise<void> => {
    uploadSeqRef.current += 1;
    const uid = `${file.name}-${uploadSeqRef.current}`;
    setUploadingFiles((prev) => [...prev, { uid, name: file.name, percent: 10 }]);
    if (typeof replaceAtIndex === "number") {
      setReplacingIndex(replaceAtIndex);
    }

    try {
      const uploaded = await campaignTransparencyService.uploadActivityImage(
        file,
        (percent) => {
          setUploadingFiles((prev) =>
            prev.map((item) => (item.uid === uid ? { ...item, percent } : item))
          );
        }
      );

      const current = latestImagesRef.current;
      const defaultCaption = file.name.replace(/\.[^.]+$/, "");
      const nextImages: ActivityImageItem[] =
        typeof replaceAtIndex === "number" && current[replaceAtIndex]
          ? current.map((img, i) =>
              i === replaceAtIndex
                ? {
                    ...img,
                    url: uploaded.url,
                    uploadedAt: new Date().toISOString(),
                  }
                : img
            )
          : [
              ...current,
              {
                url: uploaded.url,
                caption: defaultCaption,
                uploadedAt: new Date().toISOString(),
                isPublic: true,
              },
            ];

      await persistImages(
        nextImages,
        typeof replaceAtIndex === "number"
          ? `Đã thay ảnh "${file.name}" thành công.`
          : `Đã tải lên ảnh "${file.name}".`
      );
    } catch (err: any) {
      message.error(err?.message || `Không thể tải lên ảnh "${file.name}"`);
    } finally {
      setUploadingFiles((prev) => prev.filter((item) => item.uid !== uid));
      if (typeof replaceAtIndex === "number") {
        setReplacingIndex(null);
      }
    }
  };

  const handleBeforeUpload: UploadProps["beforeUpload"] = (file) => {
    const error = validateActivityImageFile(file);
    if (error) {
      message.error(error);
      return Upload.LIST_IGNORE;
    }
    return true;
  };

  const draggerProps: UploadProps = {
    name: "file",
    multiple: true,
    showUploadList: false,
    accept: ".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp",
    beforeUpload: handleBeforeUpload,
    customRequest: async ({ file, onSuccess, onError }) => {
      try {
        await uploadSingleImageFile(file as File);
        onSuccess?.({}, file as any);
      } catch (err: any) {
        onError?.(err);
      }
    },
  };

  const handleCaptionChange = (index: number, caption: string) => {
    setCustomImages((prev) =>
      (prev ?? data?.report?.activityImages ?? []).map((img, i) =>
        i === index ? { ...img, caption } : img
      )
    );
  };

  const handleRemoveImage = (index: number) => {
    const nextImages = activityImages.filter((_, i) => i !== index);
    void persistImages(nextImages, "Đã xóa ảnh hoạt động.");
  };

  const handleToggleImagePublic = (index: number, checked: boolean) => {
    const nextImages = activityImages.map((img, i) =>
      i === index ? { ...img, isPublic: checked } : img
    );
    void persistImages(nextImages);
  };

  return (
    <div className="space-y-5 w-full min-w-0">
      {/* Status Bar */}
      <Card className="rounded-2xl border-[#D6E5E2] shadow-sm">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2 mb-1">
              <span className="text-xs font-semibold uppercase text-slate-500">
                Trạng thái báo cáo:
              </span>
              {report?.status === "PUBLISHED" ? (
                <Tag
                  color="success"
                  className="font-semibold text-xs px-2.5 py-0.5 rounded-full"
                >
                  <CheckCircleOutlined className="mr-1" />
                  Đang công bố
                </Tag>
              ) : report?.status === "UNPUBLISHED" ? (
                <Tag
                  color="error"
                  className="font-semibold text-xs px-2.5 py-0.5 rounded-full"
                >
                  <EyeInvisibleOutlined className="mr-1" />
                  Đã ẩn khỏi website
                </Tag>
              ) : (
                <Tag
                  color="default"
                  className="font-semibold text-xs px-2.5 py-0.5 rounded-full"
                >
                  Bản nháp
                </Tag>
              )}
              <Tag className="!bg-teal-50 !text-teal-700 !border-teal-200 rounded-full">
                Phiên bản {report?.version || 1}
              </Tag>
            </div>
            <h2 className="text-lg sm:text-xl font-bold text-slate-800 m-0">
              Công bố Kết quả Trao Học bổng & Minh bạch Tài chính
            </h2>
          </div>

          <Space wrap>
            <Button
              icon={<SaveOutlined />}
              onClick={() => form.submit()}
              loading={saveDraftMutation.isPending}
              className="rounded-xl"
            >
              Lưu bản nháp
            </Button>

            {isPublished ? (
              <Button
                danger
                icon={<EyeInvisibleOutlined />}
                onClick={() => setUnpublishModalOpen(true)}
                className="rounded-xl"
              >
                Ẩn báo cáo công khai
              </Button>
            ) : (
              <Button
                type="primary"
                icon={<EyeOutlined />}
                onClick={() => setPublishModalOpen(true)}
                disabled={!canPublish}
                className="bg-teal-600 hover:bg-teal-700 rounded-xl"
              >
                Công bố chính thức
              </Button>
            )}
          </Space>
        </div>

        {!canPublish && !isPublished && publishBlockReason && (
          <Alert
            type="warning"
            showIcon
            message="Chưa đủ điều kiện công bố chính thức"
            description={publishBlockReason}
            className="mt-4 rounded-xl text-xs sm:text-sm"
            action={
              onGoToAwards && (
                <Button
                  type="primary"
                  size="small"
                  icon={<ArrowRightOutlined />}
                  className="bg-teal-600 hover:bg-teal-700 rounded-lg"
                  onClick={onGoToAwards}
                >
                  Đi đến Xét chọn & Cấp học bổng
                </Button>
              )
            }
          />
        )}
      </Card>

      {/* Financial Summary */}
      <Card
        className="rounded-2xl border-slate-200/80 shadow-xs"
        title={
          <span className="font-bold text-slate-800 flex items-center gap-2">
            <FileDoneOutlined className="text-teal-600" />
            Tổng kết tài chính chiến dịch
          </span>
        }
      >
        <p className="text-xs text-slate-500 mb-4">
          Số liệu tài chính được tổng hợp tự động từ dữ liệu quyên góp và học bổng thực tế đã trao của chiến dịch.
        </p>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200/60 text-center">
            <div className="text-xs text-slate-500 mb-1">Mục tiêu gây quỹ</div>
            <div className="text-base font-bold text-slate-900">
              {formatVND(liveFinancial.targetBudget)}
            </div>
          </div>
          <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200/60 text-center">
            <div className="text-xs text-slate-500 mb-1">Quỹ ròng thực nhận</div>
            <div className="text-base font-bold text-teal-700">
              {formatVND(liveFinancial.netFundAmount)}
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">
              Đã trừ hoàn trả {formatVND(liveFinancial.refundedAmount)}
            </div>
          </div>
          <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200/60 text-center">
            <div className="text-xs text-slate-500 mb-1">Học bổng đã cấp</div>
            <div className="text-base font-bold text-emerald-700">
              {formatVND(liveFinancial.totalScholarshipValueGranted)}
            </div>
            <div className="text-[11px] text-teal-700 font-medium mt-0.5">
              {liveProgress.disbursedStudents} học sinh
            </div>
          </div>
          <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200/60 text-center">
            <div className="text-xs text-slate-500 mb-1">Đã sử dụng học phí</div>
            <div className="text-base font-bold text-slate-800">
              {formatVND(liveFinancial.usedAmount)}
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">
              Chưa sử dụng {formatVND(liveFinancial.unusedScholarshipValue)}
            </div>
          </div>
        </div>
      </Card>

      {/* Editor Form for Text & Community Message */}
      <Card
        className="rounded-2xl border-slate-200/80 shadow-xs"
        title={<span className="font-bold text-slate-800">Nội dung bài viết tổng kết & Lời tri ân</span>}
        extra={<AiTransparencyDraftButton campaignId={campaignId} onDraft={(draft) => form.setFieldsValue(draft)} />}
      >
        <Form
          form={form}
          layout="vertical"
          onFinish={(values) => saveDraftMutation.mutate(values)}
          initialValues={{
            title: report?.title,
            summaryContent: report?.summaryContent,
            communityMessage: report?.communityMessage,
          }}
        >
          <Form.Item
            name="title"
            label={<span className="font-semibold text-slate-700">Tiêu đề báo cáo công khai</span>}
            rules={[{ required: true, message: "Vui lòng nhập tiêu đề báo cáo" }]}
          >
            <Input className="rounded-lg" placeholder="Nhập tiêu đề báo cáo..." />
          </Form.Item>

          <Form.Item
            name="summaryContent"
            label={<span className="font-semibold text-slate-700">Nội dung bài viết tổng kết chiến dịch</span>}
          >
            <Input.TextArea
              rows={6}
              className="rounded-lg"
              placeholder="Nhập nội dung tổng kết chiến dịch, chia sẻ ý nghĩa, kết quả đạt được và hành trình trao gửi yêu thương..."
            />
          </Form.Item>

          <Form.Item
            name="communityMessage"
            label={<span className="font-semibold text-slate-700">Thông điệp tri ân cộng đồng & Nhà tài trợ</span>}
          >
            <Input.TextArea
              rows={3}
              className="rounded-lg"
              placeholder="Nhập lời cảm ơn gửi đến cộng đồng, các nhà tài trợ và các đơn vị đồng hành..."
            />
          </Form.Item>
        </Form>
      </Card>

      {/* Direct Activity Images Upload & Manager */}
      <Card
        className="rounded-2xl border-slate-200/80 shadow-xs"
        title={
          <span className="font-bold text-slate-800 flex items-center gap-2">
            <PictureOutlined className="text-teal-600" />
            Hình ảnh hoạt động trao học bổng thực tế
          </span>
        }
        extra={
          <span className="text-xs text-slate-400">
            Tùy chọn (không bắt buộc để công bố)
          </span>
        }
      >
        <div className="space-y-4">
          <Upload.Dragger
            {...draggerProps}
            className="rounded-xl border-teal-200 bg-teal-50/20 hover:border-teal-500"
          >
            <p className="ant-upload-drag-icon">
              <InboxOutlined className="!text-teal-600" />
            </p>
            <p className="text-sm font-semibold text-slate-700 mb-1">
              Kéo thả hoặc nhấn để chọn ảnh hoạt động từ máy tính
            </p>
            <p className="text-xs text-slate-500 m-0">
              Hỗ trợ tải nhiều ảnh định dạng JPG, JPEG, PNG, WebP (tối đa 5MB mỗi ảnh). Tuyệt đối không đăng ảnh giấy tờ cá nhân học sinh.
            </p>
          </Upload.Dragger>

          {uploadingFiles.length > 0 && (
            <div className="space-y-2">
              {uploadingFiles.map((item) => (
                <div
                  key={item.uid}
                  className="rounded-xl border border-teal-200 bg-teal-50/40 px-3 py-2"
                >
                  <div className="flex items-center justify-between text-xs text-slate-700 font-medium mb-1">
                    <span className="truncate pr-2">Đang tải lên: {item.name}</span>
                    <span>{item.percent}%</span>
                  </div>
                  <Progress
                    percent={item.percent}
                    size="small"
                    showInfo={false}
                    strokeColor="#0d9488"
                  />
                </div>
              ))}
            </div>
          )}

          {activityImages.length === 0 ? (
            <div className="text-center py-4 text-slate-400 text-xs">
              Chưa có hình ảnh hoạt động nào. Bạn có thể tải ảnh lên hoặc công bố trực tiếp báo cáo tổng kết.
            </div>
          ) : (
            <Image.PreviewGroup>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 pt-1">
                {activityImages.map((img, i) => (
                  <div
                    key={`${img.url}-${i}`}
                    className="rounded-xl border border-slate-200 overflow-hidden bg-slate-50 flex flex-col justify-between shadow-2xs"
                  >
                    <div className="aspect-video bg-slate-100 overflow-hidden flex items-center justify-center relative">
                      <Image
                        src={img.url}
                        alt={img.caption || `Ảnh hoạt động ${i + 1}`}
                        className="object-cover w-full h-full"
                      />
                    </div>
                    <div className="p-3 bg-white space-y-2.5">
                      <Input
                        size="small"
                        placeholder="Nhập chú thích cho ảnh này..."
                        value={img.caption}
                        onChange={(e) => handleCaptionChange(i, e.target.value)}
                        onBlur={() => {
                          if (customImages) {
                            void persistImages(activityImages);
                          }
                        }}
                        className="rounded-lg text-xs"
                      />
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-slate-100 text-xs">
                        <div className="flex items-center gap-2">
                          <span className="text-slate-500">Công khai:</span>
                          <Switch
                            size="small"
                            checked={img.isPublic}
                            onChange={(chk) => handleToggleImagePublic(i, chk)}
                          />
                        </div>
                        <div className="flex items-center gap-1">
                          <Upload
                            accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                            showUploadList={false}
                            beforeUpload={handleBeforeUpload}
                            customRequest={async ({ file, onSuccess, onError }) => {
                              try {
                                await uploadSingleImageFile(file as File, i);
                                onSuccess?.({}, file as any);
                              } catch (err: any) {
                                onError?.(err);
                              }
                            }}
                          >
                            <Button
                              type="text"
                              size="small"
                              loading={replacingIndex === i}
                              icon={<SwapOutlined />}
                              className="text-teal-700 hover:text-teal-800 px-1.5"
                            >
                              Thay ảnh
                            </Button>
                          </Upload>
                          <Button
                            type="text"
                            danger
                            icon={<DeleteOutlined />}
                            size="small"
                            aria-label="Xóa ảnh"
                            onClick={() => handleRemoveImage(i)}
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </Image.PreviewGroup>
          )}
        </div>
      </Card>

      {/* Admin Recipient Public Disclosure Preview */}
      {(data?.recipientPreview?.length || 0) > 0 && (
        <Card
          className="rounded-2xl border-slate-200/80 shadow-xs"
          title={
            <span className="font-bold text-slate-800 flex items-center gap-2">
              <SafetyCertificateOutlined className="text-teal-600" />
              Xem trước danh sách học sinh hiển thị công khai ({data?.recipientPreview?.length || 0} suất)
            </span>
          }
        >
          <Alert
            type="info"
            showIcon
            title="Kiểm tra quyền riêng tư trước khi công bố"
            description="Trang công khai hiển thị họ tên đối với học sinh đã đồng ý và hiển thị 'Học sinh ẩn danh' cho các trường hợp còn lại. Tên trường học đã xác minh được công khai khi không làm lộ danh tính; các dòng có nguy cơ nhận diện sẽ ẩn tên trường ở danh sách công khai."
            className="mb-4 rounded-xl text-xs"
          />
          <div className="w-full min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white">
            <Table
              size="small"
              scroll={{ x: 880 }}
              dataSource={data?.recipientPreview || []}
              rowKey="id"
              pagination={{ pageSize: 10, size: "small" }}
              columns={[
                {
                  title: "STT",
                  key: "stt",
                  width: 60,
                  align: "center",
                  render: (_v, _r, idx) => idx + 1,
                },
                {
                  title: "Hiển thị công khai",
                  dataIndex: "displayName",
                  key: "displayName",
                  render: (val: string, rec) => (
                    <div>
                      <div className="font-semibold text-slate-800">{val}</div>
                      <div className="text-[11px] text-slate-400">
                        Học sinh thực tế: {rec.realFullName}
                      </div>
                    </div>
                  ),
                },
                {
                  title: "Chế độ công khai",
                  dataIndex: "hasPublicConsent",
                  key: "hasPublicConsent",
                  width: 155,
                  render: (allowed: boolean) =>
                    allowed ? (
                      <Tag color="success" className="rounded-full text-[11px]">
                        Đã đồng ý công khai
                      </Tag>
                    ) : (
                      <Tag color="default" className="rounded-full text-[11px]">
                        Học sinh ẩn danh
                      </Tag>
                    ),
                },
                {
                  title: "Trường học công khai",
                  dataIndex: "schoolName",
                  key: "schoolName",
                  render: (schoolName: string | null, rec) => (
                    <div>
                      <div className="text-xs text-slate-700">
                        {rec.isSchoolDisclosedInList && schoolName
                          ? schoolName
                          : "Được ẩn để bảo vệ danh tính"}
                      </div>
                      {!rec.isSchoolDisclosedInList && rec.actualSchoolName && (
                        <div className="text-[11px] text-slate-400">
                          Nội bộ: {rec.actualSchoolName}
                        </div>
                      )}
                    </div>
                  ),
                },
                {
                  title: "Lớp",
                  dataIndex: "gradeLevel",
                  key: "gradeLevel",
                  width: 90,
                  align: "center",
                  render: (g: string) => formatGradeLevelVN(g),
                },
                {
                  title: "Mức học bổng",
                  dataIndex: "awardAmount",
                  key: "awardAmount",
                  width: 130,
                  align: "right",
                  render: (amt: number) =>
                    `${Math.round(amt || 0).toLocaleString("vi-VN")} đ`,
                },
                {
                  title: "Ngày cấp",
                  dataIndex: "disbursedAt",
                  key: "disbursedAt",
                  width: 110,
                  align: "center",
                  render: (d: string) =>
                    d ? new Date(d).toLocaleDateString("vi-VN") : "—",
                },
              ]}
            />
          </div>
        </Card>
      )}

      {/* Revision History */}
      {report?.revisions && report.revisions.length > 0 && (
        <Card
          className="rounded-2xl border-slate-200/80 shadow-xs"
          title={
            <span className="font-bold text-slate-800 flex items-center gap-2">
              <HistoryOutlined className="text-teal-600" />
              Lịch sử cập nhật báo cáo
            </span>
          }
        >
          <div className="w-full min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white">
            <Table
              size="small"
              scroll={{ x: "max-content" }}
              dataSource={report.revisions}
              rowKey={(r, i) => `${r.version}-${r.action}-${i}`}
              pagination={false}
              columns={[
                {
                  title: "Phiên bản",
                  dataIndex: "version",
                  key: "version",
                  width: 110,
                  render: (v) => (
                    <Tag className="!bg-teal-50 !text-teal-700 !border-teal-200">
                      v{v}
                    </Tag>
                  ),
                },
                {
                  title: "Thao tác",
                  dataIndex: "action",
                  key: "action",
                  width: 170,
                  render: (a: string) => (
                    <Tag
                      color={
                        a === "PUBLISHED"
                          ? "green"
                          : a === "UNPUBLISHED"
                            ? "red"
                            : "default"
                      }
                    >
                      {REVISION_ACTION_LABELS[a] || a}
                    </Tag>
                  ),
                },
                {
                  title: "Ghi chú & Lý do",
                  dataIndex: "notes",
                  key: "notes",
                },
                {
                  title: "Thời gian",
                  dataIndex: "changedAt",
                  key: "changedAt",
                  width: 175,
                  render: (t) =>
                    t ? new Date(t).toLocaleString("vi-VN") : "—",
                },
              ]}
            />
          </div>
        </Card>
      )}

      {/* Publish Confirmation Modal */}
      <Modal
        open={publishModalOpen}
        onCancel={() => setPublishModalOpen(false)}
        title={
          <span className="flex items-center gap-2 text-teal-700 font-bold">
            <CheckCircleOutlined /> Xác nhận công bố chính thức kết quả chiến dịch
          </span>
        }
        onOk={() => publishMutation.mutate()}
        confirmLoading={publishMutation.isPending}
        okText="Xác nhận công bố"
        cancelText="Hủy"
        okButtonProps={{ className: "bg-teal-600 hover:bg-teal-700" }}
      >
        <div className="space-y-3 py-2 text-xs sm:text-sm text-slate-600 leading-relaxed">
          <p>
            Hệ thống sẽ tiến hành <strong>chốt số liệu tài chính</strong> (tổng nhận, hoàn trả, học bổng đã cấp, đã sử dụng) và{" "}
            <strong>công khai danh sách học sinh nhận học bổng</strong> (tuân thủ quy tắc bảo vệ quyền riêng tư) lên trang công khai chiến dịch.
          </p>
          <div>
            <label className="font-semibold text-slate-700 block mb-1">
              Ghi chú đợt công bố (tùy chọn):
            </label>
            <Input
              placeholder="Nhập ghi chú hoặc văn bản phê duyệt nếu có..."
              value={publishNotes}
              onChange={(e) => setPublishNotes(e.target.value)}
              className="rounded-lg"
            />
          </div>
        </div>
      </Modal>

      {/* Unpublish Modal */}
      <Modal
        open={unpublishModalOpen}
        onCancel={() => setUnpublishModalOpen(false)}
        title={
          <span className="flex items-center gap-2 text-rose-600 font-bold">
            <ExclamationCircleOutlined /> Ẩn báo cáo công khai khỏi website
          </span>
        }
        onOk={() => unpublishMutation.mutate()}
        confirmLoading={unpublishMutation.isPending}
        okText="Ẩn báo cáo"
        cancelText="Hủy"
        okButtonProps={{ danger: true }}
      >
        <div className="space-y-3 py-2 text-xs sm:text-sm text-slate-600 leading-relaxed">
          <p>
            Báo cáo tổng kết và danh sách kết quả học bổng sẽ được ẩn khỏi trang công khai. Thao tác này sẽ được ghi nhận vào lịch sử hệ thống.
          </p>
          <div>
            <label className="font-semibold text-slate-700 block mb-1">
              Lý do ẩn báo cáo (bắt buộc, tối thiểu 5 ký tự):
            </label>
            <Input.TextArea
              rows={3}
              placeholder="Nhập lý do ẩn báo cáo (ví dụ: cần cập nhật thêm hình ảnh hoạt động hoặc rà soát lại nội dung)..."
              value={unpublishReason}
              onChange={(e) => setUnpublishReason(e.target.value)}
              className="rounded-lg"
            />
          </div>
        </div>
      </Modal>
    </div>
  );
};
