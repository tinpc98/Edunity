import { StarFilled, UserOutlined, ArrowRightOutlined, CheckCircleFilled } from "@ant-design/icons";
import { Alert, Button, Skeleton } from "antd";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import type { ClassDiscoveryItem } from "../../../types/classDiscovery";
import { catalogKeys, catalogService } from "../../../services/catalog.service";

interface ClassTeacherTabProps {
  item: ClassDiscoveryItem;
}

export default function ClassTeacherTab({ item }: ClassTeacherTabProps) {
  const { data: teacher, isLoading, isError } = useQuery({
    queryKey: catalogKeys.teacherDetail(item.teacherId),
    queryFn: () => catalogService.getTeacherById(item.teacherId),
    enabled: Boolean(item.teacherId),
    staleTime: 60_000,
  });
  const qualification = teacher?.qualificationSummary || item.qualificationSummary || item.teacherTitle;
  const teacherBio = teacher?.biography || item.teacherBiography;
  const teacherName = teacher?.fullName || item.teacherName;
  const ratingUnavailable = teacher?.ratingAvailable === false || isError;
  const ratingCount = teacher?.ratingCount ?? 0;
  const ratingAverage = teacher?.ratingAverage ?? 0;

  return (
    <div className="bg-white rounded-2xl border border-slate-200/80 p-6 shadow-xs flex flex-col gap-5">
      {/* Tab Heading */}
      <div className="pb-3 border-b border-slate-100">
        <h2 className="text-base font-bold text-slate-900 m-0">Giảng viên phụ trách</h2>
      </div>

      {/* Teacher Profile Card Content */}
      <div className="flex flex-col sm:flex-row items-start gap-4">
        {teacher?.avatarUrl || item.teacherAvatar ? (
          <img
            src={teacher?.avatarUrl || item.teacherAvatar}
            alt={teacherName}
            className="w-16 h-16 rounded-full object-cover border-2 border-[#CCFBF1] shrink-0"
          />
        ) : (
          <div className="w-16 h-16 rounded-full bg-slate-100 flex items-center justify-center text-slate-400 text-xl shrink-0">
            <UserOutlined />
          </div>
        )}

        <div className="flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-lg font-bold text-slate-900 m-0">{teacherName}</h3>
            {teacher?.isVerified && <span className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700"><CheckCircleFilled /> Đã xác minh</span>}
          </div>

          {qualification && (
            <div className="text-xs font-semibold text-[#0F766E] mt-1">
              {qualification}
            </div>
          )}

          {isLoading ? <Skeleton active title={false} paragraph={{ rows: 1, width: "55%" }} /> : (
            <div className="flex items-center gap-1.5 mt-2 text-xs font-semibold text-slate-700">
              {!ratingUnavailable && ratingCount > 0 && <><StarFilled className="text-amber-400" /><span>{ratingAverage.toFixed(1)}</span><span className="text-slate-400 font-normal">({ratingCount} đánh giá)</span></>}
              {!ratingUnavailable && ratingCount === 0 && <span className="text-slate-500 font-normal">Chưa có đánh giá</span>}
              {ratingUnavailable && <span className="text-amber-700 font-normal">Đánh giá tạm thời không khả dụng</span>}
            </div>
          )}

          {teacher?.experienceYears != null && <div className="mt-2 text-sm text-slate-600">Kinh nghiệm giảng dạy: {teacher.experienceYears} năm</div>}
          {teacher?.subjects.length ? <div className="mt-2 text-sm text-slate-600">Môn phụ trách: {teacher.subjects.join(", ")}</div> : null}
          {teacher?.gradeLevels.length ? <div className="mt-1 text-sm text-slate-600">Khối lớp: {teacher.gradeLevels.join(", ")}</div> : null}
          {teacher?.completedClassCount != null && <div className="mt-1 text-sm text-slate-600">Lớp đã hoàn thành: {teacher.completedClassCount}</div>}

          {/* Biography */}
          {teacherBio && (
            <p className="text-sm text-slate-600 leading-relaxed mt-4 pt-3 border-t border-slate-100 m-0">
              {teacherBio}
            </p>
          )}
          {isError && <Alert className="mt-3" type="warning" showIcon message="Không thể tải đầy đủ hồ sơ giáo viên lúc này." />}

          {/* Action button */}
          {item.teacherId && (
            <div className="mt-5">
              <Link to={`/teachers/${item.teacherId}`}>
                <Button
                  type="default"
                  className="rounded-xl border-[#D6E5E2] text-slate-700 hover:text-[#0F766E] hover:border-[#0D9488] font-semibold text-xs h-9 px-4 inline-flex items-center gap-1.5 shadow-2xs"
                >
                  <span>Xem hồ sơ giáo viên</span>
                  <ArrowRightOutlined className="text-[10px]" />
                </Button>
              </Link>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
