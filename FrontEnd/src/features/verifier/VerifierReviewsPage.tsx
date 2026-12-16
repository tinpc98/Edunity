import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  Card,
  Table,
  Tag,
  Button,
  Select,
  Input,
  Row,
  Col,
  Statistic,
  Breadcrumb,
  Empty,
} from "antd";
import {
  SearchOutlined,
  SafetyCertificateOutlined,
  CheckCircleOutlined,
  ClockCircleOutlined,
  ExclamationCircleOutlined,
} from "@ant-design/icons";
import {
  verificationReviewService,
  verificationReviewKeys,
} from "../../services/verificationReview.service";
import {
  VERIFICATION_STATUS_LABELS,
  VERIFICATION_STATUS_COLORS,
  type VerificationStatus,
} from "../../types/dossierVerification";
import type { ColumnsType } from "antd/es/table";

export default function VerifierReviewsPage() {
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(20);
  const [statusFilter, setStatusFilter] = useState<string | undefined>("READY_FOR_REVIEW");
  const [conclusionFilter, setConclusionFilter] = useState<string | undefined>(undefined);
  const [searchTerm, setSearchTerm] = useState("");

  const { data, isLoading, refetch } = useQuery({
    queryKey: verificationReviewKeys.reviews({
      page,
      limit,
      status: statusFilter || undefined,
      conclusion: conclusionFilter || undefined,
    }),
    queryFn: () =>
      verificationReviewService.getReviews({
        page,
        limit,
        status: statusFilter || undefined,
        conclusion: conclusionFilter || undefined,
      }),
  });

  const items = data?.items || [];
  const filteredItems = searchTerm
    ? items.filter(
        (it) =>
          it.applicationCode?.toLowerCase().includes(searchTerm.toLowerCase()) ||
          it.studentName?.toLowerCase().includes(searchTerm.toLowerCase()) ||
          it.schoolName?.toLowerCase().includes(searchTerm.toLowerCase())
      )
    : items;

  const readyCount = items.filter((i) => i.verificationStatus === "READY_FOR_REVIEW").length;
  const approvedCount = items.filter((i) => i.verificationStatus === "MANAGER_APPROVED").length;
  const revisionCount = items.filter((i) => i.verificationStatus === "REVISION_REQUIRED").length;

  const columns: ColumnsType<any> = [
    {
      title: "Mã hồ sơ",
      dataIndex: "applicationCode",
      key: "applicationCode",
      render: (code: string) => <span className="font-semibold text-slate-800">{code || "—"}</span>,
    },
    {
      title: "Học sinh",
      dataIndex: "studentName",
      key: "studentName",
      render: (name: string, record: any) => (
        <div>
          <div className="font-medium text-slate-900">{name || "Chưa cập nhật"}</div>
          <div className="text-xs text-slate-500">
            {record.wardName ? `${record.wardName}, ` : ""}
            {record.provinceName || ""}
          </div>
        </div>
      ),
    },
    {
      title: "Trường học",
      dataIndex: "schoolName",
      key: "schoolName",
      render: (school: string) => <span className="text-slate-700 text-xs">{school || "—"}</span>,
    },
    {
      title: "Cán bộ phụ trách",
      dataIndex: "assignedStaffName",
      key: "assignedStaffName",
      render: (staff: string, record: any) => (
        <div>
          <span className="text-sm text-slate-700">{staff}</span>
          {record.isSelfReviewed && (
            <Tag color="cyan" className="ml-1 text-[10px]">
              Tự xác minh
            </Tag>
          )}
        </div>
      ),
    },
    {
      title: "Phiên bản",
      dataIndex: "revision",
      key: "revision",
      align: "center",
      render: (rev: number) => <Tag color="blue">v{rev}</Tag>,
    },
    {
      title: "Kết luận đề xuất",
      dataIndex: "proposedConclusion",
      key: "proposedConclusion",
      render: (conc: string) => {
        if (conc === "ELIGIBLE") return <Tag color="success">Đủ điều kiện</Tag>;
        if (conc === "INELIGIBLE") return <Tag color="error">Không đủ ĐK</Tag>;
        if (conc === "UNABLE_TO_VERIFY") return <Tag color="warning">Chưa đủ căn cứ</Tag>;
        return <Tag>Chưa có</Tag>;
      },
    },
    {
      title: "Điểm ưu tiên",
      dataIndex: "proposedTotalScore",
      key: "proposedTotalScore",
      align: "center",
      render: (score: number) => (
        <span className="font-bold text-teal-700 text-sm">{score ?? 0} đ</span>
      ),
    },
    {
      title: "Trạng thái",
      dataIndex: "verificationStatus",
      key: "verificationStatus",
      render: (st: VerificationStatus) => (
        <Tag color={VERIFICATION_STATUS_COLORS[st] || "default"}>
          {VERIFICATION_STATUS_LABELS[st] || st}
        </Tag>
      ),
    },
    {
      title: "Thao tác",
      key: "actions",
      align: "right",
      render: (_: any, record: any) => (
        <Link to={`/verifier/reviews/${record.reportId || record.id}`}>
          <Button type="primary" size="small" className="bg-teal-600 hover:bg-teal-700">
            Thẩm duyệt
          </Button>
        </Link>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <Breadcrumb
        items={[
          { title: <Link to="/verifier">Trang chủ</Link> },
          { title: "Thẩm duyệt hồ sơ" },
        ]}
      />

      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-800 flex items-center gap-2">
            <SafetyCertificateOutlined className="text-teal-600" />
            Hồ sơ chờ thẩm duyệt
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Dành cho Người phụ trách nhà trường (MANAGER) kiểm tra minh chứng, điểm số và phê duyệt kết quả của đơn vị.
          </p>
        </div>
      </div>

      {/* KPI Cards */}
      <Row gutter={[16, 16]}>
        <Col xs={24} sm={8}>
          <Card className="rounded-xl shadow-sm border-slate-200">
            <Statistic
              title={<span className="text-slate-600 font-medium">Chờ kiểm duyệt</span>}
              value={readyCount}
              valueStyle={{ color: "#0891b2" }}
              prefix={<ClockCircleOutlined />}
            />
          </Card>
        </Col>
        <Col xs={24} sm={8}>
          <Card className="rounded-xl shadow-sm border-slate-200">
            <Statistic
              title={<span className="text-slate-600 font-medium">Yêu cầu chỉnh sửa</span>}
              value={revisionCount}
              valueStyle={{ color: "#e11d48" }}
              prefix={<ExclamationCircleOutlined />}
            />
          </Card>
        </Col>
        <Col xs={24} sm={8}>
          <Card className="rounded-xl shadow-sm border-slate-200">
            <Statistic
              title={<span className="text-slate-600 font-medium">Đã duyệt kết quả</span>}
              value={approvedCount}
              valueStyle={{ color: "#059669" }}
              prefix={<CheckCircleOutlined />}
            />
          </Card>
        </Col>
      </Row>

      {/* Filter Bar */}
      <Card className="rounded-xl shadow-sm border-slate-200">
        <Row gutter={[16, 16]} align="middle">
          <Col xs={24} sm={8} md={8}>
            <Input
              prefix={<SearchOutlined className="text-slate-400" />}
              placeholder="Tìm theo mã hồ sơ, tên học sinh, trường..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              allowClear
            />
          </Col>
          <Col xs={12} sm={8} md={6}>
            <Select
              className="w-full"
              placeholder="Trạng thái kiểm duyệt"
              value={statusFilter}
              onChange={(v) => {
                setStatusFilter(v);
                setPage(1);
              }}
              allowClear
              options={[
                { value: "READY_FOR_REVIEW", label: "Chờ kiểm duyệt" },
                { value: "REVISION_REQUIRED", label: "Yêu cầu chỉnh sửa" },
                { value: "MANAGER_APPROVED", label: "Đã duyệt kết quả" },
              ]}
            />
          </Col>
          <Col xs={12} sm={8} md={6}>
            <Select
              className="w-full"
              placeholder="Kết luận đề xuất"
              value={conclusionFilter}
              onChange={(v) => {
                setConclusionFilter(v);
                setPage(1);
              }}
              allowClear
              options={[
                { value: "ELIGIBLE", label: "Đủ điều kiện" },
                { value: "INELIGIBLE", label: "Không đủ điều kiện" },
                { value: "UNABLE_TO_VERIFY", label: "Chưa đủ căn cứ" },
              ]}
            />
          </Col>
          <Col xs={24} sm={24} md={4} className="flex justify-end">
            <Button onClick={() => refetch()}>Làm mới</Button>
          </Col>
        </Row>
      </Card>

      {/* Table */}
      <Card className="rounded-xl shadow-sm border-slate-200">
        <div className="overflow-x-auto">
          <Table
            columns={columns}
            dataSource={filteredItems}
            rowKey={(r) => r.reportId || r.id}
            loading={isLoading}
            scroll={{ x: 900 }}
            pagination={{
              current: page,
              pageSize: limit,
              total: data?.total || 0,
              showSizeChanger: true,
              onChange: (p, l) => {
                setPage(p);
                setLimit(l);
              },
            }}
            locale={{
              emptyText: <Empty description="Không có hồ sơ nào trong hàng đợi kiểm duyệt" />,
            }}
          />
        </div>
      </Card>
    </div>
  );
}
