import { useEffect } from "react";
import { Alert, Avatar, Button, Card, Form, Input, Skeleton, Typography, message } from "antd";
import { LockOutlined, SaveOutlined, UserOutlined } from "@ant-design/icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { profileService } from "../../services/profile.service";
import { useAuthStore } from "../../stores/auth.store";
import { getFriendlyErrorMessage } from "../../utils/apiErrorMap";
import ParentPhoneSettings from "./ParentPhoneSettings";

const { Title, Text } = Typography;

export default function ParentAccountPage() {
  const queryClient = useQueryClient();
  const user = useAuthStore((state) => state.user);
  const [profileForm] = Form.useForm();
  const [passwordForm] = Form.useForm();

  const profileQuery = useQuery({
    queryKey: ["my-profile", user?.userId],
    queryFn: () => profileService.getMyProfile(),
    enabled: Boolean(user?.userId),
  });

  useEffect(() => {
    if (profileQuery.data) {
      profileForm.setFieldsValue({
        fullName: profileQuery.data.fullName || "",
      });
    }
  }, [profileQuery.data, profileForm]);

  const updateMutation = useMutation({
    mutationFn: (values: { fullName: string }) =>
      profileService.updateMyProfile({
        fullName: values.fullName.trim(),
      }),
    onSuccess: (updated) => {
      queryClient.setQueryData(["my-profile", user?.userId], updated);
      message.success("Đã cập nhật thông tin tài khoản.");
    },
    onError: (err) => message.error(getFriendlyErrorMessage(err, "Không thể cập nhật hồ sơ.")),
  });

  const passwordMutation = useMutation({
    mutationFn: (values: { currentPassword: string; newPassword: string; confirmPassword: string }) =>
      profileService.changePassword({
        currentPassword: values.currentPassword,
        newPassword: values.newPassword,
      }),
    onSuccess: () => {
      passwordForm.resetFields();
      message.success("Đã đổi mật khẩu thành công.");
    },
    onError: (err) => message.error(getFriendlyErrorMessage(err, "Không thể đổi mật khẩu.")),
  });

  if (profileQuery.isPending) return <Skeleton active paragraph={{ rows: 5 }} />;

  const profile = profileQuery.data;

  return (
    <div className="max-w-4xl mx-auto space-y-5">
      <div>
        <Title level={3} className="!m-0 text-slate-900">Tài khoản phụ huynh</Title>
        <Text className="text-sm text-slate-500">Quản lý thông tin liên hệ và bảo mật tài khoản cá nhân.</Text>
      </div>

      {profileQuery.isError && (
        <Alert type="error" showIcon title={getFriendlyErrorMessage(profileQuery.error, "Không tải được hồ sơ tài khoản.")} />
      )}

      <Card className="rounded-2xl border-teal-100 shadow-2xs">
        <div className="flex items-center gap-4 mb-5">
          <Avatar size={64} src={profile?.avatarUrl} icon={<UserOutlined />} className="bg-teal-700 shrink-0" />
          <div className="min-w-0">
            <div className="text-lg font-bold text-slate-900 truncate">{profile?.fullName || user?.fullName}</div>
            <div className="text-sm text-slate-500 truncate">{profile?.email || user?.email}</div>
          </div>
        </div>

        <Form
          form={profileForm}
          layout="vertical"
          onFinish={(values) => updateMutation.mutate(values)}
        >
          <div className="grid grid-cols-1 md:grid-cols-2 gap-x-4">
            <Form.Item
              name="fullName"
              label="Họ và tên"
              rules={[{ required: true, whitespace: true, message: "Vui lòng nhập họ và tên." }]}
            >
              <Input maxLength={100} />
            </Form.Item>
            <Form.Item label="Email đăng nhập">
              <Input value={profile?.email || user?.email || ""} disabled />
            </Form.Item>
          </div>
          <Button
            type="primary"
            htmlType="submit"
            icon={<SaveOutlined />}
            loading={updateMutation.isPending}
            className="bg-teal-700 hover:bg-teal-800 border-none rounded-xl"
          >
            Lưu thay đổi
          </Button>
        </Form>
      </Card>

      <ParentPhoneSettings />
      <Card className="rounded-2xl border-teal-100 shadow-2xs" title={<span className="inline-flex items-center gap-2"><LockOutlined className="text-teal-700" /> Đổi mật khẩu</span>}>
        <Form
          form={passwordForm}
          layout="vertical"
          onFinish={(values) => passwordMutation.mutate(values)}
          className="max-w-md"
        >
          <Form.Item
            name="currentPassword"
            label="Mật khẩu hiện tại"
            rules={[{ required: true, message: "Nhập mật khẩu hiện tại." }]}
          >
            <Input.Password />
          </Form.Item>
          <Form.Item
            name="newPassword"
            label="Mật khẩu mới"
            rules={[
              { required: true, message: "Nhập mật khẩu mới." },
              { min: 8, message: "Mật khẩu tối thiểu 8 ký tự." },
            ]}
          >
            <Input.Password />
          </Form.Item>
          <Form.Item
            name="confirmPassword"
            label="Xác nhận mật khẩu mới"
            dependencies={["newPassword"]}
            rules={[
              { required: true, message: "Xác nhận mật khẩu mới." },
              ({ getFieldValue }) => ({
                validator(_, value) {
                  if (!value || getFieldValue("newPassword") === value) return Promise.resolve();
                  return Promise.reject(new Error("Mật khẩu xác nhận không khớp."));
                },
              }),
            ]}
          >
            <Input.Password />
          </Form.Item>
          <Button
            type="primary"
            htmlType="submit"
            loading={passwordMutation.isPending}
            className="bg-teal-700 hover:bg-teal-800 border-none rounded-xl"
          >
            Cập nhật mật khẩu
          </Button>
        </Form>
      </Card>
    </div>
  );
}
