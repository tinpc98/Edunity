import { useEffect, useRef, useState } from "react";
import { Alert, App, Button, Card, Col, DatePicker, Form, Input, InputNumber, Row, Space, Spin, Upload } from "antd";
import { RocketOutlined, SaveOutlined, UploadOutlined } from "@ant-design/icons";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import dayjs, { type Dayjs } from "dayjs";
import { AdminPageHero } from "../../../components/admin";
import { campaignService, campaignKeys } from "../../../services/campaign.service";
import type { CreateCampaignPayload } from "../../../types/campaign";
import { ROUTES } from "../../../routes/routePaths";
import { validateCampaignDates } from "../../../utils/vietnamCampaignTime";

const dateFields = ["fundingStart", "fundingEnd", "applicationStart", "applicationEnd"] as const;
const labels = ["Bắt đầu gây quỹ", "Kết thúc gây quỹ", "Mở nhận danh sách đề cử", "Hạn gửi danh sách đề cử"];
type CampaignForm = Omit<CreateCampaignPayload, (typeof dateFields)[number] | "scope"> & {
  [Field in (typeof dateFields)[number]]?: Dayjs | null;
};
const initialValues = { awardAmountPerStudent: 2_000_000, targetBudget: 50_000_000, expectedSlots: 25 };
const vietnamToday = () => new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Ho_Chi_Minh", year: "numeric", month: "2-digit", day: "2-digit",
}).format(new Date());
const amountFormatter = (value?: string | number) => value === undefined || value === "" ? "" : Number(value).toLocaleString("vi-VN");
const amountParser = (value?: string) => value ? Number(value.replace(/[^\d-]/g, "")) : 0;

