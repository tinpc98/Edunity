import { useState, useEffect } from "react";
import { useSearchParams, useNavigate } from "react-router-dom";
import {
  Card,
  Form,
  Input,
  Button,
  Typography,
  Skeleton,
  Result,
  Tag,
  Descriptions,
  App,
} from "antd";
import {
  SafetyCertificateOutlined,
  LockOutlined,
  UserOutlined,
  PhoneOutlined,
  BankOutlined,
} from "@ant-design/icons";
import { verificationOrganizationService } from "../../services/verificationOrganization.service";
import type { ValidateInvitationResult } from "../../types/verificationOrganization";
import {
  VERIFICATION_MEMBER_ROLE_LABELS,
} from "../../types/verificationOrganization";
import { ROUTES } from "../../routes/routePaths";

const { Title, Paragraph } = Typography;

export default function AcceptVerifierInvitationPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { message } = App.useApp();

  const token = searchParams.get("token") || window.location.hash.replace("#", "") || "";

  const [loading, setLoading] = useState(true);
  const [validating, setValidating] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [invitationData, setInvitationData] = useState<ValidateInvitationResult | null>(null);
  const [isSuccess, setIsSuccess] = useState(false);

  const [form] = Form.useForm();

  useEffect(() => {
    if (!token) {
      setErrorMsg("Liên kết kích hoạt không hợp lệ hoặc thiếu mã token.");
      setValidating(false);
      setLoading(false);
      return;
    }

    const validate = async () => {
      try {
        setValidating(true);
        const data = await verificationOrganizationService.validateInvitation(token);
        setInvitationData(data);
        form.setFieldsValue({
          fullName: data.user.fullName || "",
          phone: data.user.phone || "",
        });
      } catch (err: any) {
        setErrorMsg(err?.message || "Lời mời không hợp lệ hoặc đã hết hạn.");
      } finally {
        setValidating(false);
        setLoading(false);
      }
    };

    validate();
  }, [token, form]);

  const handleSubmit = async (values: any) => {
    try {
      setLoading(true);
      await verificationOrganizationService.acceptInvitation({
        token,
        password: values.password,
        fullName: values.fullName,
        phone: values.phone,
      });
      setIsSuccess(true);
      message.success("Kích hoạt tài khoản thành công!");
    } catch (err: any) {
      message.error(err?.message || "Có lỗi xảy ra khi kích hoạt tài khoản.");
    } finally {
      setLoading(false);
    }
  };

  if (validating) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-4">
        <Card className="w-full max-w-md shadow-md border-gray-200 p-6">
          <Skeleton active paragraph={{ rows: 4 }} />
        </Card>
      </div>
    );
  }

  if (errorMsg) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-4">
        <Card className="w-full max-w-md shadow-md border-gray-200">
          <Result
            status="error"
            title="Lời mời không hợp lệ"
            subTitle={errorMsg}
            extra={[
              <Button type="primary" key="login" onClick={() => navigate(ROUTES.AUTH.LOGIN)}>
                Về trang đăng nhập
              </Button>,
            ]}
          />
        </Card>
      </div>
    );
  }

  if (isSuccess) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-4">
        <Card className="w-full max-w-md shadow-md border-gray-200">
          <Result
            status="success"
            title="Kích hoạt tài khoản thành công!"
            subTitle={`Chào mừng bạn đã gia nhập ${invitationData?.organization.name}. Bạn có thể đăng nhập ngay bằng mật khẩu vừa tạo.`}
            extra={[
              <Button
                type="primary"
                key="login"
                className="bg-[#0D9488]"
                onClick={() => navigate(ROUTES.AUTH.LOGIN)}
              >
                Đăng nhập ngay
              </Button>,
            ]}
          />
        </Card>
      </div>
    );
  }

  const roleConfig = invitationData?.member.memberRole
    ? VERIFICATION_MEMBER_ROLE_LABELS[invitationData.member.memberRole]
    : null;

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-4 sm:p-6">
      <Card className="w-full max-w-lg shadow-lg border-[#D6E5E2] rounded-2xl">
        {/* Header */}
        <div className="text-center mb-6">
          <div className="w-14 h-14 rounded-2xl bg-[#E5F5F1] text-[#0D9488] flex items-center justify-center text-3xl mx-auto mb-3 shadow-sm">
            <SafetyCertificateOutlined />
          </div>
          <Title level={3} className="text-[#163B40] m-0">
            Kích hoạt tài khoản đối tác xác minh
          </Title>
          <Paragraph className="text-gray-500 text-sm mt-1">
            Thiết lập mật khẩu để hoàn tất tiếp nhận lời mời tham gia xác minh học bổng Edunity.
          </Paragraph>
        </div>

        {/* Invitation Info Box */}
        <div className="bg-[#F5FAF9] border border-[#D6E5E2] rounded-xl p-4 mb-6">
          <div className="flex items-center gap-2 mb-2">
            <BankOutlined className="text-[#0D9488]" />
            <span className="font-semibold text-gray-800 text-sm">
              {invitationData?.organization.name}
            </span>
          </div>
          <Descriptions column={1} size="small" className="text-xs">
            <Descriptions.Item label="Email">
              <span className="font-mono text-gray-700">{invitationData?.user.email}</span>
            </Descriptions.Item>
            <Descriptions.Item label="Vai trò">
              {roleConfig && <Tag color={roleConfig.color}>{roleConfig.label}</Tag>}
            </Descriptions.Item>
            {invitationData?.member.position && (
              <Descriptions.Item label="Chức danh">
                {invitationData?.member.position}
              </Descriptions.Item>
            )}
          </Descriptions>
        </div>

        {/* Form */}
        <Form form={form} layout="vertical" onFinish={handleSubmit}>
          <Form.Item
            label="Họ và tên"
            name="fullName"
            rules={[{ required: true, message: "Vui lòng nhập họ và tên" }]}
          >
            <Input prefix={<UserOutlined className="text-gray-400" />} placeholder="Họ và tên cán bộ" />
          </Form.Item>

          <Form.Item label="Số điện thoại" name="phone">
            <Input prefix={<PhoneOutlined className="text-gray-400" />} placeholder="Số điện thoại liên hệ" />
          </Form.Item>

          <Form.Item
            label="Mật khẩu mới (tối thiểu 8 ký tự)"
            name="password"
            rules={[
              { required: true, message: "Vui lòng nhập mật khẩu" },
              { min: 8, message: "Mật khẩu phải có ít nhất 8 ký tự" },
            ]}
          >
            <Input.Password prefix={<LockOutlined className="text-gray-400" />} placeholder="Mật khẩu an toàn" />
          </Form.Item>

          <Form.Item
            label="Xác nhận mật khẩu"
            name="confirmPassword"
            dependencies={["password"]}
            rules={[
              { required: true, message: "Vui lòng xác nhận mật khẩu" },
              ({ getFieldValue }) => ({
                validator(_, value) {
                  if (!value || getFieldValue("password") === value) {
                    return Promise.resolve();
                  }
                  return Promise.reject(new Error("Mật khẩu xác nhận không khớp"));
                },
              }),
            ]}
          >
            <Input.Password prefix={<LockOutlined className="text-gray-400" />} placeholder="Nhập lại mật khẩu" />
          </Form.Item>

          <Button
            type="primary"
            htmlType="submit"
            size="large"
            block
            loading={loading}
            className="bg-[#0D9488] hover:bg-[#0F766E] font-semibold mt-2"
          >
            Kích hoạt tài khoản & Tham gia
          </Button>
        </Form>
      </Card>
    </div>
  );
}
