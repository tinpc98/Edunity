import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Modal, Spin, Tag, Tooltip, message } from 'antd';
import {
  DownloadOutlined,
  EyeOutlined,
  FileExcelOutlined,
  FileImageOutlined,
  FileOutlined,
  FilePdfOutlined,
  FilePptOutlined,
  FileWordOutlined,
  FullscreenExitOutlined,
  FullscreenOutlined,
  ZoomInOutlined,
  ZoomOutOutlined,
} from '@ant-design/icons';
import { apiClient } from '../../api/apiClient';
import { getFriendlyErrorMessage } from '../../utils/apiErrorMap';

export interface PreviewableFile {
  id?: string;
  fileName: string;
  title?: string;
  mimeType?: string | null;
  size?: number | null;
  downloadPath?: string | null;
  url?: string | null;
}

export type PreviewKind = 'pdf' | 'image' | 'docx';

export const getFileExtension = (file: Pick<PreviewableFile, 'fileName' | 'title'>) => {
  const name = (file.fileName || file.title || '').trim().toLowerCase();
  const idx = name.lastIndexOf('.');
  return idx >= 0 ? name.slice(idx + 1) : '';
};

export const getFileTypeLabel = (file: Pick<PreviewableFile, 'fileName' | 'title' | 'mimeType'>) => {
  const ext = getFileExtension(file);
  if (ext) return ext.toUpperCase();
  const mime = (file.mimeType || '').toLowerCase();
  if (mime.includes('pdf')) return 'PDF';
  if (mime.includes('wordprocessingml')) return 'DOCX';
  if (mime.includes('msword')) return 'DOC';
  if (mime.includes('presentationml')) return 'PPTX';
  if (mime.includes('ms-powerpoint')) return 'PPT';
  if (mime.includes('spreadsheetml')) return 'XLSX';
  if (mime.includes('ms-excel')) return 'XLS';
  if (mime.startsWith('image/')) return mime.slice(6).toUpperCase();
  return 'FILE';
};

export const getFileIcon = (file: Pick<PreviewableFile, 'fileName' | 'title' | 'mimeType'>, className = '') => {
  const ext = getFileExtension(file);
  const mime = (file.mimeType || '').toLowerCase();
  if (ext === 'pdf' || mime === 'application/pdf') {
    return <FilePdfOutlined className={`text-rose-600 ${className}`} />;
  }
  if (ext === 'doc' || ext === 'docx' || mime.includes('word')) {
    return <FileWordOutlined className={`text-blue-600 ${className}`} />;
  }
  if (ext === 'ppt' || ext === 'pptx' || mime.includes('presentation') || mime.includes('powerpoint')) {
    return <FilePptOutlined className={`text-orange-600 ${className}`} />;
  }
  if (ext === 'xls' || ext === 'xlsx' || mime.includes('spreadsheet') || mime.includes('excel')) {
    return <FileExcelOutlined className={`text-emerald-700 ${className}`} />;
  }
  if (['jpg', 'jpeg', 'png', 'webp'].includes(ext) || mime.startsWith('image/')) {
    return <FileImageOutlined className={`text-teal-600 ${className}`} />;
  }
  return <FileOutlined className={`text-slate-500 ${className}`} />;
};

/**
 * Formats supported directly in the browser without sending private files to any third-party service:
 * - PDF: native browser PDF viewer
 * - Images (JPG, JPEG, PNG, WEBP): native browser image renderer
 * - Word (.docx): local rendering via docx-preview
 * Legacy .doc, PowerPoint, and Excel remain download-only.
 */
export const getPreviewKind = (file: Pick<PreviewableFile, 'fileName' | 'title' | 'mimeType'>): PreviewKind | null => {
  const ext = getFileExtension(file);
  const mime = (file.mimeType || '').toLowerCase();
  if (mime === 'application/pdf' || ext === 'pdf') return 'pdf';
  if (mime.startsWith('image/') || ['jpg', 'jpeg', 'png', 'webp'].includes(ext)) return 'image';
  if (mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' || ext === 'docx') {
    return 'docx';
  }
  return null;
};

export const formatFileSize = (size?: number | null) => {
  if (!size || size <= 0) return '';
  if (size >= 1024 * 1024) return `${(size / 1024 / 1024).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(size / 1024))} KB`;
};

export const fetchProtectedBlob = (downloadPath: string) =>
  apiClient<Blob>(downloadPath, { responseType: 'blob', cache: 'no-store' });

