import { App as AntdApp, Button, Checkbox, Form, Input } from "antd";
import { CheckCircleFilled, LockOutlined, MailOutlined } from "@ant-design/icons";
import { useMutation } from "@tanstack/react-query";
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { loginUser } from "../../services/auth.service";
import { useAuthStore } from "../../stores/auth.store";
import { ROUTES } from "../../routes/routePaths";
import type { LoginPayload } from "../../types/auth";
import { getAuthErrorMessage } from "../../utils/apiErrorMap";
import { getRoleHome, getSafeRedirect, resolvePostLoginPath } from "./authRedirect";

interface LoginFormValues {
  email: string;
  password: string;
  rememberMe: boolean;
}

const benefits = [
  "Học trực tiếp cùng giáo viên phù hợp",
  "Theo dõi lịch học dễ dàng",
  "Khám phá lớp học và cơ hội học bổng",
];

export default function LoginPage() {
  const [form] = Form.useForm<LoginFormValues>();
  const { notification: notificationApi } = AntdApp.useApp();
  const setAuth = useAuthStore((state) => state.setAuth);
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const user = useAuthStore((state) => state.user);
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const redirect = searchParams.get("redirect");
  const redirectUrl = redirect === ROUTES.STUDENT.FAMILY && location.hash.startsWith("#invite=") ? redirect + location.hash : redirect;

  const prefilledEmail = (location.state as { email?: string } | null)?.email;

  const loginMutation = useMutation({
    mutationFn: async (payload: LoginPayload) => {
      const data = await loginUser(payload);
      setAuth(data.user, data.accessToken, data.refreshToken, Boolean(payload.rememberMe));
      return { data, path: await resolvePostLoginPath(data.user.role, redirectUrl) };
    },
    onSuccess: ({ data, path }) => {
      notificationApi.success({
        title: "Đăng nhập thành công",
        description: `Chào mừng ${data.user.fullName} quay trở lại Edunity.`,
        placement: "topRight",
      });
      navigate(path, { replace: true });
    },
    onError: (error: unknown) => {
      notificationApi.error({
        title: "Đăng nhập thất bại",
        description: getAuthErrorMessage(error),
        placement: "topRight",
      });
    },
  });

  // Already signed in (e.g. back button after login): leave the login page
  if (isAuthenticated && user && !loginMutation.isPending && !loginMutation.isSuccess) {
    return <Navigate to={getSafeRedirect(redirectUrl) ?? getRoleHome(user.role)} replace />;
  }

  const handleSubmit = (values: LoginFormValues) => {
    loginMutation.mutate({
      email: values.email.trim(),
      password: values.password,
      rememberMe: values.rememberMe,
    });
  };

  return (
    <>
      <main className="site-container flex min-h-[calc(100vh-72px)] items-center py-14">
        <div className="grid w-full gap-16 lg:grid-cols-[minmax(0,1fr)_460px]">
          <section className="max-w-[570px] pb-4">
            <p className="mb-4 text-sm font-bold uppercase tracking-[0.16em] text-[#0D9488]">Cùng học, cùng tiến bộ</p>
            <h1 className="max-w-[520px] text-4xl font-black leading-tight tracking-tight text-[#163B40] lg:text-[46px]">
              Tiếp tục hành trình học tập của bạn
            </h1>
            <p className="mt-5 max-w-[510px] text-base leading-7 text-[#64748B]">
              Kết nối với giáo viên phù hợp, tham gia các lớp học trực tuyến và quản lý hành trình học tập ngay trên Edunity.
            </p>

            <ul className="mt-8 space-y-4">
              {benefits.map((benefit) => (
                <li key={benefit} className="flex items-center gap-3 text-sm font-medium text-[#334155]">
                  <CheckCircleFilled className="text-[#0D9488]" />
                  {benefit}
                </li>
              ))}
            </ul>
          </section>

          <section className="rounded-2xl border border-[#D6E5E2] bg-white p-7 shadow-[0_18px_50px_rgba(13,148,136,0.08)] lg:p-9">
            <div className="mb-7">
              <h2 className="text-2xl font-extrabold tracking-tight text-[#163B40]">Đăng nhập</h2>
              <Link to="/login/parent" className="mt-2 inline-block font-semibold text-teal-700">Đăng nhập dành cho phụ huynh</Link>
              <p className="mt-2 text-sm leading-6 text-[#64748B]">Chào mừng bạn quay trở lại Edunity.</p>
            </div>

            <Form
              form={form}
              layout="vertical"
              requiredMark
              onFinish={handleSubmit}
              initialValues={{ rememberMe: false, email: prefilledEmail }}
              autoComplete="off"
              scrollToFirstError
            >
              <Form.Item
                label="Email"
                name="email"
                rules={[
                  { required: true, whitespace: true, message: "Vui lòng nhập email." },
                  { type: "email", message: "Vui lòng nhập đúng định dạng email." },
                ]}
              >
                <Input prefix={<MailOutlined className="text-slate-400" />} placeholder="example@email.com" autoComplete="username" size="large" />
              </Form.Item>

              <Form.Item
                label="Mật khẩu"
                name="password"
                rules={[{ required: true, message: "Vui lòng nhập mật khẩu." }]}
              >
                <Input.Password prefix={<LockOutlined className="text-slate-400" />} placeholder="Nhập mật khẩu" autoComplete="current-password" size="large" />
              </Form.Item>

              <div className="mb-6 flex items-center justify-between gap-4">
                <Form.Item name="rememberMe" valuePropName="checked" noStyle>
                  <Checkbox>Ghi nhớ đăng nhập</Checkbox>
                </Form.Item>
                <Link to={ROUTES.AUTH.FORGOT_PASSWORD} className="shrink-0 text-sm font-semibold text-[#0D9488] hover:text-[#0F766E]">
                  Quên mật khẩu?
                </Link>
              </div>

              <Button type="primary" htmlType="submit" loading={loginMutation.isPending} disabled={loginMutation.isPending} block size="large" className="h-12 rounded-lg bg-[#0D9488] font-bold shadow-sm shadow-teal-900/10 hover:bg-[#0B746C] border-none">
                Đăng nhập
              </Button>
            </Form>

            <div className="mt-6 text-center text-sm text-[#64748B]">
              <p>
                Chưa có tài khoản? <Link to={ROUTES.AUTH.REGISTER} className="font-bold text-[#0D9488] hover:text-[#0F766E]">Đăng ký ngay</Link>
              </p>
              <p className="mt-3 text-xs text-slate-400">
                Bạn là giáo viên? <Link to={ROUTES.AUTH.TEACHER_REGISTER} className="font-semibold text-[#0D9488] hover:text-[#0F766E]">Đăng ký trở thành giáo viên</Link>
              </p>
              <p className="text-sm text-slate-600">Bạn là phụ huynh? <Link to={ROUTES.AUTH.PARENT_REGISTER} className="font-semibold text-teal-700">Đăng ký phụ huynh</Link></p>
              <p className="mt-2 text-xs text-slate-400">
                Bạn muốn chung tay vì học sinh khó khăn?{" "}
                <Link to={ROUTES.CAMPAIGNS} className="font-semibold text-[#0D9488] hover:text-[#0F766E]">
                  Ủng hộ quỹ học bổng trực tiếp
                </Link>{" "}
                mà không cần tài khoản.
              </p>
            </div>
          </section>
        </div>
      </main>
    </>
  );
}
