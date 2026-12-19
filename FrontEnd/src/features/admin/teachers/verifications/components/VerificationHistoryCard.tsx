import { Card, Collapse, Empty, Tag, Timeline } from 'antd';
import { HistoryOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import PrivateDocumentCard from '../../../../../components/common/PrivateDocumentCard';
import type { VerificationDocument } from '../../../../../types/teacherVerification';
import type { VerificationSubmission } from '../../../../../utils/verificationSubmissions';

const STATUS_META: Record<VerificationSubmission['status'], { label: string; color: string; dot: string }> = {
  PENDING: { label: 'Chờ duyệt', color: 'processing', dot: 'blue' },
  APPROVED: { label: 'Đã phê duyệt', color: 'success', dot: 'green' },
  REJECTED: { label: 'Bị từ chối', color: 'error', dot: 'red' },
  SUPERSEDED: { label: 'Đã thay thế', color: 'default', dot: 'gray' },
  UNKNOWN: { label: 'Không rõ', color: 'default', dot: 'gray' },
};

const formatDateTime = (value?: string | null) => (value ? dayjs(value).format('DD/MM/YYYY HH:mm') : '—');

const fileTitle = (doc: VerificationDocument, side: string, qualificationEvidenceType?: string | null) => {
  if (doc.documentType === 'IDENTITY') {
    return `Định danh - mặt ${side === 'FRONT' ? 'trước' : side === 'BACK' ? 'sau' : 'đơn'}`;
  }
  if (qualificationEvidenceType === 'GRADUATION_DIPLOMA') return 'Bằng tốt nghiệp';
  if (qualificationEvidenceType === 'PROFESSIONAL_CERTIFICATE') return 'Chứng chỉ chuyên môn bổ sung';
  return 'Giấy tờ lịch sử chưa phân loại';
};

interface Props {
  submissions: VerificationSubmission[];
}

export default function VerificationHistoryCard({ submissions }: Props) {
  const total = submissions.length;

  return (
    <Card
      className="rounded-2xl shadow-sm border-[#D6E5E2]"
      title={
        <span className="font-bold flex items-center gap-2">
          <HistoryOutlined className="text-[#0D9488]" /> Lịch sử nộp & xét duyệt hồ sơ
        </span>
      }
    >
      {total === 0 ? (
        <Empty description="Giáo viên chưa nộp hồ sơ xác minh nào" />
      ) : (
        <Timeline
          className="!mt-2"
          items={submissions.map((submission, index) => {
            const meta = STATUS_META[submission.status];
            const round = total - index;
            const fileCount = submission.documents.reduce((sum, doc) => sum + (doc.files?.length ?? 0), 0);
            const isLatest = index === 0;

            return {
              key: submission.key,
              color: meta.dot,
              content: (
                <div className="flex flex-col gap-2 pb-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-gray-900">Lần nộp #{round}</span>
                    <Tag color={meta.color} className="!m-0 rounded">{meta.label}</Tag>
                    {isLatest && <Tag className="!m-0 rounded">Mới nhất</Tag>}
                  </div>
                  <div className="text-xs text-gray-500 flex flex-wrap gap-x-4 gap-y-1">
                    <span>Nộp lúc: <strong className="text-gray-700">{formatDateTime(submission.submittedAt)}</strong></span>
                    {submission.reviewedAt && (
                      <span>Xét duyệt lúc: <strong className="text-gray-700">{formatDateTime(submission.reviewedAt)}</strong></span>
                    )}
                  </div>
                  {submission.reviewNote && (
                    <div className="text-sm text-gray-700 bg-gray-50 p-3 rounded-xl border border-gray-100">
                      <span className="font-medium">Ghi chú của admin:</span> {submission.reviewNote}
                    </div>
                  )}
                  {isLatest ? (
                    <div className="text-xs text-gray-400">Giấy tờ của lần nộp này đang hiển thị ở các mục phía trên.</div>
                  ) : (
                    <Collapse
                      size="small"
                      ghost
                      items={[
                        {
                          key: 'files',
                          label: <span className="text-xs font-medium text-[#0F766E]">Xem giấy tờ đã nộp ({fileCount} tệp)</span>,
                          children: (
                            <div className="flex flex-col gap-2">
                              {submission.documents.flatMap((doc) =>
                                (doc.files ?? []).map((file) => (
                                  <PrivateDocumentCard
                                    key={file.storageKey}
                                    file={file}
                                    variant="row"
                                    title={fileTitle(doc, file.side, file.qualificationEvidenceType)}
                                    documentType={doc.documentType === 'IDENTITY'
                                      ? 'Định danh'
                                      : file.qualificationEvidenceType === 'GRADUATION_DIPLOMA'
                                        ? 'Bằng tốt nghiệp'
                                        : file.qualificationEvidenceType === 'PROFESSIONAL_CERTIFICATE'
                                          ? 'Chứng chỉ bổ sung'
                                          : 'Hồ sơ lịch sử'}
                                  />
                                ))
                              )}
                            </div>
                          ),
                        },
                      ]}
                    />
                  )}
                </div>
              ),
            };
          })}
        />
      )}
    </Card>
  );
}
