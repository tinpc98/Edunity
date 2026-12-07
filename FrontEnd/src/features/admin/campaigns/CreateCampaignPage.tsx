import { useState, useEffect } from "react";
import {
  Typography,
  Button,
  Card,
  Form,
  Input,
  InputNumber,
  DatePicker,
  Switch,
  Row,
  Col,
  Select,
  Tag,
  Alert,
  App,
  Space,
} from "antd";
import {
  SaveOutlined,
  RocketOutlined,
  PlusOutlined,
  DeleteOutlined,
  SafetyCertificateOutlined,
} from "@ant-design/icons";
import { useNavigate, useSearchParams } from "react-router-dom";
import { AdminPageHero } from "../../../components/admin";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import dayjs from "dayjs";
import { campaignService, campaignKeys } from "../../../services/campaign.service";
import type { CreateCampaignPayload, ScholarshipPriorityCriterion, ScholarshipPrioritySourceField } from "../../../types/campaign";
import { formatVND } from "../../../types/payment";
import { ROUTES } from "../../../routes/routePaths";
import { getVietnamDateKey, validateCampaignDates } from "../../../utils/vietnamCampaignTime";

  const { Text } = Typography;

const PREDEFINED_CRITERIA_TYPES = [
  {
    value: "POOR_HOUSEHOLD",
    label: "Hộ nghèo",
    sourceField: "HARDSHIP_CATEGORY",
    defaultMatchValue: "POOR_HOUSEHOLD",
    exclusiveGroup: "POVERTY_STATUS",
    needsCustomValue: false,
    helperText: "Xác nhận qua thẩm định thực tế kèm minh chứng giấy chứng nhận hộ nghèo (không tách điểm giấy chứng nhận độc lập)",
  },
  {
    value: "NEAR_POOR_HOUSEHOLD",
    label: "Hộ cận nghèo",
    sourceField: "HARDSHIP_CATEGORY",
    defaultMatchValue: "NEAR_POOR_HOUSEHOLD",
    exclusiveGroup: "POVERTY_STATUS",
    needsCustomValue: false,
    helperText: "Xác nhận qua thẩm định thực tế kèm minh chứng giấy chứng nhận hộ cận nghèo (loại trừ lẫn nhau với Hộ nghèo)",
  },
  {
    value: "ORPHANED",
    label: "Hoàn cảnh mồ côi cha mẹ",
    sourceField: "HARDSHIP_CATEGORY",
    defaultMatchValue: "ORPHANED",
    exclusiveGroup: "ORPHAN_STATUS",
    needsCustomValue: false,
    helperText: "Tự động đối chiếu diện mồ côi từ kết quả xác minh",
  },
  {
    value: "DISADVANTAGED",
    label: "Hoàn cảnh đặc biệt khó khăn",
    sourceField: "HARDSHIP_CATEGORY",
    defaultMatchValue: "SPECIALLY_DIFFICULT",
    exclusiveGroup: null,
    needsCustomValue: false,
    helperText: "Tự động đối chiếu diện hoàn cảnh đặc biệt khó khăn từ kết quả xác minh",
  },
  {
    value: "REMOTE_AREA",
    label: "Khu vực ưu tiên (Vùng sâu, vùng xa, hải đảo)",
    sourceField: "HARDSHIP_CATEGORY",
    defaultMatchValue: "REMOTE_AREA",
    exclusiveGroup: null,
    needsCustomValue: false,
    helperText: "Tự động đối chiếu khu vực vùng sâu, vùng xa từ kết quả xác minh",
  },
  {
    value: "PROVINCE",
    label: "Tỉnh / Thành phố ưu tiên",
    sourceField: "STUDENT_PROVINCE",
    defaultMatchValue: "",
    exclusiveGroup: "LOCATION_PROVINCE",
    needsCustomValue: true,
    valuePlaceholder: "VD: Hà Giang, Cao Bằng, Điện Biên...",
    helperText: "Nhập tên tỉnh/thành phố cần ưu tiên",
  },
  {
    value: "COMMUNE",
    label: "Xã / Phường ưu tiên",
    sourceField: "STUDENT_COMMUNE",
    defaultMatchValue: "",
    exclusiveGroup: null,
    needsCustomValue: true,
    valuePlaceholder: "VD: Xã Mường Tè, Xã Lũng Cú...",
    helperText: "Nhập tên xã/phường cần ưu tiên",
  },
  {
    value: "GRADE_LEVEL",
    label: "Cấp lớp ưu tiên",
    sourceField: "GRADE_LEVEL",
    defaultMatchValue: "",
    exclusiveGroup: "GRADE_LEVEL_GROUP",
    needsCustomValue: true,
    isGradeSelect: true,
    helperText: "Chọn cấp lớp học sinh cần ưu tiên",
  },
];

