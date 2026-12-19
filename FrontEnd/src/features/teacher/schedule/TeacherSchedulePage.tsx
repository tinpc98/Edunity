import { useState, useMemo } from 'react';
import { 
  Typography, Card, Row, Col, Tag, Button, Select, 
  Skeleton, Tooltip
} from 'antd';
import { 
  CalendarOutlined, 
  ClockCircleOutlined, 
  BookOutlined, 
  ArrowRightOutlined,
  VideoCameraOutlined,
  WarningOutlined,
} from '@ant-design/icons';

import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ROUTES } from '../../../routes/routePaths';
import { classService, classKeys } from '../../../services/class.service';
import type { Session, ScheduleItem } from '../../../types/session';
import { SESSION_STATUS_LABELS, SESSION_STATUS_COLORS } from '../../../types/session';
import {
  deriveScheduleItemsFromSessions,
  formatOpensAt,
  JOIN_EARLY_MINUTES,
  getTeacherRoomGate,
} from '../../../api/sessionAdapters';
import { useNow } from '../../../hooks/useNow';
import TeacherIncidentModal from '../../classroom/components/TeacherIncidentModal';
import {
  getVerificationGuidanceMessage,
  useTeacherVerification,
} from '../../../hooks/useTeacherVerification';
import { AdminFilterBar, AdminFilterField, AdminTableCard } from "../../../components/admin";

const { Title, Text } = Typography;

type TimeFilter = 'TODAY' | 'WEEK';
const VN_TIME_ZONE = "Asia/Ho_Chi_Minh";

function vietnamDateKey(value: Date | string) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: VN_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(value));
  const part = (type: string) => parts.find((item) => item.type === type)?.value || "00";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

function civilDate(key: string) {
  const [year, month, day] = key.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day));
}

function weekKeys(value: Date) {
  const monday = civilDate(vietnamDateKey(value));
  const weekday = monday.getUTCDay() || 7;
  monday.setUTCDate(monday.getUTCDate() - weekday + 1);
  const sunday = new Date(monday);
  sunday.setUTCDate(sunday.getUTCDate() + 6);
  const key = (date: Date) => date.toISOString().slice(0, 10);
  return { mondayKey: key(monday), sundayKey: key(sunday) };
}

function shiftDate(value: Date, days: number) {
  const shifted = civilDate(vietnamDateKey(value));
  shifted.setUTCDate(shifted.getUTCDate() + days);
  return shifted;
}

function formatVietnamDate(key: string, options: Intl.DateTimeFormatOptions) {
  return new Intl.DateTimeFormat("vi-VN", { ...options, timeZone: VN_TIME_ZONE }).format(new Date(`${key}T12:00:00+07:00`));
}

