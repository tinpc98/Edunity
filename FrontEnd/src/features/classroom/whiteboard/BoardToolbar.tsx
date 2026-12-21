import { Button, Divider, Popconfirm, Popover, Tooltip } from "antd";
import {
  AimOutlined,
  ArrowRightOutlined,
  BorderOutlined,
  ClearOutlined,
  CloseOutlined,
  DownloadOutlined,
  EditOutlined,
  FontSizeOutlined,
  HighlightOutlined,
  LineOutlined,
  RedoOutlined,
  TableOutlined,
  UndoOutlined,
} from "@ant-design/icons";
import {
  BOARD_COLORS,
  BOARD_STROKE_WIDTHS,
  type BoardBackground,
  type BoardSurface,
  type BoardTool,
} from "./boardProtocol";

interface BoardToolbarProps {
  surface: BoardSurface;
  tool: BoardTool;
  color: string;
  strokeWidth: number;
  canUndo: boolean;
  canRedo: boolean;
  canClear: boolean;
  background?: BoardBackground;
  onChangeTool: (tool: BoardTool) => void;
  onChangeColor: (color: string) => void;
  onChangeStrokeWidth: (width: number) => void;
  onUndo: () => void;
  onRedo: () => void;
  onClear: () => void;
  onToggleBackground?: () => void;
  onDownloadPng?: () => void;
  onExitAnnotation?: () => void;
}

const CircleIcon = () => (
  <span className="inline-block h-3.5 w-3.5 rounded-full border-2 border-current align-middle" />
);

const EraserIcon = () => (
  <span className="inline-block text-xs font-bold leading-none">⌫</span>
);