export default function CreateCampaignPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const draftId = params.get("draftId");
  const client = useQueryClient();
  const { message } = App.useApp();
  const [form] = Form.useForm<CampaignForm>();
  const formValues = Form.useWatch((values) => values, form) as CampaignForm | undefined;
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const [uploading, setUploading] = useState(false);
  const [coverPreview, setCoverPreview] = useState<string | null>();
  const loadedDraftId = useRef<string | null>(null);
  const draft = useQuery({
    queryKey: campaignKeys.adminDetail(draftId || ""),
    queryFn: () => campaignService.adminGetCampaign(draftId!),
    enabled: Boolean(draftId),
  });
  const campaign = draft.data;
  const legacy = campaign?.verificationWorkflow === "LEGACY_DIRECT";
  const timelineMode = legacy ? campaign.timelineMode || "PARALLEL" : "SEQUENTIAL";
  const imageUrl = coverPreview === undefined ? campaign?.coverImageUrl : coverPreview;
  const targetBudget = Number(formValues?.targetBudget);
  const awardAmount = Number(formValues?.awardAmountPerStudent);
  const computedExpectedSlots = Number.isFinite(targetBudget) && targetBudget > 0 && Number.isFinite(awardAmount) && awardAmount > 0
    ? Math.floor(targetBudget / awardAmount)
    : 0;
  const dateValidation = validateCampaignDates({ ...formValues, timelineMode });
  const hasValidBudget = Number.isSafeInteger(targetBudget) && targetBudget > 0 &&
    Number.isSafeInteger(awardAmount) && awardAmount > 0 && computedExpectedSlots > 0;
  const publishValid = Boolean(
    formValues?.title?.trim() && formValues?.description?.trim() &&
    formValues?.fundingStart && formValues?.fundingEnd && formValues?.applicationStart && formValues?.applicationEnd &&
    hasValidBudget && dateValidation.valid &&
    (!formValues?.fundingStart || formValues.fundingStart.isAfter(dayjs()))
  );

  const validateDateField = (field: (typeof dateFields)[number]) => async (_: unknown, value?: Dayjs | null) => {
    if (!value?.isValid()) return Promise.resolve();
    if (field === "fundingStart" && value.isBefore(dayjs())) {
      return Promise.reject(new Error("Thời điểm bắt đầu gây quỹ không được ở trong quá khứ."));
    }
    const result = validateCampaignDates({ ...form.getFieldsValue(), [field]: value, timelineMode });
    if (!result.valid && result.errorField === field) return Promise.reject(new Error(result.errorMessage));
    return Promise.resolve();
  };

  const disabledDate = (field: (typeof dateFields)[number]) => (date: Dayjs) => {
    const dateKey = date.format("YYYY-MM-DD");
    const values = form.getFieldsValue();
    const today = vietnamToday();
    if (field === "fundingStart" && dateKey < today) return true;
    if (field === "fundingEnd" && values.fundingStart && dateKey < values.fundingStart.format("YYYY-MM-DD")) return true;
    if (field === "applicationStart" && timelineMode === "SEQUENTIAL" && values.fundingEnd) {
      const endKey = values.fundingEnd.format("YYYY-MM-DD");
      const earliest = dayjs(endKey).add(1, "day").format("YYYY-MM-DD");
      if (dateKey < earliest) return true;
    }
    if (field === "applicationEnd" && values.applicationStart && dateKey < values.applicationStart.format("YYYY-MM-DD")) return true;
    return false;
  };

  const disabledTime = (field: (typeof dateFields)[number]) => (date: Dayjs | null) => {
    if (!date) return {};
    const values = form.getFieldsValue();
    let boundary: Dayjs | null = null;
    let strictlyAfter = true;
    if (field === "fundingStart" && date.isSame(dayjs(), "day")) boundary = dayjs();
    if (field === "fundingEnd" && values.fundingStart?.isSame(date, "day")) boundary = values.fundingStart;
    if (field === "applicationEnd" && values.applicationStart?.isSame(date, "day")) boundary = values.applicationStart;
    if (!boundary) return {};
    const min = boundary.add(strictlyAfter ? 1 : 0, "minute");
    return {
      disabledHours: () => Array.from({ length: 24 }, (_, hour) => hour).filter((hour) => hour < min.hour()),
      disabledMinutes: (hour: number) => hour === min.hour() ? Array.from({ length: 60 }, (_, minute) => minute).filter((minute) => minute < min.minute()) : [],
    };
  };

  useEffect(() => {
    form.setFieldValue("expectedSlots", computedExpectedSlots || undefined);
  }, [computedExpectedSlots, form]);

  useEffect(() => {
    if (!formValues) return;
    void form.validateFields([...dateFields], { validateOnly: true }).catch(() => undefined);
  }, [form, formValues, timelineMode, draftId]);

  useEffect(() => {
    if (!campaign || campaign.status !== "DRAFT" || loadedDraftId.current === campaign.id) return;
    loadedDraftId.current = campaign.id;
    form.setFieldsValue({
      title: campaign.title,
      description: campaign.description,
      coverImagePath: campaign.coverImagePath,
      targetBudget: campaign.targetBudget,
      expectedSlots: campaign.expectedSlots,
      awardAmountPerStudent: campaign.awardAmountPerStudent,
      ...Object.fromEntries(dateFields.map((field) => [field, campaign[field] ? dayjs(campaign[field]) : null])),
    });
  }, [campaign, form]);

  const save = async (publish: boolean) => {
    if (saving.current || uploading) return;
    saving.current = true;
    setBusy(true);
    try {
      if (publish) await form.validateFields();
      else await form.validateFields(["title", "targetBudget", "expectedSlots", "awardAmountPerStudent"]);
      const values = form.getFieldsValue(true);
      const dates = validateCampaignDates({ ...values, timelineMode });
      if (!dates.valid) {
        if (dates.errorField) {
          form.setFields([{ name: dates.errorField, errors: [dates.errorMessage || "Lịch chiến dịch không hợp lệ"] }]);
          form.scrollToField(dates.errorField);
        }
        return;
      }
      const expectedSlots = Math.floor(Number(values.targetBudget) / Number(values.awardAmountPerStudent));
      if (!Number.isSafeInteger(values.targetBudget) || values.targetBudget <= 0 || !Number.isSafeInteger(values.awardAmountPerStudent) || values.awardAmountPerStudent <= 0 || expectedSlots < 1) {
        form.setFields([{ name: "targetBudget", errors: ["Mục tiêu và giá trị mỗi suất phải là số tiền nguyên dương, đủ ngân sách cho ít nhất một suất."] }]);
        return;
      }
      const payload: CreateCampaignPayload = {
        ...values,
        expectedSlots,
        title: values.title.trim(),
        fundingStart: values.fundingStart?.toISOString() ?? null,
        fundingEnd: values.fundingEnd?.toISOString() ?? null,
        applicationStart: values.applicationStart?.toISOString() ?? null,
        applicationEnd: values.applicationEnd?.toISOString() ?? null,
        timelineMode,
      };
      const saved = draftId
        ? await campaignService.updateCampaign(draftId, payload)
        : await campaignService.createCampaign(payload);
      loadedDraftId.current = saved.id;
      client.setQueryData(campaignKeys.adminDetail(saved.id), saved);
      if (!draftId) setParams({ draftId: saved.id }, { replace: true });
      if (publish) await campaignService.publishCampaign(saved.id);
      void client.invalidateQueries({ queryKey: campaignKeys.all });
      message.success(publish ? "Đã phát hành chiến dịch" : "Đã lưu bản nháp");
      navigate(ROUTES.ADMIN.CAMPAIGNS);
    } catch (error: unknown) {
      message.error(error instanceof Error ? error.message : "Vui lòng kiểm tra các trường được đánh dấu");
    } finally {
      saving.current = false;
      setBusy(false);
    }
  };

  const uploadCover = async (file: File) => {
    setUploading(true);
    try {
      const image = await campaignService.uploadCover(file);
      form.setFieldValue("coverImagePath", image.path);
      setCoverPreview(image.url);
    } catch (error) {
      message.error(error instanceof Error ? error.message : "Không thể tải ảnh chiến dịch");
    } finally {
      setUploading(false);
    }
  };

  const unavailable = Boolean(draftId && campaign?.status !== "DRAFT");

  return (
    <div className="space-y-5">
      <AdminPageHero title={draftId ? "Chỉnh sửa chiến dịch nháp" : "Tạo chiến dịch học bổng"} icon={<RocketOutlined />}
        extra={<Space wrap>
          <Button onClick={() => navigate(ROUTES.ADMIN.CAMPAIGNS)}>Về danh sách</Button>
          <Button icon={<SaveOutlined />} disabled={uploading || busy || unavailable} onClick={() => save(false)}>Lưu nháp</Button>
          <Button type="primary" icon={<RocketOutlined />} loading={busy} disabled={uploading || busy || unavailable || !publishValid} onClick={() => save(true)}>Phát hành</Button>
        </Space>} />
      {draft.isLoading ? <Spin /> : unavailable ? <Alert type="error" showIcon title="Không mở được bản nháp chiến dịch" /> : (
        <Form<CampaignForm> form={form} layout="vertical" initialValues={initialValues} disabled={busy} onValuesChange={(changed) => {
          if ("targetBudget" in changed || "awardAmountPerStudent" in changed) {
            const budget = Number(form.getFieldValue("targetBudget"));
            const award = Number(form.getFieldValue("awardAmountPerStudent"));
            const slots = Number.isSafeInteger(budget) && budget > 0 && Number.isSafeInteger(award) && award > 0
              ? Math.floor(budget / award) : undefined;
            form.setFieldValue("expectedSlots", slots && slots > 0 ? slots : undefined);
          }
        }}>
          <Card title="Thông tin chiến dịch" className="mb-4 rounded-2xl">
            <Form.Item label="Tên chiến dịch" name="title" rules={[{ required: true, whitespace: true }]}><Input /></Form.Item>
            <Form.Item label="Mô tả" name="description" rules={[{ required: true, whitespace: true }]}><Input.TextArea rows={3} /></Form.Item>
            <Form.Item name="coverImagePath" hidden><Input /></Form.Item>
            <Form.Item label="Ảnh chiến dịch">
              {imageUrl && <img src={imageUrl} alt="Ảnh chiến dịch" className="mb-3 max-h-32 rounded-lg object-cover" />}
              <Space wrap>
                <Upload accept="image/png,image/jpeg,image/webp" showUploadList={false}
                  beforeUpload={(file) => { void uploadCover(file); return false; }} disabled={uploading || busy}>
                  <Button icon={<UploadOutlined />} loading={uploading}>Tải ảnh</Button>
                </Upload>
                {imageUrl && <Button onClick={() => { form.setFieldValue("coverImagePath", null); setCoverPreview(null); }}>Bỏ ảnh</Button>}
              </Space>
            </Form.Item>
          </Card>
          <Card title="Ngân sách và thời gian" className="mb-4 rounded-2xl">
            <Row gutter={16}>
              <Col xs={24} md={8}><Form.Item label="Mục tiêu gây quỹ (VNĐ)" name="targetBudget" rules={[{ required: true, message: "Vui lòng nhập mục tiêu gây quỹ." }, { validator: (_, value) => value == null || (Number.isSafeInteger(value) && value > 0) ? Promise.resolve() : Promise.reject(new Error("Mục tiêu phải là số nguyên dương.")) }]}><InputNumber className="w-full" min={1} precision={0} formatter={amountFormatter} parser={amountParser} /></Form.Item></Col>
              <Col xs={24} md={8}><Form.Item label="Giá trị mỗi suất (VNĐ)" name="awardAmountPerStudent" rules={[{ required: true, message: "Vui lòng nhập giá trị mỗi suất." }, { validator: (_, value) => value == null || (Number.isSafeInteger(value) && value > 0) ? Promise.resolve() : Promise.reject(new Error("Giá trị mỗi suất phải là số nguyên dương.")) }]}><InputNumber className="w-full" min={1} precision={0} formatter={amountFormatter} parser={amountParser} /></Form.Item></Col>
              <Col xs={24} md={8}><Form.Item label="Số suất dự kiến" name="expectedSlots" tooltip="Tự tính bằng mục tiêu gây quỹ chia cho giá trị mỗi suất, làm tròn xuống."><InputNumber className="w-full" readOnly controls={false} precision={0} placeholder="Tự động tính" /></Form.Item></Col>
              {dateFields.map((field, index) => <Col xs={24} sm={12} xl={6} key={field}>
                <Form.Item label={labels[index]} name={field} dependencies={[...dateFields]} rules={[{ required: true, message: "Vui lòng chọn thời gian." }, { validator: validateDateField(field) }]}>
                  <DatePicker className="w-full" showTime={{ format: "HH:mm" }} format="DD/MM/YYYY HH:mm" disabledDate={disabledDate(field)} disabledTime={disabledTime(field)} />
                </Form.Item>
              </Col>)}
            </Row>
            {timelineMode === "SEQUENTIAL" && <Alert showIcon type="info" title="Nhận đề cử từ ngày sau ngày kết thúc gây quỹ theo giờ Việt Nam" />}
          </Card>
        </Form>
      )}
    </div>
  );
}