const GRADE_OPTIONS = [
  { value: "GRADE_1", label: "Lớp 1" },
  { value: "GRADE_2", label: "Lớp 2" },
  { value: "GRADE_3", label: "Lớp 3" },
  { value: "GRADE_4", label: "Lớp 4" },
  { value: "GRADE_5", label: "Lớp 5" },
  { value: "GRADE_6", label: "Lớp 6" },
  { value: "GRADE_7", label: "Lớp 7" },
  { value: "GRADE_8", label: "Lớp 8" },
  { value: "GRADE_9", label: "Lớp 9" },
  { value: "GRADE_10", label: "Lớp 10" },
  { value: "GRADE_11", label: "Lớp 11" },
  { value: "GRADE_12", label: "Lớp 12" },
  { value: "UNIVERSITY_EXAM_PREP", label: "Luyện thi ĐH" },
  { value: "COLLEGE", label: "Cao đẳng" },
  { value: "UNIVERSITY", label: "Đại học" },
];

export default function CreateCampaignPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const urlDraftId = searchParams.get("draftId");
  const queryClient = useQueryClient();
  const { message } = App.useApp();
  const [form] = Form.useForm();
  const [draftCampaignId, setDraftCampaignId] = useState<string | null>(urlDraftId || null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [applyPriorityCriteria, setApplyPriorityCriteria] = useState(false);

  // Watch values for interactive calculations
  const targetBudget = Form.useWatch("targetBudget", form) || 0;
  const awardPerStudent = Form.useWatch("awardAmountPerStudent", form) || 0;
  const expectedSlots =
    awardPerStudent > 0 ? Math.floor(targetBudget / awardPerStudent) : 0;

  // Tự động nạp thông tin nếu mở bản nháp có sẵn (?draftId=...)
  const { data: existingDraft } = useQuery({
    queryKey: campaignKeys.adminDetail(draftCampaignId || ""),
    queryFn: () => (draftCampaignId ? campaignService.adminGetCampaign(draftCampaignId) : null),
    enabled: Boolean(draftCampaignId && draftCampaignId !== "undefined"),
  });

  const isLegacyDirect = existingDraft?.verificationWorkflow === "LEGACY_DIRECT";

  useEffect(() => {
    if (existingDraft && existingDraft.status === "DRAFT") {
      form.setFieldsValue({
        title: existingDraft.title,
        description: existingDraft.description,
        eligibilityCriteria: existingDraft.eligibilityCriteria,
        targetBudget: existingDraft.targetBudget,
        awardAmountPerStudent: existingDraft.awardAmountPerStudent,
        expectedSlots: existingDraft.expectedSlots,
        allowSlotExpansion: existingDraft.allowSlotExpansion,
        ...(existingDraft.verificationWorkflow === "LEGACY_DIRECT"
          ? { paperDeliveryGraceDays: existingDraft.paperDeliveryGraceDays ?? 5 }
          : {}),
        fundingStart: existingDraft.fundingStart ? dayjs(existingDraft.fundingStart) : undefined,
        fundingEnd: existingDraft.fundingEnd ? dayjs(existingDraft.fundingEnd) : undefined,
        applicationStart: existingDraft.applicationStart ? dayjs(existingDraft.applicationStart) : undefined,
        applicationEnd: existingDraft.applicationEnd ? dayjs(existingDraft.applicationEnd) : undefined,
      });
      if (existingDraft.priorityCriteria && existingDraft.priorityCriteria.length > 0) {
        setApplyPriorityCriteria(true);
      }
    }
  }, [existingDraft, form]);

  const createMutation = useMutation({
    mutationFn: (payload: CreateCampaignPayload) => campaignService.createCampaign(payload),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: any }) =>
      campaignService.updateCampaign(id, payload),
  });

  const publishMutation = useMutation({
    mutationFn: (id: string) => campaignService.publishCampaign(id),
  });

  const buildPayload = (values: any): CreateCampaignPayload => {
    const computedSlots =
      values.expectedSlots ||
      (values.awardAmountPerStudent > 0
        ? Math.floor(values.targetBudget / values.awardAmountPerStudent)
        : 1);

    const rawPriorityCriteria = values.priorityCriteria;
    const formattedPriorityCriteria: ScholarshipPriorityCriterion[] = applyPriorityCriteria && Array.isArray(rawPriorityCriteria)
      ? rawPriorityCriteria
          .filter((item: any) => item && (item.type || item.sourceField))
          .map((item: any, index: number) => {
            const template = PREDEFINED_CRITERIA_TYPES.find((t) => t.value === item.type);
            if (template) {
              const customVal = typeof item.customValue === "string" ? item.customValue.trim() : item.customValue || "";
              const matchValue = template.needsCustomValue ? customVal : template.defaultMatchValue;
              const codeSuffix = customVal ? String(customVal).replace(/[^a-zA-Z0-9]/g, "_").toUpperCase() : "";
              const code = codeSuffix ? `${template.value}_${codeSuffix}`.slice(0, 40) : `${template.value}_${index + 1}`.slice(0, 40);
              const selectedGradeOpt = template.isGradeSelect
                ? GRADE_OPTIONS.find((g) => g.value === customVal)
                : null;
              const displayCustomVal = selectedGradeOpt ? selectedGradeOpt.label : customVal;
              const label = template.needsCustomValue && displayCustomVal ? `${template.label}: ${displayCustomVal}` : template.label;
              return {
                code,
                label,
                sourceField: template.sourceField as ScholarshipPrioritySourceField,
                matchValue: matchValue || "DEFAULT",
                points: Number(item.points || 0),
                exclusiveGroup: template.exclusiveGroup,
                enabled: item.enabled !== false,
                order: index + 1,
              };
            }
            return {
              code: item.code || `CRIT_${index + 1}`,
              label: item.label || `Tiêu chí ${index + 1}`,
              sourceField: item.sourceField as ScholarshipPrioritySourceField,
              matchValue: String(item.matchValue || "true"),
              points: Number(item.points || 0),
              exclusiveGroup: item.exclusiveGroup || null,
              enabled: item.enabled !== false,
              order: index + 1,
            };
          })
      : [];

    return {
      title: (values.title || "").trim(),
      description: values.description?.trim(),
      eligibilityCriteria: values.eligibilityCriteria?.trim(),
      targetBudget: Number(values.targetBudget),
      expectedSlots: computedSlots,
      awardAmountPerStudent: Number(values.awardAmountPerStudent),
      priorityCriteria: formattedPriorityCriteria,
      allowSlotExpansion: Boolean(values.allowSlotExpansion),
      ...(isLegacyDirect
        ? { paperDeliveryGraceDays: Number(values.paperDeliveryGraceDays ?? 5) }
        : {}),
      fundingStart: values.fundingStart ? values.fundingStart.toISOString() : null,
      fundingEnd: values.fundingEnd ? values.fundingEnd.toISOString() : null,
      applicationStart: values.applicationStart ? values.applicationStart.toISOString() : null,
      applicationEnd: values.applicationEnd ? values.applicationEnd.toISOString() : null,
      timelineMode: "SEQUENTIAL",
    };
  };

  const handleSaveDraft = async () => {
    if (isSubmitting) return;
    try {
      // Khi Lưu nháp: chỉ bắt buộc các thông tin cốt lõi (Tên chiến dịch, ngân sách, định mức)
      await form.validateFields(["title", "targetBudget", "awardAmountPerStudent"]);
      setIsSubmitting(true);
      const allValues = form.getFieldsValue(true);

      // Nếu có nhập ngày giờ thì kiểm tra logic thứ tự hợp lệ và quy tắc múi giờ Việt Nam
      const dateValidation = validateCampaignDates({
        fundingStart: allValues.fundingStart,
        fundingEnd: allValues.fundingEnd,
        applicationStart: allValues.applicationStart,
        applicationEnd: allValues.applicationEnd,
        timelineMode: "SEQUENTIAL",
      });
      if (!dateValidation.valid) {
        message.error(dateValidation.errorMessage || "Lịch chiến dịch không hợp lệ.");
        if (dateValidation.errorField) form.scrollToField(dateValidation.errorField);
        setIsSubmitting(false);
        return;
      }

      const payload = buildPayload(allValues);
      let campaignId = draftCampaignId;
      if (campaignId) {
        // Cập nhật lại bản nháp đã tạo trước đó để không tạo trùng lặp
        await updateMutation.mutateAsync({ id: campaignId, payload });
      } else {
        const created = await createMutation.mutateAsync(payload);
        campaignId = created.id;
        setDraftCampaignId(campaignId);
        window.history.replaceState(null, "", `?draftId=${campaignId}`);
      }

      queryClient.invalidateQueries({ queryKey: campaignKeys.all });
      message.success("Đã lưu nháp chiến dịch thành công.");
      navigate(ROUTES.ADMIN.CAMPAIGNS);
    } catch (err: any) {
      if (err.errorFields) {
        const firstField = err.errorFields[0]?.name;
        if (firstField) form.scrollToField(firstField);
        message.error("Vui lòng điền tên chiến dịch và mức ngân sách hợp lệ để lưu nháp.");
      } else {
        message.error(err.message || "Không thể lưu nháp chiến dịch.");
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handlePublish = async () => {
    if (isSubmitting) return;
    try {
      // Khi Phát hành ngay: bắt buộc hoàn thiện đầy đủ mọi trường thông tin
      const values = await form.validateFields();

      if (!values.fundingStart || !values.fundingEnd) {
        message.error("Thời gian huy động quỹ là bắt buộc để phát hành chiến dịch.");
        form.scrollToField(!values.fundingStart ? "fundingStart" : "fundingEnd");
        return;
      }
      if (!values.applicationStart || !values.applicationEnd) {
        message.error("Thời gian nhận hồ sơ là bắt buộc để phát hành chiến dịch.");
        form.scrollToField(!values.applicationStart ? "applicationStart" : "applicationEnd");
        return;
      }
      if (!values.eligibilityCriteria?.trim()) {
        message.error("Tiêu chí xét duyệt học bổng (Điều kiện cần) là bắt buộc để phát hành chiến dịch.");
        form.scrollToField("eligibilityCriteria");
        return;
      }

      // Ràng buộc thời gian tuần tự (SEQUENTIAL): Gây quỹ -> Nhận hồ sơ và múi giờ Việt Nam
      const dateValidation = validateCampaignDates({
        fundingStart: values.fundingStart,
        fundingEnd: values.fundingEnd,
        applicationStart: values.applicationStart,
        applicationEnd: values.applicationEnd,
        timelineMode: "SEQUENTIAL",
      });
      if (!dateValidation.valid) {
        message.error(dateValidation.errorMessage || "Lịch chiến dịch không hợp lệ.");
        if (dateValidation.errorField) form.scrollToField(dateValidation.errorField);
        return;
      }

      setIsSubmitting(true);
      const payload = buildPayload(values);

      let campaignId = draftCampaignId;
      if (campaignId) {
        // Cập nhật bản nháp đã tạo trước khi kích hoạt phát hành
        await updateMutation.mutateAsync({ id: campaignId, payload });
      } else {
        const created = await createMutation.mutateAsync(payload);
        campaignId = created.id;
        setDraftCampaignId(campaignId);
        window.history.replaceState(null, "", `?draftId=${campaignId}`);
      }

      if (!campaignId) {
        throw new Error("Không thể xác định mã chiến dịch để phát hành.");
      }

      await publishMutation.mutateAsync(campaignId);
      queryClient.invalidateQueries({ queryKey: campaignKeys.all });
      message.success("Đã tạo và phát hành chiến dịch thành công.");
      navigate(ROUTES.ADMIN.CAMPAIGNS);
    } catch (err: any) {
      if (err.errorFields) {
        const firstField = err.errorFields[0]?.name;
        if (firstField) form.scrollToField(firstField);
        message.error("Vui lòng hoàn thiện các thông tin bắt buộc còn thiếu.");
      } else {
        message.error(err.message || "Không thể phát hành chiến dịch.");
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="flex flex-col gap-5 w-full pb-10">
      <AdminPageHero
        icon={<SafetyCertificateOutlined />}
        title={draftCampaignId ? "Chỉnh sửa chiến dịch học bổng" : "Tạo chiến dịch học bổng mới"}
        crumb={draftCampaignId ? "Chỉnh sửa chiến dịch" : "Tạo chiến dịch mới"}
        parents={[{ label: "Chiến dịch", to: ROUTES.ADMIN.CAMPAIGNS }]}
        description="Thiết lập chương trình tài trợ cộng đồng, ngân sách mục tiêu, định mức học bổng và lịch vận hành."
        extra={
          <div className="flex flex-wrap items-center gap-2.5">
            <Button
              icon={<SaveOutlined />}
              loading={isSubmitting}
              className="rounded-xl font-semibold"
              onClick={handleSaveDraft}
            >
              Lưu nháp
            </Button>
            <Button
              type="primary"
              icon={<RocketOutlined />}
              loading={isSubmitting}
              className="rounded-xl bg-[#0D9488] hover:bg-[#0B746C] font-semibold shadow-xs"
              onClick={handlePublish}
            >
              Phát hành ngay
            </Button>
          </div>
        }
      />

      <Form
        form={form}
        layout="vertical"
        initialValues={{
          targetBudget: 100_000_000,
          awardAmountPerStudent: 2_000_000,
          allowSlotExpansion: false,
        }}
      >
        {/* SECTION A */}
        <Card className="rounded-2xl shadow-sm border-[#D6E5E2] mb-5" title="Thông tin chung">
          <Form.Item
            label="Tên chiến dịch"
            name="title"
            rules={[{ required: true, message: "Vui lòng nhập tên chiến dịch" }]}
          >
            <Input
              size="large"
              className="rounded-xl"
              placeholder="VD: Tiếp sức đến trường 2026 – Nuôi dưỡng tài năng THPT"
            />
          </Form.Item>

          <Form.Item
            label="Mô tả ý nghĩa chiến dịch"
            name="description"
            rules={[{ required: true, message: "Vui lòng nhập mô tả chiến dịch" }]}
          >
            <Input.TextArea
              rows={4}
              className="rounded-xl"
              placeholder="Mô tả hoàn cảnh, ý nghĩa nhân văn và mục tiêu phát triển của chương trình tài trợ..."
            />
          </Form.Item>

          <Form.Item
            label="Tiêu chí xét duyệt học bổng (Điều kiện cần để phát hành)"
            name="eligibilityCriteria"
            rules={[{ required: true, message: "Vui lòng nhập tiêu chí xét duyệt học bổng để phát hành chiến dịch" }]}
          >
            <Input.TextArea
              rows={3}
              className="rounded-xl"
              placeholder="VD: Học sinh có hoàn cảnh khó khăn đạt học lực Khá/Giỏi, tinh thần vượt khó..."
            />
          </Form.Item>
        </Card>

        <Card className="rounded-2xl shadow-sm border-[#D6E5E2] mb-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
            <div>
              <div className="text-base font-semibold text-slate-800">Tiêu chí xếp hạng ưu tiên</div>
              <div className="text-xs text-slate-500 mt-0.5">
                Thiết lập các tiêu chí cộng điểm ưu tiên để hỗ trợ xếp hạng hồ sơ xét duyệt.
              </div>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-slate-600">Áp dụng tiêu chí ưu tiên</span>
              <Switch
                checked={applyPriorityCriteria}
                onChange={(checked) => setApplyPriorityCriteria(checked)}
                checkedChildren="Bật"
                unCheckedChildren="Tắt"
              />
            </div>
          </div>

          {applyPriorityCriteria ? (
            <div className="mt-4 space-y-4">
              <Alert
                type="info"
                showIcon
                className="text-xs rounded-xl"
                message="Quy chế chấm điểm tự động"
                description="Mã tiêu chí, nguồn đối chiếu và nhóm loại trừ được hệ thống tự động ánh xạ. Tiêu chí cùng nhóm loại trừ (ví dụ Hộ nghèo và Hộ cận nghèo) chỉ lấy điểm cao nhất. Điểm ưu tiên hỗ trợ Admin xếp hạng, không tự động cấp hay từ chối hồ sơ."
              />

              <Form.List name="priorityCriteria">
                {(fields, { add, remove }) => (
                  <div className="space-y-3">
                    {fields.map(({ key, name, ...restField }) => (
                      <div key={key} className="rounded-xl border border-slate-200/90 bg-slate-50/70 p-4">
                        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
                          <div className="md:col-span-5">
                            <Form.Item
                              {...restField}
                              name={[name, "type"]}
                              label={<span className="text-xs font-semibold text-slate-700">Loại tiêu chí</span>}
                              rules={[{ required: true, message: "Chọn loại tiêu chí" }]}
                              className="!mb-0"
                            >
                              <Select
                                options={PREDEFINED_CRITERIA_TYPES.map((t) => ({ value: t.value, label: t.label }))}
                                placeholder="Chọn loại tiêu chí ưu tiên"
                                className="w-full"
                              />
                            </Form.Item>
                          </div>

                          <Form.Item
                            noStyle
                            shouldUpdate={(prev, current) =>
                              prev.priorityCriteria?.[name]?.type !== current.priorityCriteria?.[name]?.type
                            }
                          >
                            {({ getFieldValue }) => {
                              const type = getFieldValue(["priorityCriteria", name, "type"]);
                              const tpl = PREDEFINED_CRITERIA_TYPES.find((t) => t.value === type);
                              if (tpl?.needsCustomValue && tpl?.isGradeSelect) {
                                return (
                                  <div className="md:col-span-3">
                                    <Form.Item
                                      {...restField}
                                      name={[name, "customValue"]}
                                      label={<span className="text-xs font-semibold text-slate-700">Cấp lớp cụ thể</span>}
                                      rules={[{ required: true, message: "Chọn cấp lớp" }]}
                                      className="!mb-0"
                                    >
                                      <Select options={GRADE_OPTIONS} placeholder="Chọn cấp lớp" className="w-full" />
                                    </Form.Item>
                                  </div>
                                );
                              }
                              if (tpl?.needsCustomValue) {
                                return (
                                  <div className="md:col-span-3">
                                    <Form.Item
                                      {...restField}
                                      name={[name, "customValue"]}
                                      label={<span className="text-xs font-semibold text-slate-700">Giá trị đối chiếu</span>}
                                      rules={[{ required: true, message: "Nhập giá trị" }]}
                                      className="!mb-0"
                                    >
                                      <Input placeholder={tpl.valuePlaceholder || "Nhập tên địa bàn..."} maxLength={100} />
                                    </Form.Item>
                                  </div>
                                );
                              }
                              return (
                                <div className="md:col-span-3">
                                  <div className="text-xs font-semibold text-slate-700 mb-1">Nguồn đối chiếu</div>
                                  <Tag color="cyan" className="py-0.5 px-2 rounded-md border-cyan-200 text-xs">
                                    Tự động đối chiếu từ hồ sơ
                                  </Tag>
                                </div>
                              );
                            }}
                          </Form.Item>

                          <div className="md:col-span-2">
                            <Form.Item
                              {...restField}
                              name={[name, "points"]}
                              label={<span className="text-xs font-semibold text-slate-700">Điểm cộng</span>}
                              rules={[{ required: true, message: "Nhập điểm", type: "number", min: 0 }]}
                              className="!mb-0"
                            >
                              <InputNumber min={0} step={1} placeholder="0" className="w-full" />
                            </Form.Item>
                          </div>

                          <div className="md:col-span-1">
                            <Form.Item
                              {...restField}
                              name={[name, "enabled"]}
                              label={<span className="text-xs font-semibold text-slate-700">Áp dụng</span>}
                              valuePropName="checked"
                              initialValue={true}
                              className="!mb-0"
                            >
                              <Switch size="small" />
                            </Form.Item>
                          </div>

                          <div className="md:col-span-1 flex md:justify-center items-center pt-5">
                            <Button
                              danger
                              type="text"
                              icon={<DeleteOutlined />}
                              onClick={() => remove(name)}
                              title="Xóa tiêu chí"
                            />
                          </div>
                        </div>
                      </div>
                    ))}
                    <Button
                      type="dashed"
                      block
                      icon={<PlusOutlined />}
                      onClick={() => add({ type: "POOR_HOUSEHOLD", points: 10, enabled: true })}
                      className="rounded-xl h-[38px] font-medium"
                    >
                      Thêm tiêu chí ưu tiên
                    </Button>
                  </div>
                )}
              </Form.List>
            </div>
          ) : (
            <div className="py-4 text-xs text-slate-400 italic">
              Chiến dịch không áp dụng tiêu chí ưu tiên. Hồ sơ sẽ được xét duyệt bình thường mà không tính điểm xếp hạng.
            </div>
          )}
        </Card>

        {/* SECTION B */}
        <Card className="rounded-2xl shadow-sm border-[#D6E5E2] mb-5" title="Ngân sách & Định mức học bổng">
          <Row gutter={24}>
            <Col xs={24} md={12}>
              <Form.Item
                label="Mục tiêu huy động quỹ (VNĐ)"
                name="targetBudget"
                rules={[{ required: true, message: "Vui lòng nhập ngân sách mục tiêu" }]}
              >
                <InputNumber
                  size="large"
                  className="w-full rounded-xl"
                  min={1_000_000}
                  step={10_000_000}
                  formatter={(val) => `${val}`.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}
                  parser={(val) => (val ? Number(val.replace(/\$\s?|(,*)/g, "")) : 0) as any}
                />
              </Form.Item>

              <Form.Item
                label="Mức học bổng cố định / Học viên (VNĐ)"
                name="awardAmountPerStudent"
                rules={[{ required: true, message: "Vui lòng nhập mức học bổng" }]}
              >
                <InputNumber
                  size="large"
                  className="w-full rounded-xl"
                  min={100_000}
                  step={500_000}
                  formatter={(val) => `${val}`.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}
                  parser={(val) => (val ? Number(val.replace(/\$\s?|(,*)/g, "")) : 0) as any}
                />
              </Form.Item>
            </Col>

            <Col xs={24} md={12}>
              <div className="bg-teal-50/70 border border-teal-200/70 rounded-2xl p-6 h-full flex flex-col justify-center">
                <Text className="text-teal-800 font-bold uppercase text-xs tracking-wider mb-2">
                  Tạm tính phân bổ học bổng
                </Text>
                <div className="flex justify-between items-end mb-3 border-b border-teal-200/50 pb-3 text-sm">
                  <span className="text-slate-600">Tổng ngân sách:</span>
                  <span className="font-bold text-slate-900">{formatVND(targetBudget)}</span>
                </div>
                <div className="flex justify-between items-end mb-3 border-b border-teal-200/50 pb-3 text-sm">
                  <span className="text-slate-600">Định mức / học sinh:</span>
                  <span className="font-bold text-slate-900">÷ {formatVND(awardPerStudent)}</span>
                </div>
                <div className="flex justify-between items-end pt-1">
                  <span className="text-teal-950 font-bold text-sm">Số suất học bổng dự kiến:</span>
                  <span className="font-black text-teal-800 text-3xl">
                    {expectedSlots} <span className="text-base font-normal">suất</span>
                  </span>
                </div>
              </div>
            </Col>
          </Row>
        </Card>

        <Card className="rounded-2xl shadow-sm border-[#D6E5E2] mb-5" title="Quy tắc phân bổ suất học bổng">
          <Row gutter={24}>
            <Col xs={24} md={isLegacyDirect ? 12 : 24}>
              <Form.Item
                label="Cho phép tăng số suất khi tài trợ vượt mục tiêu"
                name="allowSlotExpansion"
                valuePropName="checked"
                extra="Nếu bật, số suất chính thức có thể vượt số suất mục tiêu ban đầu khi chiến dịch huy động được nguồn tài trợ vượt mức."
              >
                <Switch />
              </Form.Item>
              {!isLegacyDirect && (
                <Alert
                  type="info"
                  showIcon
                  className="rounded-xl border-[#99F6E4] bg-[#F0F8F6] text-xs"
                  message="Quy trình xác minh qua đơn vị đối tác địa phương / nhà trường"
                  description="Học sinh đăng ký trực tuyến và được đơn vị xác minh địa phương thẩm định trực tiếp. Không yêu cầu học sinh gửi hồ sơ bản giấy về Edunity."
                />
              )}
            </Col>
            {isLegacyDirect && (
              <Col xs={24} md={12}>
                <Form.Item
                  label="Số ngày nhận hồ sơ giấy sau hạn nộp trực tuyến"
                  name="paperDeliveryGraceDays"
                  rules={[{ required: true, message: "Vui lòng chọn thời gian nhận bổ sung hồ sơ giấy" }]}
                >
                  <Space.Compact className="w-full">
                    <InputNumber min={3} max={5} precision={0} className="w-full rounded-l-xl" />
                    <span className="inline-flex items-center px-3 bg-slate-100 text-slate-600 border border-l-0 border-slate-300 rounded-r-xl text-xs font-medium whitespace-nowrap">
                      ngày làm việc
                    </span>
                  </Space.Compact>
                </Form.Item>
              </Col>
            )}
          </Row>
        </Card>

        {/* SECTION C */}
        <Card className="rounded-2xl shadow-sm border-[#D6E5E2] mb-5" title="Khung thời gian hoạt động (Tuần tự: Gây quỹ → Nhận hồ sơ)">
          <div className="mb-4 text-xs text-slate-500 bg-slate-50 p-3 rounded-xl border border-slate-200">
            <strong>Quy tắc tuần tự bắt buộc:</strong> Giai đoạn Gây quỹ phải hoàn tất trước. Thời gian mở nhận hồ sơ phải sau khi kết thúc gây quỹ (không được trùng ngày hoặc chồng lấn).
          </div>
          <Row gutter={24}>
            <Col xs={24} md={12}>
              <div className="font-semibold text-slate-700 mb-2">1. Giai đoạn Gây quỹ (Nhà tài trợ)</div>
              <Row gutter={12}>
                <Col xs={24} sm={12}>
                  <Form.Item
                    label="Bắt đầu gây quỹ"
                    name="fundingStart"
                    rules={[{ required: true, message: "Chọn ngày giờ bắt đầu gây quỹ" }]}
                  >
                    <DatePicker
                      showTime={{ format: "HH:mm" }}
                      format="DD/MM/YYYY HH:mm"
                      size="large"
                      className="w-full rounded-xl"
                      placeholder="dd/MM/yyyy HH:mm"
                    />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={12}>
                  <Form.Item
                    label="Kết thúc gây quỹ"
                    name="fundingEnd"
                    dependencies={["fundingStart"]}
                    rules={[
                      { required: true, message: "Chọn ngày giờ kết thúc gây quỹ" },
                      ({ getFieldValue }) => ({
                        validator(_, value) {
                          const start = getFieldValue("fundingStart");
                          if (!value || !start) {
                            return Promise.resolve();
                          }
                          if (!value.isAfter(start)) {
                            return Promise.reject(new Error("Thời gian kết thúc gây quỹ phải sau thời gian bắt đầu"));
                          }
                          return Promise.resolve();
                        },
                      }),
                    ]}
                  >
                    <DatePicker
                      showTime={{ format: "HH:mm" }}
                      format="DD/MM/YYYY HH:mm"
                      size="large"
                      className="w-full rounded-xl"
                      placeholder="dd/MM/yyyy HH:mm"
                    />
                  </Form.Item>
                </Col>
              </Row>
            </Col>

            <Col xs={24} md={12}>
              <div className="font-semibold text-slate-700 mb-2">2. Giai đoạn Nhận hồ sơ (Học sinh)</div>
              <Row gutter={12}>
                <Col xs={24} sm={12}>
                  <Form.Item
                    label="Mở nhận hồ sơ"
                    name="applicationStart"
                    dependencies={["fundingEnd"]}
                    rules={[
                      { required: true, message: "Chọn ngày giờ mở nhận hồ sơ" },
                      ({ getFieldValue }) => ({
                        validator(_, value) {
                          const fEnd = getFieldValue("fundingEnd");
                          if (!value || !fEnd) {
                            return Promise.resolve();
                          }
                          if (!value.isAfter(fEnd)) {
                            return Promise.reject(new Error("Thời gian mở nhận hồ sơ phải sau thời gian kết thúc gây quỹ"));
                          }
                          const vnFEnd = getVietnamDateKey(fEnd);
                          const vnAStart = getVietnamDateKey(value);
                          if (vnFEnd && vnAStart && vnAStart <= vnFEnd) {
                            return Promise.reject(
                              new Error("Ngày mở nhận hồ sơ phải sau ngày kết thúc gây quỹ theo múi giờ Việt Nam (phải từ ngày hôm sau trở đi, không được mở cùng ngày kể cả khác giờ)")
                            );
                          }
                          return Promise.resolve();
                        },
                      }),
                    ]}
                  >
                    <DatePicker
                      showTime={{ format: "HH:mm" }}
                      format="DD/MM/YYYY HH:mm"
                      size="large"
                      className="w-full rounded-xl"
                      placeholder="dd/MM/yyyy HH:mm"
                    />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={12}>
                  <Form.Item
                    label="Đóng nhận hồ sơ"
                    name="applicationEnd"
                    dependencies={["applicationStart"]}
                    rules={[
                      { required: true, message: "Chọn ngày giờ đóng nhận hồ sơ" },
                      ({ getFieldValue }) => ({
                        validator(_, value) {
                          const aStart = getFieldValue("applicationStart");
                          if (!value || !aStart) {
                            return Promise.resolve();
                          }
                          if (!value.isAfter(aStart)) {
                            return Promise.reject(new Error("Thời gian đóng nhận hồ sơ phải sau thời gian mở nhận hồ sơ"));
                          }
                          return Promise.resolve();
                        },
                      }),
                    ]}
                  >
                    <DatePicker
                      showTime={{ format: "HH:mm" }}
                      format="DD/MM/YYYY HH:mm"
                      size="large"
                      className="w-full rounded-xl"
                      placeholder="dd/MM/yyyy HH:mm"
                    />
                  </Form.Item>
                </Col>
              </Row>
            </Col>
          </Row>
        </Card>
      </Form>
    </div>
  );
}