export default function BoardToolbar({
  surface,
  tool,
  color,
  strokeWidth,
  canUndo,
  canRedo,
  canClear,
  background = "white",
  onChangeTool,
  onChangeColor,
  onChangeStrokeWidth,
  onUndo,
  onRedo,
  onClear,
  onToggleBackground,
  onDownloadPng,
  onExitAnnotation,
}: BoardToolbarProps) {
  const tools: Array<{ id: BoardTool; label: string; icon: React.ReactNode }> = [
    { id: "cursor", label: "Con trỏ", icon: <AimOutlined /> },
    { id: "pen", label: "Bút vẽ tự do", icon: <EditOutlined /> },
    { id: "highlighter", label: "Bút đánh dấu", icon: <HighlightOutlined /> },
    { id: "eraser", label: "Tẩy", icon: <EraserIcon /> },
    { id: "text", label: "Chèn chữ", icon: <FontSizeOutlined /> },
    { id: "line", label: "Đường thẳng", icon: <LineOutlined /> },
    { id: "arrow", label: "Mũi tên", icon: <ArrowRightOutlined /> },
    { id: "rect", label: "Hình chữ nhật", icon: <BorderOutlined /> },
    { id: "circle", label: "Hình tròn", icon: <CircleIcon /> },
  ];

  const colorContent = (
    <div className="space-y-2.5 p-1">
      <div className="text-xs font-semibold text-slate-600">Màu nét vẽ</div>
      <div className="grid grid-cols-4 gap-2">
        {BOARD_COLORS.map((hex) => (
          <button
            key={hex}
            type="button"
            aria-label={`Chọn màu ${hex}`}
            onClick={() => onChangeColor(hex)}
            className={`h-7 w-7 rounded-full border-2 transition-transform hover:scale-110 ${
              color === hex ? "border-teal-600 ring-2 ring-teal-300" : "border-slate-300"
            }`}
            style={{ backgroundColor: hex }}
          />
        ))}
      </div>
      <div className="pt-1 text-xs font-semibold text-slate-600">Độ dày nét</div>
      <div className="flex items-center gap-1.5">
        {BOARD_STROKE_WIDTHS.map((item) => (
          <button
            key={item.label}
            type="button"
            onClick={() => onChangeStrokeWidth(item.value)}
            className={`rounded-lg border px-2 py-1 text-xs font-medium ${
              strokeWidth === item.value
                ? "border-teal-600 bg-teal-50 text-teal-800"
                : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>
    </div>
  );

  return (
    <div
      className={`flex max-w-full flex-nowrap items-center gap-1 overflow-x-auto rounded-xl border px-2 py-1.5 shadow-lg lg:flex-wrap ${
        surface === "annotation"
          ? "border-slate-700/80 bg-slate-900/95 text-slate-100 backdrop-blur-md"
          : "border-slate-200 bg-white text-slate-800"
      }`}
    >
      {tools.map((item) => {
        const active = tool === item.id;
        return (
          <Tooltip key={item.id} title={item.label}>
            <Button
              size="small"
              type={active ? "primary" : "text"}
              icon={item.icon}
              aria-label={item.label}
              className={`shrink-0 ${
                active
                  ? "bg-teal-600 border-none text-white"
                  : surface === "annotation"
                    ? "text-slate-200 hover:bg-slate-800 hover:text-white"
                    : "text-slate-700 hover:bg-slate-100"
              }`}
              onClick={() => onChangeTool(item.id)}
            />
          </Tooltip>
        );
      })}

      <Divider type="vertical" className={`shrink-0 ${surface === "annotation" ? "border-slate-700" : "border-slate-200"}`} />

      <Popover content={colorContent} trigger="click" placement="bottom">
        <Tooltip title="Màu sắc & độ dày nét">
          <Button
            size="small"
            className={`shrink-0 ${
              surface === "annotation"
                ? "border-slate-700 bg-slate-800 text-slate-100"
                : "border-slate-200 bg-slate-50 text-slate-800"
            }`}
          >
            <span className="flex items-center gap-1.5">
              <span
                className="inline-block h-3.5 w-3.5 rounded-full border border-slate-400"
                style={{ backgroundColor: color }}
              />
              <span className="hidden text-xs sm:inline">Nét</span>
            </span>
          </Button>
        </Tooltip>
      </Popover>

      <Divider type="vertical" className={`shrink-0 ${surface === "annotation" ? "border-slate-700" : "border-slate-200"}`} />

      <Tooltip title="Hoàn tác">
        <Button
          size="small"
          type="text"
          icon={<UndoOutlined />}
          disabled={!canUndo}
          className={`shrink-0 ${surface === "annotation" ? "text-slate-200 disabled:text-slate-600" : ""}`}
          onClick={onUndo}
        />
      </Tooltip>
      <Tooltip title="Làm lại">
        <Button
          size="small"
          type="text"
          icon={<RedoOutlined />}
          disabled={!canRedo}
          className={`shrink-0 ${surface === "annotation" ? "text-slate-200 disabled:text-slate-600" : ""}`}
          onClick={onRedo}
        />
      </Tooltip>

      {canClear && (
        <Popconfirm
          title="Xóa toàn bộ nét vẽ?"
          description="Toàn bộ nét vẽ trên bảng hiện tại sẽ bị xóa đối với tất cả mọi người."
          okText="Xóa hết"
          cancelText="Hủy"
          onConfirm={onClear}
        >
          <Tooltip title="Xóa toàn bộ">
            <Button
              size="small"
              type="text"
              danger
              icon={<ClearOutlined />}
              className="shrink-0"
            />
          </Tooltip>
        </Popconfirm>
      )}

      {surface === "whiteboard" && onToggleBackground && (
        <>
          <Divider type="vertical" className="shrink-0 border-slate-200" />
          <Tooltip title={background === "grid" ? "Chuyển sang nền trắng" : "Chuyển sang nền ô lưới"}>
            <Button
              size="small"
              type={background === "grid" ? "primary" : "default"}
              icon={<TableOutlined />}
              className={`shrink-0 ${background === "grid" ? "bg-teal-600 border-none" : ""}`}
              onClick={onToggleBackground}
            >
              <span className="hidden sm:inline">{background === "grid" ? "Ô lưới" : "Nền trắng"}</span>
            </Button>
          </Tooltip>
        </>
      )}

      {surface === "whiteboard" && onDownloadPng && (
        <Tooltip title="Tải bảng trắng dưới dạng ảnh PNG">
          <Button size="small" icon={<DownloadOutlined />} className="shrink-0" onClick={onDownloadPng}>
            <span className="hidden sm:inline">Tải PNG</span>
          </Button>
        </Tooltip>
      )}

      {surface === "annotation" && onExitAnnotation && (
        <>
          <Divider type="vertical" className="shrink-0 border-slate-700" />
          <Button
            size="small"
            danger
            type="primary"
            icon={<CloseOutlined />}
            className="shrink-0"
            onClick={onExitAnnotation}
          >
            Thoát chế độ vẽ
          </Button>
        </>
      )}
    </div>
  );
}
