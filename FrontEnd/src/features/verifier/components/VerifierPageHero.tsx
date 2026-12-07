import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { Breadcrumb } from "antd";
import { HomeOutlined } from "@ant-design/icons";
import { ROUTES } from "../../../routes/routePaths";

interface VerifierPageHeroProps {
  icon: ReactNode;
  title: string;
  description?: ReactNode;
  /** Current page label in the breadcrumb (defaults to title). */
  crumb?: string;
  /** Optional middle crumbs between Tổng quan and the current page. */
  parents?: { label: string; to?: string }[];
  /** When true, only shows the root "Tổng quan" item in the breadcrumb. */
  isHome?: boolean;
  extra?: ReactNode;
}

/** Breadcrumb + white hero card matching AdminPageHero styling for the Verifier portal. */
export default function VerifierPageHero({
  icon,
  title,
  description,
  crumb,
  parents = [],
  isHome = false,
  extra,
}: VerifierPageHeroProps) {
  const breadcrumbItems = isHome
    ? [
        {
          title: (
            <span className="inline-flex items-center gap-1.5 font-semibold text-[#0F766E]">
              <HomeOutlined /> Tổng quan
            </span>
          ),
        },
      ]
    : [
        {
          title: (
            <Link to={ROUTES.VERIFIER.HOME} className="inline-flex items-center gap-1.5">
              <HomeOutlined /> Tổng quan
            </Link>
          ),
        },
        ...parents.map((p) => ({
          title: p.to ? <Link to={p.to}>{p.label}</Link> : p.label,
        })),
        {
          title: <span className="font-semibold text-[#0F766E]">{crumb || title}</span>,
        },
      ];

  return (
    <>
      <Breadcrumb className="text-sm" items={breadcrumbItems} />

      <div className="bg-white rounded-2xl border border-[#D6E5E2] p-5 sm:p-6 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-4 min-w-0">
          <div className="w-12 h-12 shrink-0 rounded-xl bg-[#E5F5F1] text-[#0F766E] border border-[#99F6E4]/60 flex items-center justify-center text-xl">
            {icon}
          </div>
          <div className="min-w-0">
            <h1 className="text-xl sm:text-2xl font-bold text-[#163B40] leading-snug m-0">
              {title}
            </h1>
            {description && (
              <div className="text-sm text-[#64748B] leading-relaxed mt-1">
                {description}
              </div>
            )}
          </div>
        </div>
        {extra && <div className="flex flex-wrap items-center gap-2.5 shrink-0">{extra}</div>}
      </div>
    </>
  );
}