function formatVietnamTimeRange(start?: string, end?: string) {
  const formatTime = (value?: string) => value
    ? new Intl.DateTimeFormat("vi-VN", { timeZone: VN_TIME_ZONE, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(value))
    : "--:--";
  return `${formatTime(start)} - ${formatTime(end)}`;
}

export default function TeacherSchedulePage() {
  const navigate = useNavigate();
  const { isVerified, verificationStatus } = useTeacherVerification();
  const lockTooltip = getVerificationGuidanceMessage(verificationStatus);

  const [timeFilter, setTimeFilter] = useState<TimeFilter>('WEEK');
  const [baseDate, setBaseDate] = useState<Date>(new Date());
  const now = useNow(30_000);
  const [selectedClassId, setSelectedClassId] = useState<string>('ALL');
  const [selectedStatus, setSelectedStatus] = useState<string>('ALL');
  const [incidentTargetSession, setIncidentTargetSession] = useState<{ id: string; title: string } | null>(null);

  // 1. Fetch all teacher's classes
  const { 
    data: classesData, 
    isLoading: isLoadingClasses 
  } = useQuery({
    queryKey: classKeys.teacherList({ pageSize: 50 }),
    queryFn: () => classService.listMyClasses({ pageSize: 50 }),
  });

  const teacherClasses = useMemo(() => classesData?.items || [], [classesData]);
  const classStatusMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of teacherClasses) {
      map.set(c.id, c.status);
    }
    return map;
  }, [teacherClasses]);

  // 2. Query sessions for each class in parallel to derive the schedule read model
  const { 
    data: allSessions = [], 
    isLoading: isLoadingSessions 
  } = useQuery<Session[]>({
    queryKey: ['teacherScheduleSessions', teacherClasses.map((c) => c.id).join(',')],
    queryFn: async () => {
      if (teacherClasses.length === 0) return [];
      
      const classDetails = await Promise.all(
        teacherClasses.map(async (cls) => {
          try {
            const detail = await classService.getMyClass(cls.id);
            return (detail.sessions || []) as Session[];
          } catch {
            return [] as Session[];
          }
        })
      );
      
      const flattened = classDetails.flat();
      return flattened.sort(
        (a, b) => new Date(a.startDatetime).getTime() - new Date(b.startDatetime).getTime()
      );
    },
    enabled: teacherClasses.length > 0,
    // One request per class: refreshed on focus and every minute so an automatic end shows up
    refetchInterval: 60000,
    refetchOnWindowFocus: true,
  });

  // 3. Derive ScheduleItems
  const scheduleItems = useMemo<ScheduleItem[]>(() => {
    return deriveScheduleItemsFromSessions(allSessions, 'TEACHER');
  }, [allSessions]);

  // 4. Apply Filters
  const filteredSchedule = useMemo(() => {
    const selectedDate = vietnamDateKey(baseDate);
    const { mondayKey, sundayKey } = weekKeys(baseDate);

    return scheduleItems.filter((item) => {
      if (selectedClassId !== 'ALL' && item.classId !== selectedClassId) {
        return false;
      }
      if (selectedStatus !== 'ALL' && item.status !== selectedStatus) {
        return false;
      }
      if (timeFilter === 'TODAY') {
        return vietnamDateKey(item.startDatetime) === selectedDate;
      }
      const itemDate = vietnamDateKey(item.startDatetime);
      return itemDate >= mondayKey && itemDate <= sundayKey;
    });
  }, [scheduleItems, selectedClassId, selectedStatus, timeFilter, baseDate]);

  const groupedSchedule = useMemo(() => {
    const groups = new Map<string, ScheduleItem[]>();
    for (const item of filteredSchedule) {
      const key = vietnamDateKey(item.startDatetime);
      const items = groups.get(key) ?? [];
      items.push(item);
      groups.set(key, items);
    }
    return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [filteredSchedule]);

  // Stats
  const stats = useMemo(() => {
    const todayKey = vietnamDateKey(new Date());
    const todayCount = scheduleItems.filter((s) => vietnamDateKey(s.startDatetime) === todayKey).length;
    const inProgressCount = scheduleItems.filter((s) => s.status === 'IN_PROGRESS').length;
    const scheduledCount = scheduleItems.filter((s) => s.status === 'SCHEDULED').length;
    const completedCount = scheduleItems.filter((s) => s.status === 'COMPLETED').length;

    return { todayCount, inProgressCount, scheduledCount, completedCount };
  }, [scheduleItems]);

  const isLoading = isLoadingClasses || (teacherClasses.length > 0 && isLoadingSessions);

  return (
    <div className="flex flex-col w-full pb-10">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6">
        <div>
          <Title level={2} className="!text-2xl !m-0 text-gray-900">Lịch giảng dạy</Title>
        </div>
        <Link to={ROUTES.TEACHER.CLASSES}>
          <Button icon={<BookOutlined />} className="rounded-xl font-medium">
            Quản lý lớp học
          </Button>
        </Link>
      </div>

      <div className="mb-5 flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <Button type={timeFilter === "TODAY" ? "primary" : "default"} className={timeFilter === "TODAY" ? "bg-teal-600" : ""}
            onClick={() => { setTimeFilter("TODAY"); setBaseDate(new Date()); }}>Hôm nay</Button>
          <Button type={timeFilter === "WEEK" ? "primary" : "default"} className={timeFilter === "WEEK" ? "bg-teal-600" : ""}
            onClick={() => { setTimeFilter("WEEK"); setBaseDate(new Date()); }}>Tuần này</Button>
          <span className="ml-1 text-sm font-semibold text-slate-700">
            {timeFilter === "TODAY"
              ? formatVietnamDate(vietnamDateKey(baseDate), { weekday: "long", day: "numeric", month: "long", year: "numeric" })
              : `${formatVietnamDate(weekKeys(baseDate).mondayKey, { day: "2-digit", month: "2-digit" })} – ${formatVietnamDate(weekKeys(baseDate).sundayKey, { day: "2-digit", month: "2-digit", year: "numeric" })}`}
          </span>
        </div>
        <div className="flex gap-2 self-end sm:self-auto">
          <Button onClick={() => { setBaseDate(shiftDate(baseDate, -7)); setTimeFilter("WEEK"); }}>Tuần trước</Button>
          <Button onClick={() => { setBaseDate(shiftDate(baseDate, 7)); setTimeFilter("WEEK"); }}>Tuần tới</Button>
          <Button icon={<CalendarOutlined />} onClick={() => { setBaseDate(new Date()); setTimeFilter("WEEK"); }}>Hiện tại</Button>
        </div>
      </div>

      {/* Overview Cards */}
      <Row gutter={[16, 16]} className="mb-6">
        <Col xs={12} sm={6}>
          <Card className="rounded-2xl border-gray-100 shadow-2xs bg-white">
            <Text className="text-gray-400 text-xs font-bold uppercase tracking-wider block mb-1">
              Hôm nay
            </Text>
            <Title level={2} className="!text-2xl !m-0 text-teal-600">{stats.todayCount}</Title>
            <Text className="text-gray-500 text-xs font-medium">ca học trong ngày</Text>
          </Card>
        </Col>

        <Col xs={12} sm={6}>
          <Card className="rounded-2xl border-gray-100 shadow-2xs bg-white">
            <Text className="text-gray-400 text-xs font-bold uppercase tracking-wider block mb-1">
              Đang diễn ra
            </Text>
            <Title level={2} className="!text-2xl !m-0 text-amber-500">{stats.inProgressCount}</Title>
            <Text className="text-gray-500 text-xs font-medium">buổi học LIVE</Text>
          </Card>
        </Col>

        <Col xs={12} sm={6}>
          <Card className="rounded-2xl border-gray-100 shadow-2xs bg-white">
            <Text className="text-gray-400 text-xs font-bold uppercase tracking-wider block mb-1">
              Sắp diễn ra
            </Text>
            <Title level={2} className="!text-2xl !m-0 text-blue-600">{stats.scheduledCount}</Title>
            <Text className="text-gray-500 text-xs font-medium">ca học đã lên lịch</Text>
          </Card>
        </Col>

        <Col xs={12} sm={6}>
          <Card className="rounded-2xl border-gray-100 shadow-2xs bg-white">
            <Text className="text-gray-400 text-xs font-bold uppercase tracking-wider block mb-1">
              Đã hoàn thành
            </Text>
            <Title level={2} className="!text-2xl !m-0 text-emerald-600">{stats.completedCount}</Title>
            <Text className="text-gray-500 text-xs font-medium">buổi học đã xong</Text>
          </Card>
        </Col>
      </Row>

      {/* Filter Bar */}
      <div className="mb-6">
      <AdminTableCard>
        <AdminFilterBar
          title="Bộ lọc ca học"
          gridClassName="md:grid-cols-2 xl:grid-cols-[200px_minmax(0,1fr)_220px_auto]"
          hasFilter={selectedClassId !== "ALL" || selectedStatus !== "ALL"}
          onReset={() => { setSelectedClassId("ALL"); setSelectedStatus("ALL"); }}
          summary={<>Hiển thị <span className="font-semibold text-[#0F766E]">{filteredSchedule.length}</span> ca trong {timeFilter === "TODAY" ? "ngày" : "tuần"}</>}
        >
          <AdminFilterField label="Lớp học">
            <Select
              value={selectedClassId}
              onChange={setSelectedClassId}
              options={[
                { value: "ALL", label: "Tất cả lớp học" },
                ...teacherClasses.map((c) => ({ value: c.id, label: c.className })),
              ]}
            />
          </AdminFilterField>
          <AdminFilterField label="Trạng thái">
            <Select
              value={selectedStatus}
              onChange={setSelectedStatus}
              options={[
                { value: "ALL", label: "Tất cả trạng thái" },
                { value: "SCHEDULED", label: "Đã lên lịch" },
                { value: "WAITING", label: "Phòng chờ (10p)" },
                { value: "IN_PROGRESS", label: "Đang diễn ra" },
                { value: "INTERRUPTED", label: "Tạm gián đoạn" },
                { value: "COMPLETED", label: "Đã hoàn thành" },
                { value: "CANCELLED", label: "Đã hủy" },
              ]}
            />
          </AdminFilterField>
        </AdminFilterBar>
      </AdminTableCard>
      </div>

      {/* Schedule Content */}
      {isLoading ? (
        <Card className="rounded-2xl p-6 shadow-2xs">
          <Skeleton active paragraph={{ rows: 6 }} />
        </Card>
      ) : filteredSchedule.length === 0 ? (
        <Card className="rounded-2xl text-center py-16 shadow-2xs border-dashed border-gray-300">
          <CalendarOutlined className="text-5xl text-gray-300 mb-3" />
          <Title level={4} className="!text-base text-gray-700 !mb-1">Không có ca học nào phù hợp</Title>
          <Text className="text-gray-400 text-sm block mb-6">
            {teacherClasses.length === 0 
              ? 'Bạn chưa khởi tạo lớp học nào trên hệ thống.' 
              : 'Không tìm thấy ca học nào thỏa mãn bộ lọc hiện tại.'}
          </Text>
          <Link to={ROUTES.TEACHER.CLASSES}>
            <Button type="primary" className="bg-teal-600 rounded-xl">
              Đến danh sách lớp học
            </Button>
          </Link>
        </Card>
      ) : (
        <div className="flex flex-col gap-6">
          {groupedSchedule.map(([dateKey, items]) => <section key={dateKey} className="space-y-3">
          <h2 className="m-0 text-sm font-bold capitalize text-slate-700">{formatVietnamDate(dateKey, { weekday: "long", day: "numeric", month: "long" })}</h2>
          <div className="flex flex-col gap-3">
          {items.map((item) => {
            const isToday = vietnamDateKey(item.startDatetime) === vietnamDateKey(new Date());
            const isInProgress = item.status === 'IN_PROGRESS';

            return (
              <Card 
                key={item.id} 
                className={`rounded-2xl border transition-all hover:shadow-xs shadow-2xs ${
                  isInProgress 
                    ? 'border-amber-300 bg-amber-50/20' 
                    : isToday 
                    ? 'border-teal-200 bg-teal-50/10'
                    : 'border-gray-200 bg-white'
                }`}
              >
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div className="flex items-start gap-4">
                    <div className="w-16 h-16 rounded-2xl bg-teal-50 text-teal-700 flex flex-col items-center justify-center shrink-0 border border-teal-100">
                      <span className="text-[10px] font-bold uppercase tracking-wider">
                        {formatVietnamDate(dateKey, { weekday: 'short' })}
                      </span>
                      <span className="text-xl font-bold leading-tight">
                        {formatVietnamDate(dateKey, { day: '2-digit' })}
                      </span>
                      <span className="text-[10px] font-medium text-gray-400">
                        {formatVietnamDate(dateKey, { month: '2-digit', year: 'numeric' })}
                      </span>
                    </div>

                    <div>
                      <div className="flex items-center gap-2 flex-wrap mb-1">
                        <Tag color="cyan" className="font-semibold text-xs rounded-md">
                          {item.className}
                        </Tag>
                        <Tag color={SESSION_STATUS_COLORS[item.status]} className="font-bold text-xs rounded-md">
                          {SESSION_STATUS_LABELS[item.status] || item.status}
                        </Tag>
                        {isToday && (
                          <Tag color="magenta" className="font-bold text-xs rounded-md">
                            Hôm nay
                          </Tag>
                        )}
                      </div>

                      <Title level={5} className="!m-0 text-gray-900 font-bold">
                        {item.title}
                      </Title>

                      <div className="flex items-center gap-3 text-xs text-gray-500 mt-2 font-medium">
                        <span className="flex items-center gap-1.5 text-gray-700">
                          <ClockCircleOutlined className="text-teal-500" />
                          {formatVietnamTimeRange(item.startDatetime, item.endDatetime)}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="self-end md:self-center shrink-0 flex items-center gap-2 flex-wrap">
                    {(item.status === 'SCHEDULED' || item.status === 'WAITING' || item.status === 'IN_PROGRESS' || item.status === 'INTERRUPTED') && (() => {
                      const clsStatus = classStatusMap.get(item.classId);
                      const isClassLive = isVerified && (clsStatus === 'OPEN' || clsStatus === 'IN_PROGRESS');
                      const gate = getTeacherRoomGate(item, now);
                      return isClassLive && gate.canEnter ? (
                        <Link to={`/classroom/${item.sessionId}`}>
                          <Button
                            type="primary"
                            className="bg-teal-600 hover:bg-teal-700 text-white rounded-xl font-medium text-xs flex items-center gap-1.5"
                          >
                            <VideoCameraOutlined />
                            <span>{item.status === 'IN_PROGRESS' ? 'Vào lớp (LIVE)' : 'Vào lớp'}</span>
                          </Button>
                        </Link>
                      ) : (
                        <Tooltip
                          title={
                            !isVerified
                              ? lockTooltip
                              : !isClassLive
                              ? "Lớp học cần được Quản trị viên phê duyệt và mở hoạt động trước khi vào phòng học trực tuyến."
                              : gate.expired
                                ? "Buổi học đã quá thời gian giảng dạy nên phòng học đã đóng."
                                : `Phòng học mở ${JOIN_EARLY_MINUTES} phút trước giờ học.`
                          }
                        >
                          <Button
                            type="primary"
                            disabled
                            className="rounded-xl font-medium text-xs flex items-center gap-1.5"
                          >
                            <VideoCameraOutlined />
                            <span>{gate.expired ? 'Đã quá giờ' : item.status === 'IN_PROGRESS' ? 'Vào lớp (LIVE)' : isClassLive && gate.opensAt ? `Mở lúc ${formatOpensAt(gate.opensAt)}` : 'Vào lớp'}</span>
                          </Button>
                        </Tooltip>
                      );
                    })()}

                    <Button
                      icon={<WarningOutlined />}
                      onClick={() => setIncidentTargetSession({ id: item.sessionId, title: item.title })}
                      className="rounded-xl font-medium text-xs text-amber-600 border-amber-200 hover:border-amber-400"
                    >
                      Báo sự cố / Học bù
                    </Button>

                    <Button 
                      type="default" 
                      onClick={() => navigate(`/teacher/classes/${item.classId}/sessions/${item.sessionId}`)}
                      className="rounded-xl font-medium text-xs flex items-center gap-1.5 hover:border-teal-500 hover:text-teal-600"
                    >
                      <span>Chi tiết buổi học</span>
                      <ArrowRightOutlined />
                    </Button>
                  </div>

                </div>
              </Card>
            );
          })}
          </div>
          </section>)}
        </div>
      )}

      {incidentTargetSession && (
        <TeacherIncidentModal
          open={Boolean(incidentTargetSession)}
          sessionId={incidentTargetSession.id}
          sessionTitle={incidentTargetSession.title}
          onClose={() => setIncidentTargetSession(null)}
        />
      )}
    </div>
  );
}
