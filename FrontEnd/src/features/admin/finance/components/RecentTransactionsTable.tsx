import { UnorderedListOutlined, ArrowRightOutlined } from "@ant-design/icons";
import { Link } from "react-router-dom";
import type { RecentFinanceTransaction } from "../../../../types/payment";
import { ROUTES } from "../../../../routes/routePaths";
import AdminStatusBadge from "../../../../components/admin/AdminStatusBadge";

interface RecentTransactionsTableProps {
  transactions?: RecentFinanceTransaction[];
}

export default function RecentTransactionsTable({
  transactions = [],
}: RecentTransactionsTableProps) {
  return (
    <div className="bg-white rounded-2xl border border-[#D6E5E2] p-5 shadow-sm flex flex-col justify-between">
      {/* Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 mb-4">
        <div>
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-xl bg-[#E5F5F1] flex items-center justify-center text-[#0F766E]">
              <UnorderedListOutlined />
            </span>
            <span className="font-bold text-[#163B40] text-sm sm:text-base">
              Giao dịch gần đây
            </span>
          </div>
          <span className="text-xs text-[#64748B] block mt-0.5">
            Nhật ký các bút toán thu chi mới nhất trong sổ giao dịch tài chính
          </span>
        </div>

        <Link
          to={ROUTES.ADMIN.TRANSACTIONS}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#F5FAF9] hover:bg-[#E5F5F1] text-[#0F766E] border border-[#D6E5E2] text-xs font-bold transition-all"
        >
          <span>Xem tất cả giao dịch</span>
          <ArrowRightOutlined className="text-[10px]" />
        </Link>
      </div>

      {/* Table */}
      {transactions.length === 0 ? (
        <div className="py-12 text-center text-xs text-[#64748B] bg-[#F5FAF9] rounded-xl border border-dashed border-[#D6E5E2]">
          Chưa có giao dịch phát sinh trong kỳ này
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-[#F5FAF9] border-y border-[#D6E5E2] text-[#163B40] font-semibold">
                <th className="py-2.5 px-3 whitespace-nowrap">Mã GD</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Loại giao dịch</th>
                <th className="py-2.5 px-3">Đối tượng</th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">Số tiền</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Thời gian</th>
                <th className="py-2.5 px-3 text-center whitespace-nowrap">Trạng thái</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E6F0EE]">
              {transactions.map((tx) => {
                const badgeType =
                  tx.statusType === "success"
                    ? "success"
                    : tx.statusType === "warning"
                    ? "warning"
                    : tx.statusType === "error"
                    ? "error"
                    : "neutral";
                return (
                  <tr
                    key={tx.id}
                    className="hover:bg-[#F5FAF9]/70 transition-colors font-medium text-[#163B40]"
                  >
                    <td className="py-3 px-3 text-xs font-bold text-[#0F766E] tabular-nums whitespace-nowrap">
                      {tx.code}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <span className="px-2 py-0.5 rounded-lg bg-[#F5FAF9] border border-[#D6E5E2] font-semibold text-[11px] text-[#163B40]">
                        {tx.type}
                      </span>
                    </td>
                    <td className="py-3 px-3 text-[#64748B] truncate max-w-[160px]">
                      {tx.actorName || "—"}
                    </td>
                    <td
                      className={`py-3 px-3 text-right tabular-nums font-bold text-xs whitespace-nowrap ${
                        tx.isCredit ? "text-[#0F766E]" : "text-[#BE123C]"
                      }`}
                    >
                      {tx.formattedAmount}
                    </td>
                    <td className="py-3 px-3 text-[#64748B] text-xs whitespace-nowrap">
                      {tx.formattedDate}
                    </td>
                    <td className="py-3 px-3 text-center whitespace-nowrap">
                      <AdminStatusBadge label={tx.status} type={badgeType} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
