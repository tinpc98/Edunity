import { Alert, Button, Card, Space, Tag, Typography } from "antd";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { useAuthStore } from "../../stores/auth.store";
import { getFriendlyErrorMessage } from "../../utils/apiErrorMap";
import { demoKey, demoLabels, demoStatus, demoTime, startDemo } from "./demoMode";

export default function DemoClassCard() {
  const user = useAuthStore((state) => state.user);
  const navigate = useNavigate();
  const { data } = useQuery({
    queryKey: [...demoKey, user?.userId], queryFn: demoStatus, enabled: Boolean(user),
    refetchInterval: 5_000, refetchIntervalInBackground: true,
  });
  const start = useMutation({
    mutationFn: startDemo,
    onSuccess: (lesson) => navigate(`/classroom/${lesson.id}`, { state: { autoDemoStart: true } }),
  });
  if (!data?.enabled || !data.configured) return null;
  const { session, state } = data;
  const ownsCurrent = data.canPrepare || session?.teacherId === user?.userId;
  const teacher = user?.role === "TEACHER";
  return <Card className="rounded-2xl border-teal-100">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <Typography.Title level={4} className="!mt-0 !mb-1">{data.className}</Typography.Title>
        <Space wrap>
          <Tag color={state === "LIVE" ? "success" : "default"}>
            {state === "LIVE" ? "LIVE" : state === "READY" && session?.actualStartAt ? "Tạm gián đoạn" : demoLabels[state]}
          </Tag>
          {session?.actualStartAt && <span>Bắt đầu lúc {demoTime(session.actualStartAt)}</span>}
        </Space>
      </div>
      {teacher && data.canControl && ownsCurrent && <Button type="primary" loading={start.isPending} onClick={() => start.mutate()}>
        {session?.actualStartAt && state !== "COMPLETED" ? "Tiếp tục Demo" : "Bắt đầu Demo ngay"}
      </Button>}
      {!teacher && data.canJoin && state === "LIVE" && session && <Button type="primary"
        onClick={() => navigate(`/classroom/${session.id}`, { state: { autoJoin: true } })}>Tham gia ngay</Button>}
    </div>
    {start.isError && <Alert className="mt-3" type="error" showIcon
      title={getFriendlyErrorMessage(start.error, "Không thể chuẩn bị buổi demo. Hãy thử lại.")} />}
  </Card>;
}
