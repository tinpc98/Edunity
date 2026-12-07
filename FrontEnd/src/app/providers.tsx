import type { ReactNode } from "react";
import { ConfigProvider, Empty } from "antd";
import viVN from "antd/locale/vi_VN";
import { publicThemeConfig } from "../components/layout/publicTheme";

interface ProvidersProps {
  children: ReactNode;
}

export default function Providers({ children }: ProvidersProps) {
  return (
    <ConfigProvider
      locale={viVN}
      renderEmpty={() => (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Chưa có dữ liệu" />
      )}
      theme={publicThemeConfig}
    >
      {children}
    </ConfigProvider>
  );
}