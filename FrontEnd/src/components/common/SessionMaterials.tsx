import { useState } from 'react';
import { Alert, Button, Form, Input, Modal, Popconfirm, Spin, Tag, Upload, message } from 'antd';
import {
  DeleteOutlined,
  DownloadOutlined,
  EditOutlined,
  EyeOutlined,
  UploadOutlined,
} from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { sessionKeys, sessionService } from '../../services/session.service';
import type { SessionMaterial } from '../../services/session.service';
import { getFriendlyErrorMessage } from '../../utils/apiErrorMap';
import { useAuthStore } from '../../stores/auth.store';
import { learningKeys } from '../../features/learning/learningApi';
import {
  DocumentPreviewModal,
  downloadPreviewableFile,
  formatFileSize,
  getFileIcon,
  getFileTypeLabel,
  getPreviewKind,
  type PreviewableFile,
} from './DocumentPreviewModal';

// Same limits as the Backend (storageService: SESSION_MATERIAL)
const MAX_MATERIALS = 10;
const MAX_MATERIAL_MB = 20;
const ACCEPT = '.pdf,.doc,.docx,.ppt,.pptx,.jpg,.jpeg,.png,.webp';

const toPreviewable = (material: SessionMaterial): PreviewableFile => ({
  id: material.id,
  title: material.title,
  fileName: material.fileName || material.title,
  mimeType: material.mimeType,
  size: material.size,
  downloadPath: material.downloadPath,
  url: material.url,
});

interface SessionMaterialsProps {
  sessionId: string;
  studentId?: string;
  stageForPublication?: boolean;
  /** The class's teacher, while the class is neither closed nor rejected */
  canManage?: boolean;
}

