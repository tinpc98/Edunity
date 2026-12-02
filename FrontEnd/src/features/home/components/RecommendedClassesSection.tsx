import { Button, Skeleton } from "antd";
import { ReloadOutlined } from "@ant-design/icons";
import SectionHeader from "../../../components/common/SectionHeader";
import ClassCard from "./ClassCard";
import { toHomeClassItem, useHomeRecommendedClasses } from "../hooks/useHomeData";

// EDU-CORE-P2-01E: ranking, limit (8) and per-teacher cap (2) all come from the Backend.
export default function RecommendedClassesSection() {
  const { data: classes = [], isLoading, isError, refetch, isFetching } = useHomeRecommendedClasses();

  if (!isLoading && !isError && classes.length === 0) return null;

  return (
    <section className="home-section">
      <SectionHeader
        categoryTag="Đề xuất cho bạn"
        title="Lớp học đề xuất"
        subtitle="Khám phá các lớp đang tuyển sinh cùng giáo viên uy tín trên Edunity."
        viewAllLink="/classes"
        viewAllText="Xem tất cả lớp học"
      />

      {isLoading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="bg-white rounded-xl border border-slate-100 p-3">
              <Skeleton active paragraph={{ rows: 3 }} />
            </div>
          ))}
        </div>
      ) : isError ? (
        <div className="rounded-xl border border-dashed border-slate-200 bg-white py-10 text-center">
          <p className="text-[13px] text-slate-500">Không tải được danh sách lớp học đề xuất.</p>
          <Button size="small" icon={<ReloadOutlined />} loading={isFetching} onClick={() => refetch()} className="mt-2">
            Thử lại
          </Button>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {classes.map((item) => (
            <ClassCard key={item.id} classItem={toHomeClassItem(item)} compact />
          ))}
        </div>
      )}
    </section>
  );
}
