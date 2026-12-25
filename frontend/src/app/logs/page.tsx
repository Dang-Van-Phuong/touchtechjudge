"use client";

import React, { useCallback, useEffect, useState } from "react";
import { ScrollText, Search, RefreshCw } from "lucide-react";
import { apiFetch, formatDateTime } from "@/lib/api";
import { useContest } from "@/contexts/ContestContext";
import { useToast } from "@/contexts/ToastContext";
import {
  Button,
  Card,
  EmptyState,
  LoadingState,
  PageHeader,
  inputClass,
} from "@/components/ui/Primitives";

interface LogItem {
  id: string;
  username: string;
  role: string;
  action: string;
  resource_type: string;
  message: string;
  ip_address: string | null;
  severity: "info" | "warning" | "error";
  created_at: string;
}

export default function LogsPage() {
  const { activeContest } = useContest();
  const { notify } = useToast();
  const [items, setItems] = useState<LogItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [severity, setSeverity] = useState("");
  const [scopeAll, setScopeAll] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ limit: "150" });
      if (!scopeAll && activeContest) qs.set("contest_id", activeContest.id);
      if (severity) qs.set("severity", severity);
      if (search.trim()) qs.set("search", search.trim());
      const res = await apiFetch<{ total: number; items: LogItem[] }>(`/api/logs?${qs.toString()}`);
      setItems(res.items);
      setTotal(res.total);
    } catch (err) {
      notify("error", "Không thể tải nhật ký", err instanceof Error ? err.message : "");
    } finally {
      setLoading(false);
    }
  }, [activeContest, severity, search, scopeAll, notify]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Nhật ký hoạt động & Kiểm toán"
        subtitle={`Ghi nhận toàn bộ thao tác chấm bài, thay đổi cấu hình, phân quyền và đăng nhập (${total} bản ghi).`}
        actions={
          <Button variant="secondary" size="sm" onClick={load}>
            <RefreshCw className="h-4 w-4" /> Làm mới
          </Button>
        }
      />

      <Card className="p-4 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="h-4 w-4 text-[#78716C] absolute left-3 top-3" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm theo người dùng, hành động, nội dung..."
            className={`${inputClass} pl-9`}
          />
        </div>
        <select
          value={severity}
          onChange={(e) => setSeverity(e.target.value)}
          className="rounded-[8px] border border-[#DED9CE] bg-white px-3 py-2 text-[14px]"
        >
          <option value="">Tất cả mức độ</option>
          <option value="info">Thông tin (Info)</option>
          <option value="warning">Cảnh báo (Warning)</option>
          <option value="error">Lỗi (Error)</option>
        </select>
        <label className="flex items-center gap-2 text-[14px] cursor-pointer">
          <input
            type="checkbox"
            checked={scopeAll}
            onChange={(e) => setScopeAll(e.target.checked)}
            className="accent-[#9B3F26]"
          />
          Xem toàn hệ thống
        </label>
      </Card>

      {loading ? (
        <LoadingState />
      ) : items.length === 0 ? (
        <EmptyState
          icon={<ScrollText className="h-6 w-6" />}
          title="Chưa có nhật ký phù hợp"
          description="Thử xóa bộ lọc tìm kiếm hoặc thực hiện thao tác trong hệ thống."
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto max-h-[600px]">
            <table className="w-full text-[14px] border-collapse">
              <thead className="sticky top-0 z-10 bg-[#F8F7F2] border-b border-[#DED9CE] text-left text-[#78716C]">
                <tr>
                  <th className="py-3 px-4 font-semibold">Thời gian</th>
                  <th className="py-3 px-3 font-semibold">Người thực hiện</th>
                  <th className="py-3 px-3 font-semibold">Hành động</th>
                  <th className="py-3 px-3 font-semibold">Nội dung chi tiết</th>
                  <th className="py-3 px-3 font-semibold">Mức độ</th>
                  <th className="py-3 px-4 font-semibold">IP</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DED9CE]">
                {items.map((lg) => (
                  <tr key={lg.id} className="hover:bg-[#F8F7F2]/60">
                    <td className="py-2.5 px-4 text-[#78716C] tabular-nums whitespace-nowrap">
                      {formatDateTime(lg.created_at)}
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="font-semibold text-[#292524]">{lg.username}</div>
                      <div className="text-[12px] text-[#78716C]">{lg.role}</div>
                    </td>
                    <td className="py-2.5 px-3 font-mono text-[13px] text-[#9B3F26]">{lg.action}</td>
                    <td className="py-2.5 px-3 text-[#292524]">{lg.message}</td>
                    <td className="py-2.5 px-3">
                      <span
                        className={`rounded-[6px] px-2 py-0.5 text-[12px] font-semibold ${
                          lg.severity === "error"
                            ? "bg-[#FEF2F2] text-[#DC2626]"
                            : lg.severity === "warning"
                            ? "bg-[#FFFBEB] text-[#D97706]"
                            : "bg-[#EFF6FF] text-[#2563EB]"
                        }`}
                      >
                        {lg.severity}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[12.5px] text-[#78716C]">
                      {lg.ip_address || "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}
