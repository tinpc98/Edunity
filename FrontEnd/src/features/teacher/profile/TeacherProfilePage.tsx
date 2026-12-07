import { useState, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { App as AntdApp, Avatar, Button, Form, Input, Upload, Skeleton, Alert, Modal, Tag } from "antd";
import {
  CameraOutlined,
  EditOutlined,
  UploadOutlined,
  UserOutlined,
  CheckCircleFilled,
  CloseCircleFilled,
  ClockCircleFilled,
  InfoCircleFilled,
  StarFilled,
  ReloadOutlined,
} from "@ant-design/icons";
import type { UploadProps } from "antd";
import { profileService } from "../../../services/profile.service";
import { teacherVerificationService } from "../../../services/teacherVerification.service";
import { useAuthStore } from "../../../stores/auth.store";
import { invalidateTeacherVerificationState } from "../../../hooks/useTeacherVerification";
import type { TeacherProfile, UpdateTeacherProfilePayload } from "../../../types/profile";
import type { TeacherVerificationStatus } from "../../../types/teacherVerification";
import { getFriendlyErrorMessage } from "../../../utils/apiErrorMap";
import { groupVerificationSubmissions } from "../../../utils/verificationSubmissions";
import TeacherContractCard from "./TeacherContractCard";
import TeacherSubjectAuthorizationCard from "./TeacherSubjectAuthorizationCard";
import VerificationEditModal from "../../../components/verification/VerificationEditModal";
import { AVATAR_ACCEPT, validateAvatar } from "../../../utils/fileValidation";

export default function TeacherProfilePage() {
  const { user, updateUser } = useAuthStore();
  const { message } = AntdApp.useApp();
  const queryClient = useQueryClient();
  const [isEditing, setIsEditing] = useState(false);
  const [form] = Form.useForm();
  const [editingDossier, setEditingDossier] = useState<TeacherVerificationStatus | null>(null);

  // Password Modal State
  const [isPasswordModalVisible, setIsPasswordModalVisible] = useState(false);
  const [passwordForm] = Form.useForm();

  const { data: profileData, isPending: isPendingProfile, isError: isErrorProfile, error: errorProfile } = useQuery({
    queryKey: ["teacherProfile", user?.userId],
    queryFn: () => profileService.getMyProfile(),
    enabled: !!user,
  });

  const {
    data: verificationStatus,
    isPending: isPendingVerification,
    isError: isErrorVerification,
    error: errorVerification,
    refetch: refetchVerification,
  } = useQuery({
    queryKey: ["teacherVerification", user?.userId],
    queryFn: () => teacherVerificationService.getMyVerification(),
    enabled: !!user,
  });

  const profile = profileData as TeacherProfile;
  const verificationSubmissions = groupVerificationSubmissions(verificationStatus?.documents ?? []);

  // Profile Update Mutation
  const updateProfileMutation = useMutation({
    mutationFn: (payload: UpdateTeacherProfilePayload) => profileService.updateMyProfile(payload),
    onSuccess: async (updatedProfile) => {
      queryClient.setQueryData(["teacherProfile", user?.userId], updatedProfile);
      await invalidateTeacherVerificationState(queryClient, user?.userId);
      updateUser({ fullName: updatedProfile.fullName });
      setIsEditing(false);
      message.success("Cập nhật thông tin thành công!");
    },
    onError: (err: any) => {
      message.error(getFriendlyErrorMessage(err, "Có lỗi xảy ra khi cập nhật thông tin. Vui lòng thử lại."));
    },
  });

  // Avatar Update Mutation
  const updateAvatarMutation = useMutation({
    mutationFn: (file: File) => profileService.updateAvatar(file),
    onSuccess: (data) => {
      queryClient.setQueryData(["teacherProfile", user?.userId], (old: TeacherProfile | undefined) => {
        if (!old) return old;
        return { ...old, avatarUrl: data.avatarUrl };
      });
      queryClient.invalidateQueries({ queryKey: ["teacherProfile"] });
      updateUser({ avatarUrl: data.avatarUrl });
      message.success("Cập nhật ảnh đại diện thành công!");
    },
    onError: (err: any) => {
      message.error(getFriendlyErrorMessage(err, "Có lỗi xảy ra khi cập nhật ảnh đại diện."));
    },
  });

  // Password Change Mutation
  const changePasswordMutation = useMutation({
    mutationFn: (values: any) =>
      profileService.changePassword({ currentPassword: values.currentPassword, newPassword: values.newPassword }),
    onSuccess: () => {
      message.success("Đổi mật khẩu thành công!");
      setIsPasswordModalVisible(false);
      passwordForm.resetFields();
    },
    onError: (error: any) => {
      message.error(getFriendlyErrorMessage(error, "Đổi mật khẩu thất bại."));
    },
  });

  useEffect(() => {
    if (profile && isEditing) {
      form.setFieldsValue({
        fullName: profile.fullName,
        biography: profile.biography || "",
        qualificationSummary: profile.qualificationSummary || "",
      });
    }
  }, [profile, isEditing, form]);

  if (!user) return null;

  if (isPendingProfile || isPendingVerification) {
    return (
      <div className="max-w-[1040px] mx-auto space-y-4">
        <Skeleton active avatar paragraph={{ rows: 2 }} />
        <Skeleton active paragraph={{ rows: 6 }} />
      </div>
    );
  }

  if (isErrorProfile || !profile) {
    return (
      <Alert
        title="Lỗi tải thông tin"
        message={getFriendlyErrorMessage(errorProfile, "Không thể tải thông tin hồ sơ giáo viên")}
        type="error"
        showIcon
      />
    );
  }

  // Pre-validate Avatar
  const avatarUploadProps: UploadProps = {
    accept: AVATAR_ACCEPT,
    beforeUpload: (file) => {
      const error = validateAvatar(file);
      if (error) {
        message.error(error);
        return Upload.LIST_IGNORE;
      }

      updateAvatarMutation.mutate(file);
      return false;
    },
    showUploadList: false,
  };

  const openVerificationEditor = () => {
    if (verificationStatus) setEditingDossier(verificationStatus);
  };
  const isDossierPending = (verificationStatus?.verificationStatus ?? profile.verificationStatus) === "PENDING";
  const showProfileEditor = isEditing && !isDossierPending;

  const renderVerificationStatus = () => {
    if (isErrorVerification && !verificationStatus) {
      return (
        <Alert
          type="warning"
          showIcon
          className="rounded-xl"
          title="Không thể tải trạng thái xác minh giảng viên"
          description={
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mt-1">
              <span className="text-sm text-slate-700">
                {getFriendlyErrorMessage(
                  errorVerification,
                  "Không thể kiểm tra trạng thái xác minh hồ sơ lúc này. Vui lòng thử lại."
                )}
              </span>
              <Button
                size="small"
                icon={<ReloadOutlined />}
                onClick={() => refetchVerification()}
                className="self-start sm:self-auto shrink-0"
              >
                Thử lại
              </Button>
            </div>
          }
        />
      );
    }

    const status = verificationStatus?.verificationStatus || profile.verificationStatus || "UNVERIFIED";

    if (status === "VERIFIED") {
      return (
        <div className="bg-emerald-50 rounded-xl p-4 border border-emerald-200 flex items-start gap-3">
          <CheckCircleFilled className="text-emerald-500 text-xl mt-0.5" />
          <div className="flex-1">
            <h4 className="text-emerald-800 font-bold m-0 text-base">Hồ sơ đã được xác minh</h4>
            <p className="text-emerald-700 text-sm mt-1 mb-0">
              Hồ sơ của bạn đã được quản trị viên phê duyệt. Bạn có thể mở lớp khi có hợp đồng giảng dạy còn hiệu lực.
            </p>
          </div>
        </div>
      );
    }

    if (status === "PENDING") {
      return (
        <div className="bg-amber-50 rounded-xl p-4 border border-amber-200 flex items-start gap-3">
          <ClockCircleFilled className="text-amber-500 text-xl mt-0.5" />
          <div className="flex-1">
            <h4 className="text-amber-800 font-bold m-0 text-base">Hồ sơ đang chờ duyệt</h4>
            <p className="text-amber-700 text-sm mt-1 mb-0">
              Bạn có thể sửa thông tin và thay giấy tờ trong thời gian chờ xét duyệt.
            </p>
            <Button className="mt-3" icon={<EditOutlined />} onClick={openVerificationEditor} disabled={!verificationStatus}>
              Chỉnh sửa hồ sơ chờ duyệt
            </Button>
          </div>
        </div>
      );
    }

    if (status === "REJECTED") {
      return (
        <div className="bg-rose-50 rounded-xl p-4 border border-rose-200 flex flex-col gap-3">
          <div className="flex items-start gap-3">
            <CloseCircleFilled className="text-rose-500 text-xl mt-0.5" />
            <div className="flex-1">
              <h4 className="text-rose-800 font-bold m-0 text-base">Hồ sơ bị từ chối</h4>
              <p className="text-rose-700 text-sm mt-1 mb-0">
                Hồ sơ xác minh của bạn chưa đạt yêu cầu. Vui lòng kiểm tra lại thông tin và giấy tờ đính kèm.
              </p>
              {verificationStatus?.reviewNote && (
                <div className="mt-2.5 p-3 bg-white rounded-lg border border-rose-200 text-rose-800 text-sm font-medium">
                  <strong>Lý do từ chối:</strong> {verificationStatus.reviewNote}
                </div>
              )}
            </div>
          </div>
          <Button
            type="primary"
            danger
            onClick={openVerificationEditor}
            disabled={!verificationStatus}
            className="self-start mt-1"
          >
            Cập nhật và nộp lại hồ sơ
          </Button>
        </div>
      );
    }

    return (
      <div className="bg-slate-50 rounded-xl p-4 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <InfoCircleFilled className="text-teal-500 text-xl mt-0.5" />
          <div>
            <h4 className="text-slate-800 font-bold m-0 text-base">Chưa xác minh hồ sơ</h4>
            <p className="text-slate-500 text-sm mt-1 mb-0">
              Bạn cần gửi hồ sơ xác minh danh tính và bằng cấp chuyên môn để có thể mở lớp giảng dạy.
            </p>
          </div>
        </div>
        <Button
          type="primary"
          onClick={openVerificationEditor}
          disabled={!verificationStatus}
          className="bg-teal-600 hover:bg-teal-700 font-semibold shrink-0"
        >
          Nộp hồ sơ xác minh
        </Button>
      </div>
    );
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-slate-800 leading-tight">Hồ sơ giáo viên</h1>
      </div>

      {/* 1. Verification Status Banner */}
      <div className="bg-white rounded-2xl p-5 sm:px-6 border border-slate-100 shadow-sm flex flex-col gap-4">
        <h3 className="text-[17px] font-bold text-slate-800 m-0">Trạng thái xác minh giảng viên</h3>
        {renderVerificationStatus()}
      </div>

      {/* 2. Profile Header & Avatar Card */}
      <div className="bg-white rounded-2xl p-5 sm:px-6 border border-slate-100 shadow-sm flex flex-col sm:flex-row items-center sm:justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="relative">
            <Avatar size={72} src={profile.avatarUrl} icon={<UserOutlined />} className="bg-teal-600 text-2xl font-bold" />
            <Upload {...avatarUploadProps}>
              <button
                type="button"
                className="absolute bottom-0 right-0 h-7 w-7 bg-white rounded-full border border-slate-200 flex items-center justify-center text-slate-600 hover:text-teal-600 cursor-pointer shadow-xs"
                title="Thay đổi ảnh đại diện"
              >
                <CameraOutlined className="text-xs" />
              </button>
            </Upload>
          </div>
          <div>
            <h2 className="text-[20px] font-bold text-slate-800 leading-tight mb-1">{profile.fullName}</h2>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[13px] text-slate-500">{profile.email}</span>
              <Tag color="cyan" className="m-0 font-bold text-[11px]">GIÁO VIÊN</Tag>
              {profile.ratingAverage !== undefined && profile.ratingAverage > 0 && (
                <Tag color="warning" icon={<StarFilled className="text-amber-500" />} className="m-0 font-semibold text-[11px]">
                  {profile.ratingAverage.toFixed(1)} ({profile.ratingCount || 0} đánh giá)
                </Tag>
              )}
            </div>
            <div className="text-[11px] text-slate-400 mt-1">
              Chấp nhận JPG, PNG hoặc WebP • Tối đa 5 MB
            </div>
          </div>
        </div>
        <Upload {...avatarUploadProps}>
          <Button icon={<UploadOutlined />} loading={updateAvatarMutation.isPending} className="font-medium">
            Đổi ảnh đại diện
          </Button>
        </Upload>
      </div>

      {/* 2b. Professional Information Card */}
      <div className="bg-white rounded-2xl border border-slate-100 shadow-sm overflow-hidden flex flex-col">
        <div className="p-5 sm:px-6 border-b border-slate-100 flex items-center justify-between">
          <h3 className="text-[17px] font-bold text-slate-800 m-0">Thông tin chuyên môn & Giới thiệu</h3>
          {!showProfileEditor && (
            <div className="flex gap-2">
              <Button onClick={() => setIsPasswordModalVisible(true)}>Đổi mật khẩu</Button>
              <Button icon={<EditOutlined />} type="primary" ghost disabled={isDossierPending && !verificationStatus} onClick={isDossierPending ? openVerificationEditor : () => setIsEditing(true)}>
                Chỉnh sửa
              </Button>
            </div>
          )}
        </div>
        <div className="p-5 sm:px-6">
          {!showProfileEditor ? (
            <div className="flex flex-col gap-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="bg-slate-50 rounded-xl p-4 flex flex-col justify-center border border-slate-100">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">Họ và tên</div>
                  <div className="text-[15px] font-semibold text-slate-800">{profile.fullName}</div>
                </div>
                <div className="bg-slate-50 rounded-xl p-4 flex flex-col justify-center border border-slate-100">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">Email đăng ký (Cố định)</div>
                  <div className="text-[15px] font-semibold text-slate-800">{profile.email}</div>
                </div>
              </div>
              <div className="bg-slate-50 rounded-xl p-4 flex flex-col justify-center border border-slate-100">
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">Tóm tắt chuyên môn</div>
                <div className="text-[14px] font-medium text-slate-800">{profile.qualificationSummary || "Chưa cập nhật"}</div>
              </div>
              <div className="bg-slate-50 rounded-xl p-4 flex flex-col justify-center border border-slate-100">
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">Tiểu sử & Giới thiệu bản thân</div>
                <div className="text-[14px] font-normal text-slate-700 whitespace-pre-wrap leading-relaxed">{profile.biography || "Chưa cập nhật"}</div>
              </div>
            </div>
          ) : (
            <Form form={form} layout="vertical" onFinish={(values) => updateProfileMutation.mutate(values)}>
              <Form.Item
                label={<span className="font-semibold text-slate-700">Họ và tên</span>}
                name="fullName"
                rules={[
                  { required: true, message: "Họ và tên không được để trống" },
                  { max: 120, message: "Họ và tên tối đa 120 ký tự" },
                ]}
              >
                <Input placeholder="Nhập họ và tên đầy đủ" />
              </Form.Item>
              <Form.Item
                label={<span className="font-semibold text-slate-700">Tóm tắt chuyên môn</span>}
                name="qualificationSummary"
                rules={[{ max: 2000, message: "Tóm tắt chuyên môn tối đa 2000 ký tự" }]}
              >
                <Input placeholder="Ví dụ: Thạc sĩ Toán học - Đại học Sư phạm, 8 năm kinh nghiệm giảng dạy" />
              </Form.Item>
              <Form.Item
                label={<span className="font-semibold text-slate-700">Tiểu sử & Giới thiệu bản thân</span>}
                name="biography"
                rules={[{ max: 5000, message: "Tiểu sử tối đa 5000 ký tự" }]}
              >
                <Input.TextArea rows={4} placeholder="Chia sẻ về phương pháp giảng dạy, kinh nghiệm và cam kết với học viên..." />
              </Form.Item>
              <div className="flex justify-end gap-3 pt-2">
                <Button onClick={() => setIsEditing(false)} disabled={updateProfileMutation.isPending}>
                  Hủy
                </Button>
                <Button type="primary" htmlType="submit" loading={updateProfileMutation.isPending} className="bg-teal-600">
                  Lưu thay đổi
                </Button>
              </div>
            </Form>
          )}
        </div>
      </div>

      {/* 3. Subject Authorizations */}
      <TeacherSubjectAuthorizationCard />

      {/* 4. eContract & Verification Submission History */}
      {((verificationStatus?.verificationStatus || profile.verificationStatus) === "VERIFIED" ||
        verificationSubmissions.length > 0) && (
        <div className="bg-white rounded-2xl p-5 sm:px-6 border border-slate-100 shadow-sm flex flex-col gap-4">
          {(verificationStatus?.verificationStatus || profile.verificationStatus) === "VERIFIED" && (
            <TeacherContractCard />
          )}
          {verificationSubmissions.length ? (
            <div
              className={
                (verificationStatus?.verificationStatus || profile.verificationStatus) === "VERIFIED"
                  ? "border-t border-slate-100 pt-4"
                  : ""
              }
            >
              <h4 className="mb-3 text-sm font-bold text-slate-800">Lịch sử gửi và xử lý</h4>
              <div className="space-y-3">
                {verificationSubmissions.map((submission, index) => (
                  <div key={submission.key} className="rounded-lg border border-slate-100 bg-slate-50 p-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-slate-800">
                        Lần gửi {verificationSubmissions.length - index}
                      </span>
                      <Tag
                        color={
                          submission.status === "APPROVED"
                            ? "success"
                            : submission.status === "REJECTED"
                              ? "error"
                              : submission.status === "PENDING"
                                ? "processing"
                                : "default"
                        }
                      >
                        {submission.status === "APPROVED"
                          ? "Đã duyệt"
                          : submission.status === "REJECTED"
                            ? "Từ chối"
                            : submission.status === "PENDING"
                              ? "Chờ duyệt"
                              : submission.status === "SUPERSEDED"
                                ? "Đã thay thế"
                                : "Không rõ"}
                      </Tag>
                    </div>
                    <div className="mt-1 text-xs text-slate-500">
                      Gửi lúc: {submission.submittedAt ? new Date(submission.submittedAt).toLocaleString("vi-VN") : "—"}
                      {submission.reviewedAt
                        ? ` · Xử lý lúc: ${new Date(submission.reviewedAt).toLocaleString("vi-VN")}`
                        : ""}
                    </div>
                    {submission.reviewNote && (
                      <p className="mb-0 mt-2 whitespace-pre-wrap text-sm text-slate-700">
                        Ghi chú Admin: {submission.reviewNote}
                      </p>
                    )}
                    {submission.documents
                      .filter((doc) => doc.rejectionReason)
                      .map((doc) => (
                        <p key={doc._id ?? doc.documentType} className="mb-0 mt-1 text-sm text-rose-700">
                          {doc.documentType === "IDENTITY" ? "Giấy tờ định danh" : "Bằng cấp / chứng chỉ"}: {doc.rejectionReason}
                        </p>
                      ))}
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      )}

      {editingDossier && <VerificationEditModal dossier={editingDossier} onClose={() => setEditingDossier(null)} />}

      {/* Change Password Modal */}
      <Modal
        title={<span className="font-bold text-lg text-slate-800">Đổi mật khẩu tài khoản</span>}
        open={isPasswordModalVisible}
        onCancel={() => !changePasswordMutation.isPending && setIsPasswordModalVisible(false)}
        footer={null}
      >
        <Form form={passwordForm} layout="vertical" onFinish={(values) => changePasswordMutation.mutate(values)}>
          <Form.Item
            label={<span className="font-medium text-slate-700">Mật khẩu hiện tại</span>}
            name="currentPassword"
            rules={[{ required: true, message: "Vui lòng nhập mật khẩu hiện tại" }]}
          >
            <Input.Password />
          </Form.Item>
          <Form.Item
            label={<span className="font-medium text-slate-700">Mật khẩu mới</span>}
            name="newPassword"
            rules={[
              { required: true, message: "Vui lòng nhập mật khẩu mới" },
              { min: 8, message: "Mật khẩu phải có ít nhất 8 ký tự" },
            ]}
          >
            <Input.Password />
          </Form.Item>
          <Form.Item
            label={<span className="font-medium text-slate-700">Xác nhận mật khẩu mới</span>}
            name="confirmPassword"
            dependencies={["newPassword"]}
            rules={[
              { required: true, message: "Vui lòng xác nhận mật khẩu mới" },
              ({ getFieldValue }) => ({
                validator(_, value) {
                  if (!value || getFieldValue("newPassword") === value) {
                    return Promise.resolve();
                  }
                  return Promise.reject(new Error("Mật khẩu xác nhận không khớp!"));
                },
              }),
            ]}
          >
            <Input.Password />
          </Form.Item>
          <div className="flex justify-end gap-3 mt-5">
            <Button onClick={() => setIsPasswordModalVisible(false)} disabled={changePasswordMutation.isPending}>
              Hủy
            </Button>
            <Button
              type="primary"
              htmlType="submit"
              loading={changePasswordMutation.isPending}
              className="bg-teal-600"
            >
              Đổi mật khẩu
            </Button>
          </div>
        </Form>
      </Modal>
    </div>
  );
}
