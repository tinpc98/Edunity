import Providers from "./providers";
import Router from "./router";
import { App as AntdApp } from "antd";
import AuthProvider from "../components/auth/AuthProvider";

export default function App() {
  return (
    <Providers>
      <AntdApp>
        <AuthProvider>
          <div className="min-h-screen bg-[#F5FAF9] text-[#163B40] flex flex-col antialiased selection:bg-[#0D9488] selection:text-white">
            <Router />
          </div>
        </AuthProvider>
      </AntdApp>
    </Providers>
  );
}