/** The materials of one session: everyone allowed downloads them, the teacher also uploads and removes them. */
export default function SessionMaterials({ sessionId, studentId, canManage = false, stageForPublication = false }: SessionMaterialsProps) {
  const queryClient = useQueryClient();
  const viewerId = useAuthStore((state) => state.user?.userId);
  const queryKey = [...sessionKeys.materials(sessionId), viewerId, studentId];
  const [viewing, setViewing] = useState<PreviewableFile | null>(null);
  const [editing, setEditing] = useState<SessionMaterial | null>(null);
  const { data: materials = [], isPending, isError, error, refetch } = useQuery({
    queryKey,
    queryFn: () => sessionService.listMaterials(sessionId, studentId),
    refetchInterval: studentId ? 10_000 : false,
  });

  const updated = (list: SessionMaterial[]) => {
    queryClient.setQueryData(queryKey, list);
    // The material count shown on the session lists
    queryClient.invalidateQueries({ queryKey: ['classes'] });
    void queryClient.invalidateQueries({ queryKey: learningKeys });
  };
  const addMutation = useMutation({
    mutationFn: (file: File) => sessionService.addMaterial(sessionId, file, stageForPublication),
    onSuccess: (list) => {
      updated(list);
      message.success('Đã tải tài liệu lên.');
    },
    onError: (err) => message.error(getFriendlyErrorMessage(err, 'Không thể tải tài liệu lên.')),
  });
  const removeMutation = useMutation({
    mutationFn: (materialId: string) => sessionService.removeMaterial(sessionId, materialId),
    onSuccess: (list) => {
      updated(list);
      message.success('Đã xóa tài liệu.');
    },
    onError: (err) => message.error(getFriendlyErrorMessage(err, 'Không thể xóa tài liệu.')),
  });

  const renameMutation = useMutation({
    mutationFn: ({ id, title }: { id: string; title: string }) => sessionService.renameMaterial(sessionId, id, title),
    onSuccess: (list) => { updated(list); setEditing(null); },
  });

  const checkFile = (file: File) => {
    if (!new RegExp(`(${ACCEPT.split(',').map((ext) => ext.replace('.', '\\.')).join('|')})$`, 'i').test(file.name)) {
      message.error('Chỉ nhận PDF, Word (.doc, .docx), PowerPoint (.ppt, .pptx) hoặc ảnh.');
      return false;
    }
    if (file.size > MAX_MATERIAL_MB * 1024 * 1024) {
      message.error(`Tệp tối đa ${MAX_MATERIAL_MB} MB.`);
      return false;
    }
    addMutation.mutate(file);
    return false; // uploaded by the mutation, not by antd
  };

  const accessMaterial = async (material: SessionMaterial, preview: boolean) => {
    const file = toPreviewable(material);
    if (preview) {
      setViewing(file);
      return;
    }
    try {
      await downloadPreviewableFile(file);
    } catch {
      void refetch();
    }
  };

  if (isPending) return <div className="py-4 text-center"><Spin size="small" /></div>;
  if (isError) {
    return (
      <Alert
        type="error"
        showIcon
        title="Không tải được tài liệu"
        description={getFriendlyErrorMessage(error, 'Vui lòng thử lại.')}
        action={<Button size="small" onClick={() => refetch()}>Thử lại</Button>}
      />
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {materials.length === 0 ? (
        <p className="text-sm text-gray-500 m-0">
          {canManage ? 'Chưa có tài liệu. Tải lên bài giảng, đề bài hoặc tài liệu tham khảo cho buổi này.' : 'Giáo viên chưa đăng tài liệu cho buổi học này.'}
        </p>
      ) : (
        <ul className="flex flex-col divide-y divide-gray-100 border border-gray-100 rounded-xl m-0 p-0 list-none">
          {materials.map((material) => {
            const file = toPreviewable(material);
            const canPreview = Boolean((material.downloadPath || material.url) && getPreviewKind(file));
            return (
            <li key={material.id} className="flex flex-wrap items-center gap-2 px-3 py-2.5">
              <span className="text-xl shrink-0" aria-hidden>{getFileIcon(file)}</span>
              <div className="flex-1 min-w-36">
                {canPreview ? (
                  <button
                    type="button"
                    onClick={() => void accessMaterial(material, true)}
                    className="cursor-pointer border-0 bg-transparent p-0 text-left text-sm font-medium text-teal-800 hover:text-teal-600 hover:underline break-words"
                  >
                    {material.title}
                  </button>
                ) : (
                  <div className="text-sm font-medium text-gray-900 break-words">{material.title}</div>
                )}
                <div className="text-xs text-gray-500 break-words">{[material.fileName,
                  getFileTypeLabel(file), formatFileSize(material.size),
                  material.uploadedAt ? new Date(material.uploadedAt).toLocaleString('vi-VN') : null].filter(Boolean).join(' · ')}</div>
                {(canManage || stageForPublication) && <Tag color={material.draft ? 'gold' : 'green'}>{material.draft ? 'Bản nháp' : 'Đã công bố'}</Tag>}
              </div>
              {canPreview && (
                <Button size="small" icon={<EyeOutlined />} onClick={() => void accessMaterial(material, true)} aria-label={`Xem trực tiếp ${material.title}`} className="rounded-lg text-xs border-teal-200 text-teal-800 hover:!border-teal-400">
                  Xem trực tiếp
                </Button>
              )}
              {(material.downloadPath || material.url) && <Button size="small" icon={<DownloadOutlined />} className="rounded-lg text-xs"
                aria-label={`Tải xuống ${material.title}`} onClick={() => void accessMaterial(material, false)}>Tải xuống</Button>}
              {canManage && (
                <Button size="small" icon={<EditOutlined />} aria-label={`Đổi tên ${material.title}`} onClick={() => { renameMutation.reset(); setEditing(material); }} />
              )}
              {canManage && (
                <Popconfirm
                  title="Xóa tài liệu này?"
                  onConfirm={() => removeMutation.mutate(material.id)}
                  okText="Xóa"
                  cancelText="Hủy"
                  okButtonProps={{ danger: true }}
                >
                  <Button size="small" danger icon={<DeleteOutlined />} aria-label={`Xóa ${material.title}`} className="rounded-lg" />
                </Popconfirm>
              )}
            </li>
            );
          })}
        </ul>
      )}

      <DocumentPreviewModal file={viewing} onClose={() => setViewing(null)} onAccessError={() => void refetch()} />

      {editing && <Modal open title="Đổi tên tài liệu" footer={null} onCancel={() => !renameMutation.isPending && setEditing(null)}>
        <Form initialValues={{ title: editing.title }} layout="vertical" onFinish={({ title }) => renameMutation.mutate({ id: editing.id, title })}>
          <Form.Item name="title" label="Tên tài liệu" rules={[{ required: true, whitespace: true, message: 'Nhập tên tài liệu.' }]}>
            <Input maxLength={200} />
          </Form.Item>
          {renameMutation.error && <Alert className="mb-3" type="error" showIcon title={getFriendlyErrorMessage(renameMutation.error, 'Không đổi được tên tài liệu.')} />}
          <Button type="primary" htmlType="submit" loading={renameMutation.isPending}>Lưu tên tài liệu</Button>
        </Form>
      </Modal>}

      {canManage && (
        <div>
          <Upload accept={ACCEPT} showUploadList={false} beforeUpload={checkFile} disabled={addMutation.isPending || materials.length >= MAX_MATERIALS}>
            <Button
              icon={<UploadOutlined />}
              loading={addMutation.isPending}
              disabled={materials.length >= MAX_MATERIALS}
              className="rounded-lg"
            >
              Tải tài liệu lên
            </Button>
          </Upload>
          <div className="text-xs text-gray-500 mt-1.5">
            PDF, Word, PowerPoint hoặc ảnh, tối đa {MAX_MATERIAL_MB} MB mỗi tệp và {MAX_MATERIALS} tệp mỗi buổi.
            {stageForPublication && ' Tài liệu mới hiển thị với học viên khi bạn công bố nội dung.'}
          </div>
        </div>
      )}
    </div>
  );
}
