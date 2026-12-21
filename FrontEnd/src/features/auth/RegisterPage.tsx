import { useRef, useState } from "react";
import {
  Alert,
  App as AntdApp,
  Button,
  Checkbox,
  Form,
  Input,
  Select,
  Tag,
} from "antd";
import {
  CheckCircleFilled,
  LockOutlined,
  MailOutlined,
  UserOutlined,
} from "@ant-design/icons";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, Navigate, useNavigate } from "react-router-dom";

import { registerUser } from "../../services/auth.service";
import { useAuthStore } from "../../stores/auth.store";
import { ROUTES } from "../../routes/routePaths";
import type { StudentRegisterPayload } from "../../types/auth";
import { getAuthErrorMessage } from "../../utils/apiErrorMap";
import { getVietnamDateKey } from "../../utils/vietnamCampaignTime";
import { getRoleHome } from "./authRedirect";
import {
  parentPhoneApi,
  relationshipOptions,
  type ParentDeclaration,
} from "../family/parentPhoneApi";
import { ParentPhoneError } from "../family/ParentOtpFields";

interface RegisterFormValues {
  fullName: string;
  email: string;
  password: string;
  confirmPassword: string;
  agreement: boolean;
  dateOfBirth: string;
  parent?: ParentDeclaration;
}

function canRegisterWithoutParent(dateOfBirth?: string) {
  if (!dateOfBirth || !/^\d{4}-\d{2}-\d{2}$/.test(dateOfBirth)) return false;
  const today = getVietnamDateKey(new Date());
  const sixteenthBirthday = `${Number(dateOfBirth.slice(0, 4)) + 16}${dateOfBirth.slice(4)}`;
  return today !== null && today >= sixteenthBirthday;
}

const benefits = [
  "Học trực tiếp cùng giáo viên phù hợp",
  "Theo dõi lịch học dễ dàng",
  "Khám phá lớp học và cơ hội học bổng",
];

