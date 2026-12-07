import { useEffect, useState } from "react";
import {
  Modal,
  Form,
  Input,
  Select,
  Button,
  Space,
  Row,
  Col,
  Divider,
  Typography,
  App,
  Radio,
  Checkbox,
  Alert,
} from "antd";
import {
  BankOutlined,
  UserAddOutlined,
  CheckCircleOutlined,
  KeyOutlined,
} from "@ant-design/icons";
import { ProvinceSelect } from "../../../components/location/ProvinceSelect";
import { WardSelect } from "../../../components/location/WardSelect";
import { verificationOrganizationService } from "../../../services/verificationOrganization.service";
import {
  VERIFICATION_ORG_TYPE_LABELS,
  type VerificationOrgScopeType,
} from "../../../types/verificationOrganization";

const { Text } = Typography;
const { Option } = Select;

export interface InitialOrgLocation {
  scopeType?: VerificationOrgScopeType;
  provinceCode?: string;
  provinceName?: string;
  wardCode?: string;
  wardName?: string;
  schoolName?: string;
}

interface CreateVerificationOrganizationModalProps {
  open: boolean;
  onClose: () => void;
  onSuccess: (newOrgId?: string) => void;
  initialLocation?: InitialOrgLocation | null;
}

function generateTempPassword(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  let body = "";
  for (let i = 0; i < 6; i++) {
    body += chars[Math.floor(Math.random() * chars.length)];
  }
  return `Ed@${body}9`;
}

