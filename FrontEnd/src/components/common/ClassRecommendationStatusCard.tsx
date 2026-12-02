import { Alert, Button, Card, Skeleton, Tag } from 'antd';
import { ReloadOutlined, StarFilled } from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import { classKeys, classService } from '../../services/class.service';
import type { ClassRecommendationStatus } from '../../types/class';

const STATE_TAG: Record<ClassRecommendationStatus['state'], { color: string; label: string }> = {
  RECOMMENDED: { color: 'success', label: 'Đang xuất hiện trong khu vực đề xuất' },
  ELIGIBLE_NOT_SELECTED: { color: 'processing', label: 'Đủ điều kiện, chưa được chọn' },
  INELIGIBLE: { color: 'default', label: 'Chưa đủ điều kiện hiển thị' },
};

const PARTS: Array<{ key: keyof ClassRecommendationStatus['breakdown']; label: string }> = [
  { key: 'reputation', label: 'Uy tín giáo viên' },
  { key: 'urgency', label: 'Thời gian tuyển sinh' },
  { key: 'need', label: 'Nhu cầu bổ sung sĩ số' },
  { key: 'freshness', label: 'Mức độ mới của lớp' },
];

const fmt = (value: number) => value.toLocaleString('vi-VN', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

// EDU-CORE-P2-01F: why this class is (not) shown in Home "Lớp học đề xuất"; same logic as the Home selection.
export default function ClassRecommendationStatusCard({ classId }: { classId: string }) {
  const query = useQuery({
    queryKey: classKeys.teacherRecommendation(classId),
    queryFn: () => classService.getMyClassRecommendationStatus(classId),
  });
  const status = query.data;

  return (
    <Card
      className="rounded-2xl shadow-sm border-gray-100"
      title="Trạng thái đề xuất trên trang chủ"
      extra={
        <Button size="small" icon={<ReloadOutlined />} loading={query.isFetching} onClick={() => void query.refetch()}>
          Kiểm tra lại
        </Button>
      }
    >
      {query.isError ? (
        <Alert type="error" showIcon message="Không tải được trạng thái đề xuất. Vui lòng thử lại." />
      ) : !status ? (
        <Skeleton active paragraph={{ rows: 4 }} />
      ) : (
        <div className="flex flex-col gap-3 text-sm">
          <div>
            <Tag color={STATE_TAG[status.state].color}>{STATE_TAG[status.state].label}</Tag>
          </div>

          {status.reasons.length > 0 && (
            <ul className="m-0 pl-5 text-gray-700">
              {status.reasons.map((reason) => (
                <li key={reason.code}>{reason.message}</li>
              ))}
            </ul>
          )}
          {status.notSelectedReason === 'TEACHER_LIMIT' && (
            <div className="text-gray-700">
              Bạn đã có {status.limits.perTeacherLimit} lớp khác có điểm cao hơn trong khu vực đề xuất (tối đa{' '}
              {status.limits.perTeacherLimit} lớp mỗi giáo viên).
            </div>
          )}
          {status.notSelectedReason === 'LOW_SCORE' && (
            <div className="text-gray-700">
              Lớp đủ điều kiện nhưng chưa nằm trong nhóm {status.limits.homeLimit} lớp có điểm đề xuất cao nhất.
            </div>
          )}

          <div className="text-gray-700">
            Đánh giá giáo viên:{' '}
            {status.teacherRating.hasRatings ? (
              <>
                <StarFilled className="text-amber-400" /> {fmt(status.teacherRating.ratingAverage)} (
                {status.teacherRating.ratingCount} đánh giá hợp lệ)
              </>
            ) : (
              'Chưa có đánh giá (đang dùng điểm khởi đầu trung lập để xếp hạng)'
            )}
          </div>
          <div className="text-gray-700">Điểm uy tín dùng để xếp hạng: {fmt(status.reputationScore)} / 100</div>

          <div className="rounded-xl border border-gray-100 bg-gray-50 px-3 py-2">
            {PARTS.map(({ key, label }) => (
              <div key={key} className="flex justify-between gap-3 py-1">
                <span className="text-gray-600">{label}</span>
                <span className="font-semibold text-gray-800">
                  {fmt(status.breakdown[key].points)} / {status.breakdown[key].maxPoints}
                </span>
              </div>
            ))}
            <div className="mt-1 flex justify-between gap-3 border-t border-gray-200 pt-2">
              <span className="font-semibold text-gray-800">Tổng điểm đề xuất</span>
              <span className="font-bold text-[#0F766E]">{fmt(status.recommendationScore)} / 100</span>
            </div>
          </div>
          {status.minimumEnrollment === null && (
            <div className="text-xs text-gray-500">Lớp chưa có sĩ số tối thiểu nên không nhận điểm nhu cầu bổ sung sĩ số.</div>
          )}
          <div className="text-xs text-gray-500">
            Điểm thay đổi theo thời gian và theo các lớp khác đang tuyển sinh; đây không phải cam kết về thời gian hiển thị.
          </div>
        </div>
      )}
    </Card>
  );
}