export async function downloadPreviewableFile(file: PreviewableFile) {
  let objectUrl: string | null = null;
  try {
    let href = file.url || '';
    if (file.downloadPath) {
      const blob = await fetchProtectedBlob(file.downloadPath);
      objectUrl = URL.createObjectURL(blob);
      href = objectUrl;
    }
    if (!href) throw new Error('Không tìm thấy đường dẫn tải tệp.');
    const link = document.createElement('a');
    link.href = href;
    link.download = file.fileName || file.title || 'tai-lieu';
    document.body.appendChild(link);
    link.click();
    link.remove();
    if (objectUrl) window.setTimeout(() => URL.revokeObjectURL(objectUrl!), 1000);
  } catch (err) {
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    message.error(getFriendlyErrorMessage(err, 'Không thể tải tệp này.'));
    throw err;
  }
}

function DocxBlobView({ blob, zoom }: { blob: Blob; zoom: number }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');

  useEffect(() => {
    let cancelled = false;
    setState('loading');
    const target = containerRef.current;
    if (target) target.innerHTML = '';
    (async () => {
      try {
        const { renderAsync } = await import('docx-preview');
        if (cancelled || !containerRef.current) return;
        await renderAsync(blob, containerRef.current, undefined, {
          inWrapper: true,
          ignoreLastRenderedPageBreak: true,
        });
        if (!cancelled) setState('ready');
      } catch {
        if (!cancelled) setState('error');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [blob]);

  return (
    <div className="min-h-[40vh] w-full overflow-auto rounded-xl border border-teal-100 bg-slate-100/80 p-3">
      {state === 'loading' && (
        <div className="flex flex-col items-center justify-center gap-2 py-16 text-sm text-slate-500">
          <Spin />
          <span>Đang hiển thị tài liệu Word...</span>
        </div>
      )}
      {state === 'error' && (
        <Alert
          type="warning"
          showIcon
          title="Không thể hiển thị tài liệu Word này."
          description="Tệp có thể bị lỗi cấu trúc hoặc chứa định dạng phức tạp. Vui lòng bấm Tải xuống để mở bằng Word."
        />
      )}
      <div
        ref={containerRef}
        style={{
          transform: zoom === 100 ? undefined : `scale(${zoom / 100})`,
          transformOrigin: 'top center',
        }}
        className="mx-auto transition-transform"
      />
    </div>
  );
}

interface DocumentPreviewModalProps {
  file: PreviewableFile | null;
  onClose: () => void;
  /** Optional callback when an authenticated fetch fails (e.g. to refresh expired signed links) */
  onAccessError?: () => void;
}

export function DocumentPreviewModal({ file, onClose, onAccessError }: DocumentPreviewModalProps) {
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [blob, setBlob] = useState<Blob | null>(null);
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [zoom, setZoom] = useState(100);
  const [fullscreen, setFullscreen] = useState(false);
  const [downloading, setDownloading] = useState(false);

  const kind = file ? getPreviewKind(file) : null;
  const displayTitle = file?.title || file?.fileName || 'Xem tài liệu';
  const typeLabel = file ? getFileTypeLabel(file) : '';
  const sizeLabel = formatFileSize(file?.size);

  useEffect(() => {
    if (!file) {
      setStatus('idle');
      setBlob(null);
      setErrorMsg('');
      setZoom(100);
      setFullscreen(false);
      setObjectUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
      return;
    }

    if (!kind) {
      setStatus('ready');
      setBlob(null);
      return;
    }

    let cancelled = false;
    let createdUrl: string | null = null;
    setStatus('loading');
    setErrorMsg('');
    setBlob(null);
    setZoom(100);

    (async () => {
      try {
        if (file.downloadPath) {
          const fetchedBlob = await fetchProtectedBlob(file.downloadPath);
          if (cancelled) return;
          createdUrl = URL.createObjectURL(fetchedBlob);
          setBlob(fetchedBlob);
          setObjectUrl((prev) => {
            if (prev) URL.revokeObjectURL(prev);
            return createdUrl;
          });
          setStatus('ready');
        } else if (file.url) {
          if (kind === 'docx') {
            const response = await fetch(file.url);
            if (!response.ok) throw new Error('Không thể tải tài liệu để xem trước.');
            const fetchedBlob = await response.blob();
            if (cancelled) return;
            setBlob(fetchedBlob);
            setObjectUrl(null);
            setStatus('ready');
          } else {
            if (cancelled) return;
            setObjectUrl(file.url);
            setStatus('ready');
          }
        } else {
          throw new Error('Không tìm thấy đường dẫn tài liệu.');
        }
      } catch (err) {
        if (cancelled) return;
        setErrorMsg(getFriendlyErrorMessage(err, 'Không thể mở tài liệu này. Vui lòng thử lại hoặc tải xuống.'));
        setStatus('error');
        onAccessError?.();
      }
    })();

    return () => {
      cancelled = true;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file?.id, file?.downloadPath, file?.url, file?.fileName, kind]);

  const handleDownload = async () => {
    if (!file) return;
    setDownloading(true);
    try {
      await downloadPreviewableFile(file);
    } catch {
      onAccessError?.();
    } finally {
      setDownloading(false);
    }
  };

  const canZoom = kind === 'image' || kind === 'docx';

  return (
    <Modal
      open={Boolean(file)}
      onCancel={onClose}
      centered={!fullscreen}
      destroyOnHidden
      zIndex={1200}
      width={fullscreen ? '100vw' : 1000}
      style={fullscreen ? { top: 0, maxWidth: '100vw', paddingBottom: 0 } : undefined}
      styles={{
        body: {
          padding: 12,
          maxHeight: fullscreen ? 'calc(100vh - 130px)' : '78vh',
          overflow: 'auto',
        },
      }}
      title={
        <div className="flex flex-wrap items-center gap-2 pr-6">
          <span className="text-lg shrink-0" aria-hidden>{file ? getFileIcon(file) : null}</span>
          <span className="truncate max-w-[60vw] text-sm sm:text-base font-semibold text-slate-900">{displayTitle}</span>
          {typeLabel && <Tag className="!m-0 border-teal-200 bg-teal-50 text-teal-800">{typeLabel}</Tag>}
          {sizeLabel && <span className="text-xs font-normal text-slate-500">{sizeLabel}</span>}
        </div>
      }
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            {canZoom && status === 'ready' && (
              <>
                <Tooltip title="Thu nhỏ">
                  <Button
                    size="small"
                    icon={<ZoomOutOutlined />}
                    disabled={zoom <= 50}
                    onClick={() => setZoom((z) => Math.max(50, z - 25))}
                    aria-label="Thu nhỏ"
                  />
                </Tooltip>
                <Button size="small" onClick={() => setZoom(100)} className="min-w-[54px] text-xs">
                  {zoom}%
                </Button>
                <Tooltip title="Phóng to">
                  <Button
                    size="small"
                    icon={<ZoomInOutlined />}
                    disabled={zoom >= 200}
                    onClick={() => setZoom((z) => Math.min(200, z + 25))}
                    aria-label="Phóng to"
                  />
                </Tooltip>
              </>
            )}
            <Tooltip title={fullscreen ? 'Thoát toàn màn hình' : 'Toàn màn hình'}>
              <Button
                size="small"
                icon={fullscreen ? <FullscreenExitOutlined /> : <FullscreenOutlined />}
                onClick={() => setFullscreen((f) => !f)}
                aria-label={fullscreen ? 'Thoát toàn màn hình' : 'Toàn màn hình'}
              />
            </Tooltip>
          </div>
          <div className="flex items-center gap-2">
            {(file?.downloadPath || file?.url) && (
              <Button
                icon={<DownloadOutlined />}
                loading={downloading}
                onClick={() => void handleDownload()}
                className="rounded-lg"
              >
                Tải xuống
              </Button>
            )}
            <Button type="primary" onClick={onClose} className="rounded-lg bg-teal-700 border-none hover:bg-teal-800">
              Đóng
            </Button>
          </div>
        </div>
      }
    >
      {status === 'loading' && (
        <div className="flex flex-col items-center justify-center gap-2 py-20 text-sm text-slate-500">
          <Spin />
          <span>Đang tải tài liệu an toàn...</span>
        </div>
      )}

      {status === 'error' && (
        <Alert
          type="error"
          showIcon
          title="Không thể xem trực tiếp tài liệu"
          description={errorMsg}
        />
      )}

      {status === 'ready' && !kind && (
        <Alert
          type="info"
          showIcon
          title={`Định dạng ${typeLabel || 'này'} chưa hỗ trợ xem trực tiếp`}
          description="Trình duyệt không thể hiển thị an toàn tệp này mà không gửi sang dịch vụ bên ngoài. Vui lòng bấm Tải xuống để mở bằng phần mềm phù hợp."
        />
      )}

      {status === 'ready' && kind === 'pdf' && objectUrl && (
        <iframe
          title={displayTitle}
          src={objectUrl}
          className={`w-full rounded-xl border border-teal-100 bg-white ${fullscreen ? 'h-[calc(100vh-170px)]' : 'h-[72vh]'}`}
        />
      )}

      {status === 'ready' && kind === 'image' && objectUrl && (
        <div className="flex min-h-[40vh] w-full items-center justify-center overflow-auto rounded-xl border border-teal-100 bg-slate-100/70 p-3">
          <img
            src={objectUrl}
            alt={displayTitle}
            style={{
              width: zoom === 100 ? undefined : `${zoom}%`,
              maxWidth: zoom === 100 ? '100%' : 'none',
            }}
            className="max-h-[70vh] rounded-lg object-contain shadow-xs transition-all"
          />
        </div>
      )}

      {status === 'ready' && kind === 'docx' && blob && <DocxBlobView blob={blob} zoom={zoom} />}
    </Modal>
  );
}

interface AttachmentListProps {
  files: PreviewableFile[];
  labelPrefix?: string;
  compact?: boolean;
  onAccessError?: () => void;
}

/**
 * Reusable Jade-styled attachment list with inline preview and authenticated download.
 * Keeps preview modal state local so opening/closing preview never disrupts parent forms.
 */
export function AttachmentList({ files, labelPrefix = '', compact = false, onAccessError }: AttachmentListProps) {
  const [viewing, setViewing] = useState<PreviewableFile | null>(null);

  if (!files || files.length === 0) return null;

  return (
    <>
      <ul className={`m-0 flex list-none flex-col gap-1.5 p-0 ${compact ? '' : 'pt-1'}`}>
        {files.map((file, idx) => {
          const kind = getPreviewKind(file);
          const typeLabel = getFileTypeLabel(file);
          const sizeLabel = formatFileSize(file.size);
          const displayName = `${labelPrefix}${file.title || file.fileName}`;
          const canAccess = Boolean(file.downloadPath || file.url);
          const meta = [typeLabel, sizeLabel].filter(Boolean).join(' · ');

          return (
            <li
              key={file.id || `${file.fileName}-${idx}`}
              className="flex flex-wrap items-center gap-2 rounded-xl border border-teal-100 bg-white px-2.5 py-1.5 text-xs transition-colors hover:border-teal-200 hover:bg-teal-50/30"
            >
              <span className="shrink-0 text-base" aria-hidden>{getFileIcon(file)}</span>
              <div className="min-w-[120px] flex-1">
                {canAccess && kind ? (
                  <button
                    type="button"
                    onClick={() => setViewing(file)}
                    className="cursor-pointer border-0 bg-transparent p-0 text-left font-medium text-teal-800 hover:text-teal-600 hover:underline break-words"
                  >
                    {displayName}
                  </button>
                ) : (
                  <span className="font-medium text-slate-800 break-words">{displayName}</span>
                )}
                {meta && <span className="ml-2 text-[11px] text-slate-500">{meta}</span>}
              </div>
              {canAccess && kind && (
                <Button
                  size="small"
                  icon={<EyeOutlined />}
                  onClick={() => setViewing(file)}
                  aria-label={`Xem trực tiếp ${displayName}`}
                  className="rounded-lg text-xs border-teal-200 text-teal-800 hover:!border-teal-400 hover:!text-teal-700"
                >
                  Xem trực tiếp
                </Button>
              )}
              {canAccess && !kind && (
                <Tooltip title="Định dạng này chưa hỗ trợ xem trực tiếp — vui lòng tải xuống">
                  <Tag className="!m-0 text-[11px] text-slate-500">Chỉ tải xuống</Tag>
                </Tooltip>
              )}
              {canAccess && (
                <Button
                  size="small"
                  icon={<DownloadOutlined />}
                  onClick={() => void downloadPreviewableFile(file)}
                  aria-label={`Tải xuống ${displayName}`}
                  className="rounded-lg text-xs"
                >
                  Tải xuống
                </Button>
              )}
            </li>
          );
        })}
      </ul>

      <DocumentPreviewModal
        file={viewing}
        onClose={() => setViewing(null)}
        onAccessError={onAccessError}
      />
    </>
  );
}