export default function CreateVerificationOrganizationModal({
  open,
  onClose,
  onSuccess,
  initialLocation,
}: CreateVerificationOrganizationModalProps) {
  const { message } = App.useApp();
  const [loading, setLoading] = useState(false);
  const [form] = Form.useForm();

  const scopeType = Form.useWatch(["scope", "scopeType"], form) || "RESIDENCE";
  const scopeProvinceCode = Form.useWatch(["scope", "provinceCode"], form);
  const scopeCoverage = Form.useWatch(["scope", "coverage"], form) || "ENTIRE_PROVINCE";
  const scopeWardCodes = Form.useWatch(["scope", "wardCodes"], form);

  useEffect(() => {
    if (!open) return;
    if (initialLocation) {
      const hasWard = Boolean(initialLocation.wardCode);
      form.setFieldsValue({
        type: initialLocation.scopeType === "SCHOOL" ? "SCHOOL" : "LOCAL_AUTHORITY",
        provinceCode: initialLocation.provinceCode || undefined,
        provinceName: initialLocation.provinceName || undefined,
        scope: {
          scopeType: initialLocation.scopeType || "RESIDENCE",
          coverage: hasWard ? "SELECTED_WARDS" : "ENTIRE_PROVINCE",
          provinceCode: initialLocation.provinceCode || undefined,
          provinceName: initialLocation.provinceName || undefined,
          wardCodes: initialLocation.wardCode ? [initialLocation.wardCode] : [],
          schoolNamesRaw: initialLocation.schoolName || "",
        },
        adminConfirmedApproval: false,
      });
    } else {
      form.setFieldsValue({
        type: "LOCAL_AUTHORITY",
        scope: {
          scopeType: "RESIDENCE",
          coverage: "ENTIRE_PROVINCE",
          wardCodes: [],
        },
        adminConfirmedApproval: false,
      });
    }
  }, [open, initialLocation, form]);

  const handleClose = () => {
    form.resetFields();
    onClose();
  };

  const handleFinish = async () => {
    try {
      const values = await form.validateFields();
      setLoading(true);

      const sType: VerificationOrgScopeType = values.scope?.scopeType || "RESIDENCE";
      const schools = values.scope?.schoolNamesRaw
        ? String(values.scope.schoolNamesRaw)
            .split("\n")
            .map((s: string) => s.trim())
            .filter(Boolean)
        : [];

      const coverage =
        sType === "RESIDENCE"
          ? values.scope?.coverage === "SELECTED_WARDS" &&
            Array.isArray(values.scope?.wardCodes) &&
            values.scope.wardCodes.length > 0
            ? "SELECTED_WARDS"
            : "ENTIRE_PROVINCE"
          : "SELECTED_WARDS";

      const scopesPayload = [
        {
          scopeType: sType,
          coverage,
          provinceCode: values.scope?.provinceCode || null,
          provinceName: values.scope?.provinceName || null,
          wardCodes: coverage === "SELECTED_WARDS" ? values.scope?.wardCodes || [] : [],
          wardNames: [],
          schoolIds: schools,
          schoolNames: schools,
        },
      ];

      const payload: Record<string, unknown> = {
        name: values.name.trim(),
        type: values.type,
        phone: values.phone?.trim() || null,
        address: values.address?.trim() || null,
        provinceCode: values.scope?.provinceCode || null,
        provinceName: values.scope?.provinceName || null,
        scopes: scopesPayload,
        adminConfirmedApproval: values.adminConfirmedApproval === true,
        firstManager: {
          fullName: values.firstManager.fullName.trim(),
          email: values.firstManager.email.trim().toLowerCase(),
          temporaryPassword: values.firstManager.temporaryPassword,
          position: "Người phụ trách xác minh",
        },
      };

      const result = await verificationOrganizationService.createOrganization(payload);
      const isActive = result.organization?.status === "ACTIVE";
      message.success(
        isActive
          ? `Đã tạo và kích hoạt đối tác "${result.organization.name}" cùng tài khoản người phụ trách!`
          : `Đã tạo đối tác "${result.organization.name}" và cấp tài khoản người phụ trách (chưa kích hoạt do chưa tích xác nhận chấp thuận).`
      );
      form.resetFields();
      onSuccess(result.organization._id);
      onClose();
    } catch (err: any) {
      if (err?.errorFields) return;
      message.error(err?.message || "Có lỗi xảy ra khi tạo đối tác xác minh");
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal
      title={
        <div className="flex items-center gap-2">
          <BankOutlined className="text-[#0D9488]" />
          <span className="text-lg font-bold text-[#163B40]">
            Tạo đối tác xác minh & cấp tài khoản
          </span>
        </div>
      }
      open={open}
      onCancel={handleClose}
      width={720}
      footer={null}
      destroyOnHidden
    >
      <Form
        form={form}
        layout="vertical"
        className="pt-2"
        initialValues={{
          type: "LOCAL_AUTHORITY",
          scope: { scopeType: "RESIDENCE", coverage: "ENTIRE_PROVINCE", wardCodes: [] },
          adminConfirmedApproval: false,
        }}
      >
        {/* PHẦN 1: THÔNG TIN ĐƠN VỊ & PHẠM VI PHỤ TRÁCH */}
        <div className="mb-2 flex items-center gap-2">
          <BankOutlined className="text-[#0D9488]" />
          <Text strong className="text-sm text-[#163B40] uppercase tracking-wide">
            1. Thông tin đơn vị & Phạm vi phụ trách
          </Text>
        </div>

        <Row gutter={16}>
          <Col xs={24} sm={14}>
            <Form.Item
              label="Tên đơn vị xác minh"
              name="name"
              rules={[{ required: true, message: "Vui lòng nhập tên đơn vị" }]}
            >
              <Input placeholder="VD: UBND Phường Thủ Dầu Một hoặc THPT Nguyễn Trãi" />
            </Form.Item>
          </Col>
          <Col xs={24} sm={10}>
            <Form.Item
              label="Loại hình tổ chức"
              name="type"
              rules={[{ required: true, message: "Vui lòng chọn loại hình" }]}
            >
              <Select placeholder="Chọn loại hình">
                {Object.entries(VERIFICATION_ORG_TYPE_LABELS).map(([k, v]) => (
                  <Option key={k} value={k}>
                    {v}
                  </Option>
                ))}
              </Select>
            </Form.Item>
          </Col>
        </Row>

        <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 mb-4 space-y-2">
          <Form.Item
            label="Phạm vi phụ trách"
            name={["scope", "scopeType"]}
            className="mb-2"
            rules={[{ required: true }]}
          >
            <Radio.Group buttonStyle="solid" size="small">
              <Radio.Button value="RESIDENCE">Theo địa bàn cư trú (Tỉnh / Xã)</Radio.Button>
              <Radio.Button value="SCHOOL">Theo trường học</Radio.Button>
            </Radio.Group>
          </Form.Item>

          {scopeType === "RESIDENCE" ? (
            <>
              <Row gutter={12}>
                <Col xs={24} sm={12}>
                  <Form.Item
                    label="Tỉnh / Thành phố"
                    name={["scope", "provinceCode"]}
                    rules={[{ required: true, message: "Vui lòng chọn tỉnh / thành phố" }]}
                    className="mb-2"
                  >
                    <ProvinceSelect
                      value={scopeProvinceCode}
                      onChange={(code, province) => {
                        form.setFieldsValue({
                          scope: {
                            ...form.getFieldValue("scope"),
                            provinceCode: code,
                            provinceName: province?.name || code,
                            wardCodes: [],
                          },
                        });
                      }}
                    />
                  </Form.Item>
                  <Form.Item name={["scope", "provinceName"]} hidden>
                    <Input />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={12}>
                  <Form.Item
                    label="Quy mô địa bàn"
                    name={["scope", "coverage"]}
                    className="mb-2"
                  >
                    <Radio.Group>
                      <Radio value="ENTIRE_PROVINCE">Toàn tỉnh/TP</Radio>
                      <Radio value="SELECTED_WARDS">Xã/Phường cụ thể</Radio>
                    </Radio.Group>
                  </Form.Item>
                </Col>
              </Row>

              {scopeCoverage === "SELECTED_WARDS" && (
                <Form.Item
                  label="Xã / Phường phụ trách"
                  name={["scope", "wardCodes"]}
                  rules={[{ required: true, message: "Vui lòng chọn ít nhất 1 xã/phường" }]}
                  className="mb-0"
                >
                  <WardSelect
                    provinceCode={scopeProvinceCode}
                    mode="multiple"
                    disabled={!scopeProvinceCode}
                    placeholder={
                      scopeProvinceCode
                        ? "Chọn một hoặc nhiều xã/phường"
                        : "Vui lòng chọn tỉnh/thành phố trước"
                    }
                    value={scopeWardCodes}
                    onChange={(val) => {
                      form.setFieldValue(
                        ["scope", "wardCodes"],
                        Array.isArray(val) ? val : val ? [val] : []
                      );
                    }}
                  />
                </Form.Item>
              )}
            </>
          ) : (
            <Form.Item
              label="Trường học phụ trách (mỗi dòng 1 tên trường)"
              name={["scope", "schoolNamesRaw"]}
              rules={[{ required: true, message: "Vui lòng nhập tên trường học" }]}
              className="mb-0"
            >
              <Input.TextArea
                rows={2}
                placeholder="VD: THPT Thủ Dầu Một"
              />
            </Form.Item>
          )}
        </div>

        <Row gutter={16}>
          <Col xs={24} sm={10}>
            <Form.Item label="Số điện thoại liên hệ (không bắt buộc)" name="phone">
              <Input placeholder="VD: 0274.3822.xxx" />
            </Form.Item>
          </Col>
          <Col xs={24} sm={14}>
            <Form.Item label="Địa chỉ trụ sở (không bắt buộc)" name="address">
              <Input placeholder="Số nhà, đường, phường/xã..." />
            </Form.Item>
          </Col>
        </Row>

        <Divider className="my-3" />

        {/* PHẦN 2: TÀI KHOẢN NGƯỜI PHỤ TRÁCH (MANAGER) */}
        <div className="mb-2 flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <UserAddOutlined className="text-[#0D9488]" />
            <Text strong className="text-sm text-[#163B40] uppercase tracking-wide">
              2. Tài khoản người phụ trách đơn vị
            </Text>
          </div>
          <Button
            size="small"
            type="link"
            icon={<KeyOutlined />}
            className="text-teal-700 font-semibold p-0"
            onClick={() =>
              form.setFieldValue(["firstManager", "temporaryPassword"], generateTempPassword())
            }
          >
            Tạo mật khẩu tạm ngẫu nhiên
          </Button>
        </div>

        <Row gutter={16}>
          <Col xs={24} sm={12}>
            <Form.Item
              label="Họ và tên người phụ trách"
              name={["firstManager", "fullName"]}
              rules={[{ required: true, message: "Vui lòng nhập họ tên" }]}
            >
              <Input placeholder="VD: Nguyễn Văn An" />
            </Form.Item>
          </Col>
          <Col xs={24} sm={12}>
            <Form.Item
              label="Email đăng nhập"
              name={["firstManager", "email"]}
              rules={[
                { required: true, message: "Vui lòng nhập email đăng nhập" },
                { type: "email", message: "Email không hợp lệ" },
              ]}
            >
              <Input placeholder="phutrach@donvi.gov.vn" />
            </Form.Item>
          </Col>
        </Row>

        <Form.Item
          label="Mật khẩu tạm thời"
          name={["firstManager", "temporaryPassword"]}
          rules={[
            { required: true, message: "Vui lòng nhập mật khẩu tạm thời" },
            { min: 8, message: "Mật khẩu tạm thời tối thiểu 8 ký tự" },
          ]}
          extra="Người phụ trách đăng nhập ngay tại trang đăng nhập và sẽ được yêu cầu đổi mật khẩu ở lần đăng nhập đầu tiên."
        >
          <Input.Password placeholder="Tối thiểu 8 ký tự (VD: Ed@123456)" />
        </Form.Item>

        {/* PHẦN 3: XÁC NHẬN & KÍCH HOẠT NGAY */}
        <div className="p-3.5 rounded-xl bg-teal-50/70 border border-teal-200 mb-4">
          <Form.Item
            name="adminConfirmedApproval"
            valuePropName="checked"
            className="mb-0"
          >
            <Checkbox className="font-semibold text-teal-950 text-xs sm:text-sm">
              Tôi xác nhận đã kiểm tra thông tin và chấp thuận đơn vị tham gia xác minh hồ sơ học bổng.
            </Checkbox>
          </Form.Item>
          <div className="text-[11px] text-teal-800 mt-1 pl-6">
            Khi tích xác nhận, đơn vị sẽ được kích hoạt ngay để tiếp nhận phân công hồ sơ (chỉ cần 1 tài khoản người phụ trách, không bắt buộc tạo thêm chuyên viên).
          </div>
        </div>

        <Alert
          type="info"
          showIcon
          className="mb-4 text-xs rounded-xl"
          title="Đơn vị có thể hoạt động ngay chỉ với 1 người phụ trách. Nếu đơn vị có nhiều cán bộ, bạn có thể thêm tài khoản chuyên viên xác minh sau trong trang chi tiết đơn vị."
        />

        <div className="flex justify-end gap-2 pt-3 border-t border-gray-100">
          <Space>
            <Button onClick={handleClose}>Hủy</Button>
            <Button
              type="primary"
              onClick={handleFinish}
              loading={loading}
              icon={<CheckCircleOutlined />}
              className="bg-[#0D9488] hover:!bg-[#0F766E] font-semibold"
            >
              Tạo đối tác và cấp tài khoản
            </Button>
          </Space>
        </div>
      </Form>
    </Modal>
  );
}