export default function RegisterPage() {
  const [form] = Form.useForm<RegisterFormValues>();
  const [step, setStep] = useState(1);
  const dateOfBirth = Form.useWatch("dateOfBirth", { form, preserve: true });
  const needsParentStep = step === 2 || !canRegisterWithoutParent(dateOfBirth);
  const [emailError, setEmailError] = useState<string | undefined>(undefined);
  const studentDraft = useRef<RegisterFormValues | undefined>(undefined);
  const { notification: notificationApi } = AntdApp.useApp();
  const navigate = useNavigate();
  const setAuth = useAuthStore((state) => state.setAuth);
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const user = useAuthStore((state) => state.user);

  const registerMutation = useMutation({
    mutationFn: (payload: StudentRegisterPayload) => registerUser(payload),
    onSuccess: (registration) => {
      const session = registration.authSession;
      setAuth(session.user, session.accessToken, session.refreshToken, true);
      studentDraft.current = undefined;
      setEmailError(undefined);
      form.resetFields();
      notificationApi.success({
        title: "Đăng ký tài khoản thành công",
        description: `Chào mừng ${session.user.fullName} đến với Edunity.`,
        placement: "topRight",
      });
      navigate(ROUTES.STUDENT.HOME, { replace: true });
    },
    onError: (error: unknown) => {
      const message = getAuthErrorMessage(error);
      const code = (error as { code?: string })?.code;
      if (code === "DUPLICATE_EMAIL") {
        setStep(1);
        setEmailError("Email này đã được sử dụng.");
      } else if (code === "STUDENT_PARENT_CONTACT_REQUIRED") {
        setStep(2);
      }
      notificationApi.error({
        title: "Đăng ký thất bại",
        description: message,
        placement: "topRight",
      });
    },
  });
  const resend = useMutation({
    mutationFn: (id: string) => parentPhoneApi.resend(id),
  });
  const invitation = registerMutation.data?.parentInvitation;
  const invitationId = invitation?.id;
  const deliveryStatus = useQuery({
    queryKey: ["registration-phone-invitation", invitationId],
    queryFn: async () =>
      (await parentPhoneApi.studentLinks()).find(
        (link) => link.id === invitationId,
      )?.delivery ?? null,
    enabled: Boolean(registerMutation.data?.authSession && invitationId),
    retry: false,
    refetchInterval: (state) =>
      ["SENT", "DELIVERED", "FAILED", "CANCELLED"].includes(
        state.state.data || "",
      )
        ? false
        : 10_000,
  });

  const handleSubmit = (values: RegisterFormValues) => {
    if (step === 1) {
      studentDraft.current = values;
      if (!canRegisterWithoutParent(values.dateOfBirth)) {
        setStep(2);
        return;
      }
    }
    const student = studentDraft.current ?? form.getFieldsValue(true);
    if (!student?.fullName || !student.email || !student.password || !student.dateOfBirth) {
      notificationApi.error({
        title: "Không tìm thấy thông tin học sinh",
        description: "Quay lại bước đầu để kiểm tra và tiếp tục đăng ký.",
        placement: "topRight",
      });
      return;
    }
    registerMutation.mutate({
      fullName: student.fullName.trim(),
      email: student.email.trim(),
      password: student.password,
      dateOfBirth: student.dateOfBirth,
      ...(step === 2 && { parent: values.parent }),
      role: "STUDENT",
    });
  };

  if (isAuthenticated && user && !registerMutation.isPending && !registerMutation.isSuccess) {
    return <Navigate to={getRoleHome(user.role)} replace />;
  }

  return (
    <>
      <main className="site-container flex min-h-[calc(100vh-72px)] items-center py-14">
        <div className="grid w-full gap-16 lg:grid-cols-[minmax(0,1fr)_460px]">
          <section className="max-w-[570px] pb-4">
            <p className="mb-4 text-sm font-bold uppercase tracking-[0.16em] text-[#0D9488]">
              Cùng học, cùng tiến bộ
            </p>
            <h1 className="max-w-[520px] text-4xl font-black leading-tight tracking-tight text-[#163B40] lg:text-[46px]">
              Bắt đầu hành trình học tập của bạn
            </h1>
            <p className="mt-5 max-w-[510px] text-base leading-7 text-[#64748B]">
              Kết nối với giáo viên phù hợp, tham gia các lớp học trực tuyến và
              quản lý hành trình học tập ngay trên Edunity.
            </p>

            <ul className="mt-8 space-y-4">
              {benefits.map((benefit) => (
                <li
                  key={benefit}
                  className="flex items-center gap-3 text-sm font-medium text-[#334155]"
                >
                  <CheckCircleFilled className="text-[#0D9488]" />
                  {benefit}
                </li>
              ))}
            </ul>
          </section>

          <section className="rounded-2xl border border-[#D6E5E2] bg-white p-7 shadow-[0_18px_50px_rgba(13,148,136,0.08)] lg:p-9">
            {registerMutation.data ? (
              <div className="space-y-4">
                <h2 className="text-2xl font-bold text-teal-900">
                  Đăng ký tài khoản thành công
                </h2>
                {invitation && (
                  <>
                    <p>Edunity đã ghi nhận số điện thoại phụ huynh {invitation.phoneMasked}.</p>
                    <Tag color="gold">Chờ phụ huynh xác nhận</Tag>
                    {["SENT", "DELIVERED"].includes(deliveryStatus.data || "") && (
                      <p>Đã gửi lời mời liên kết đến phụ huynh.</p>
                    )}
                    <p className="text-sm text-slate-600">
                      Bạn có thể sử dụng Edunity trong khi chờ phụ huynh xác nhận.
                    </p>
                  </>
                )}
                <Button
                  type="primary"
                  size="large"
                  block
                  onClick={() =>
                    navigate(ROUTES.STUDENT.HOME, { replace: true })
                  }
                >
                  Tiếp tục sử dụng Edunity
                </Button>
                {invitation && (
                  <>
                    <Button
                      size="large"
                      block
                      loading={resend.isPending}
                      onClick={() => resend.mutate(invitation.id)}
                    >
                      Gửi lại lời mời
                    </Button>
                    <ParentPhoneError error={resend.error} />
                    {resend.isSuccess && (
                      <Alert type="success" title="Đã xếp hàng gửi lại lời mời." />
                    )}
                    <Link className="inline-block text-teal-700" to={ROUTES.STUDENT.FAMILY}>
                      Kiểm tra số điện thoại
                    </Link>
                  </>
                )}
              </div>
            ) : (
              <>
                <div className="mb-7">
                  {dateOfBirth && needsParentStep && (
                    <p className="text-sm font-semibold text-teal-700">Bước {step}/2</p>
                  )}
                  <h2 className="text-2xl font-extrabold tracking-tight text-[#163B40]">
                    {step === 1 ? "Thông tin học sinh" : "Thông tin phụ huynh"}
                  </h2>
                  {step === 2 && (
                    <p className="mt-2 text-sm leading-6 text-slate-600">
                      Edunity sẽ gửi thông tin học tập và thông báo quan trọng
                      sau khi phụ huynh xác nhận.
                    </p>
                  )}
                </div>

                <Form
                  form={form}
                  layout="vertical"
                  requiredMark
                  onFinish={handleSubmit}
                  autoComplete="on"
                  scrollToFirstError
                >
                  {step === 1 ? (
                    <>
                      <Form.Item
                        label="Họ và tên"
                        name="fullName"
                        rules={[
                          {
                            required: true,
                            whitespace: true,
                            message: "Vui lòng nhập họ và tên.",
                          },
                          {
                            min: 2,
                            message: "Họ và tên cần có ít nhất 2 ký tự.",
                          },
                        ]}
                      >
                        <Input
                          prefix={<UserOutlined className="text-slate-400" />}
                          placeholder="Nhập họ và tên"
                          autoComplete="name"
                          size="large"
                        />
                      </Form.Item>
                      <Form.Item
                        label="Ngày sinh"
                        name="dateOfBirth"
                        extra="Học sinh từ đủ 16 tuổi có thể tạo tài khoản mà không cần nhập thông tin phụ huynh."
                        rules={[
                          {
                            required: true,
                            message: "Vui lòng nhập ngày sinh.",
                          },
                          {
                            validator: (_, value?: string) => {
                              if (!value) return Promise.resolve();
                              const date = new Date(`${value}T00:00:00Z`);
                              if (date.getUTCFullYear() >= 1900 && date.getTime() < Date.now() &&
                                  date.toISOString().slice(0, 10) === value) {
                                return Promise.resolve();
                              }
                              return Promise.reject(new Error("Vui lòng nhập ngày sinh hợp lệ."));
                            },
                          },
                        ]}
                      >
                        <Input type="date" size="large" autoComplete="bday" />
                      </Form.Item>
                      <Form.Item
                        label="Email"
                        name="email"
                        validateStatus={emailError ? "error" : undefined}
                        help={emailError}
                        rules={[
                          {
                            required: true,
                            whitespace: true,
                            message: "Vui lòng nhập email.",
                          },
                          {
                            type: "email",
                            message: "Vui lòng nhập đúng định dạng email.",
                          },
                        ]}
                      >
                        <Input
                          prefix={<MailOutlined className="text-slate-400" />}
                          placeholder="example@email.com"
                          autoComplete="email"
                          size="large"
                          onChange={() => setEmailError(undefined)}
                        />
                      </Form.Item>

                      <Form.Item
                        label="Mật khẩu"
                        name="password"
                        extra="Mật khẩu cần có ít nhất 8 ký tự."
                        rules={[
                          {
                            required: true,
                            message: "Vui lòng nhập mật khẩu.",
                          },
                          {
                            min: 8,
                            message: "Mật khẩu cần có ít nhất 8 ký tự.",
                          },
                        ]}
                      >
                        <Input.Password
                          prefix={<LockOutlined className="text-slate-400" />}
                          placeholder="Nhập mật khẩu"
                          autoComplete="new-password"
                          size="large"
                        />
                      </Form.Item>

                      <Form.Item
                        label="Xác nhận mật khẩu"
                        name="confirmPassword"
                        dependencies={["password"]}
                        rules={[
                          {
                            required: true,
                            message: "Vui lòng nhập lại mật khẩu.",
                          },
                          ({ getFieldValue }) => ({
                            validator(_, value) {
                              if (
                                !value ||
                                getFieldValue("password") === value
                              ) {
                                return Promise.resolve();
                              }
                              return Promise.reject(
                                new Error("Mật khẩu xác nhận không khớp."),
                              );
                            },
                          }),
                        ]}
                      >
                        <Input.Password
                          prefix={<LockOutlined className="text-slate-400" />}
                          placeholder="Nhập lại mật khẩu"
                          autoComplete="new-password"
                          size="large"
                        />
                      </Form.Item>

                      <Form.Item
                        name="agreement"
                        valuePropName="checked"
                        rules={[
                          {
                            validator: (_, value) =>
                              value
                                ? Promise.resolve()
                                : Promise.reject(
                                    new Error(
                                      "Vui lòng đồng ý với điều khoản.",
                                    ),
                                  ),
                          },
                        ]}
                      >
                        <Checkbox>
                          <span className="text-xs leading-5 text-[#64748B]">
                            Tôi đồng ý với{" "}
                            <a
                              href="#terms"
                              className="font-semibold text-[#0D9488] hover:text-[#0F766E]"
                            >
                              Điều khoản sử dụng
                            </a>{" "}
                            và{" "}
                            <a
                              href="#privacy"
                              className="font-semibold text-[#0D9488] hover:text-[#0F766E]"
                            >
                              Chính sách bảo mật
                            </a>{" "}
                            của Edunity.
                          </span>
                        </Checkbox>
                      </Form.Item>
                    </>
                  ) : (
                    <>
                      <Form.Item
                        label="Số điện thoại phụ huynh"
                        name={["parent", "phone"]}
                        rules={[
                          {
                            required: true,
                            whitespace: true,
                            message: "Nhập số điện thoại phụ huynh.",
                          },
                        ]}
                      >
                        <Input
                          type="tel"
                          inputMode="tel"
                          autoComplete="tel"
                          maxLength={40}
                          size="large"
                        />
                      </Form.Item>
                      <Form.Item
                        label="Mối quan hệ với học sinh"
                        name={["parent", "relationship"]}
                        rules={[
                          { required: true, message: "Chọn mối quan hệ." },
                        ]}
                      >
                        <Select options={relationshipOptions} size="large" />
                      </Form.Item>
                      <Form.Item
                        label="Họ tên phụ huynh (không bắt buộc)"
                        name={["parent", "fullName"]}
                      >
                        <Input size="large" maxLength={100} />
                      </Form.Item>
                      <Alert
                        type="info"
                        className="mb-4"
                        title="Phụ huynh có thể nhận thông tin học tập mà không cần tạo tài khoản website."
                      />
                    </>
                  )}
                  <Button
                    type="primary"
                    htmlType="submit"
                    loading={registerMutation.isPending}
                    block
                    size="large"
                    className="h-12 rounded-lg bg-[#0D9488] font-bold"
                  >
                    {step === 1 && needsParentStep ? "Tiếp tục" : "Đăng ký tài khoản"}
                  </Button>
                  {step === 2 && (
                    <Button
                      type="link"
                      block
                      disabled={registerMutation.isPending}
                      onClick={() => setStep(1)}
                    >
                      Quay lại
                    </Button>
                  )}
                </Form>

                <div className="mt-6 text-center text-sm text-[#64748B]">
                  <p>
                    Đã có tài khoản?{" "}
                    <Link
                      to={ROUTES.AUTH.LOGIN}
                      className="font-bold text-[#0D9488] hover:text-[#0F766E]"
                    >
                      Đăng nhập
                    </Link>
                  </p>
                  <p className="mt-3 text-xs text-slate-400">
                    <Link
                      to="/login/parent"
                      className="font-semibold text-teal-700"
                    >
                      Đăng nhập phụ huynh
                    </Link>
                    {" · "}
                    <Link
                      to={ROUTES.AUTH.TEACHER_REGISTER}
                      className="font-semibold text-teal-700"
                    >
                      Đăng ký giáo viên
                    </Link>
                  </p>
                  <p className="mt-2 text-xs text-slate-400">
                    Bạn muốn chung tay vì học sinh khó khăn?{" "}
                    <Link
                      to={ROUTES.CAMPAIGNS}
                      className="font-semibold text-[#0D9488] hover:text-[#0F766E]"
                    >
                      Ủng hộ quỹ học bổng trực tiếp
                    </Link>{" "}
                    mà không cần tạo tài khoản.
                  </p>
                </div>
              </>
            )}
          </section>
        </div>
      </main>
    </>
  );
}
