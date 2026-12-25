"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Download,
  RefreshCw,
  Clock,
  Cpu,
  History,
  Eye,
  EyeOff,
  ServerCrash,
  FileCode2,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import { apiDownload, apiFetch, formatDateTime } from "@/lib/api";
import type { SubmissionDetail } from "@/lib/types";
import { LANG_LABELS } from "@/lib/verdicts";
import { useAuth } from "@/contexts/AuthContext";
import { useToast } from "@/contexts/ToastContext";
import { Button, Drawer, LoadingState, VerdictBadge } from "@/components/ui/Primitives";
import { CodeViewer } from "@/components/ui/CodeViewer";

export function SubmissionDetailDrawer({
  submissionId,
  onClose,
  onRejudged,
}: {
  submissionId: string | null;
  onClose: () => void;
  onRejudged?: () => void;
}) {
  const { hasRole } = useAuth();
  const { notify } = useToast();
  const [detail, setDetail] = useState<SubmissionDetail | null>(null);
  const [selectedRunId, setSelectedRunId] = useState<string>("");
  const [loading, setLoading] = useState(false);
  const [rejudging, setRejudging] = useState(false);
  const [expandedTestId, setExpandedTestId] = useState<string | null>(null);
  const [tab, setTab] = useState<"tests" | "code" | "compile">("tests");

  const loadDetail = useCallback(async (sid: string, runId?: string) => {
    setLoading(true);
    try {
      const qs = runId ? `?run_id=${encodeURIComponent(runId)}` : "";
      const data = await apiFetch<SubmissionDetail>(`/api/submissions/${sid}/detail${qs}`);
      setDetail(data);
      setSelectedRunId(data.active_run_id || "");
    } catch (err) {
      notify("error", "Không thể tải chi tiết bài làm", err instanceof Error ? err.message : "");
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    if (submissionId) {
      setExpandedTestId(null);
      setTab("tests");
      loadDetail(submissionId);
    } else {
      setDetail(null);
    }
  }, [submissionId, loadDetail]);

  const handleRejudge = async () => {
    if (!detail) return;
    setRejudging(true);
    try {
      await apiFetch("/api/judging/trigger", {
        method: "POST",
        body: JSON.stringify({
          contest_id: detail.submission.contest_id,
          mode: "submissions",
          submission_ids: [detail.submission.id],
          reason: "manual_single",
        }),
      });
      notify("success", "Đã đưa bài nộp vào hàng đợi chấm lại");
      setTimeout(() => {
        loadDetail(detail.submission.id);
        onRejudged?.();
      }, 1500);
    } catch (err) {
      notify("error", "Không thể chấm lại", err instanceof Error ? err.message : "");
    } finally {
      setRejudging(false);
    }
  };

  const activeRun = detail?.runs.find((r) => r.id === selectedRunId) || detail?.runs[0] || null;

  return (
    <Drawer
      open={Boolean(submissionId)}
      onClose={onClose}
      widthClass="max-w-4xl"
      title={
        detail
          ? `${detail.submission.sbd} · ${detail.submission.problem_code} (${detail.submission.original_filename})`
          : "Chi tiết kết quả chấm"
      }
      subtitle={
        detail
          ? `${detail.submission.contestant_name} · ${LANG_LABELS[detail.submission.language_code] || detail.submission.language_code} · Nộp lúc ${formatDateTime(detail.submission.submitted_at)}`
          : undefined
      }
    >
      {loading && !detail ? (
        <LoadingState message="Đang tải chi tiết bài nộp và kết quả từng test..." />
      ) : !detail ? null : (
        <div className="space-y-5">
          {/* Summary header strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="rounded-[10px] border border-[#DED9CE] bg-[#F8F7F2] p-3">
              <div className="text-[12.5px] text-[#78716C]">Trạng thái</div>
              <div className="mt-1.5">
                <VerdictBadge verdict={activeRun?.verdict || detail.submission.status} />
              </div>
            </div>
            <div className="rounded-[10px] border border-[#DED9CE] bg-[#F8F7F2] p-3">
              <div className="text-[12.5px] text-[#78716C]">Điểm đạt được</div>
              <div className="mt-1 text-[20px] font-bold text-[#9B3F26] tabular-nums">
                {(activeRun?.score ?? detail.submission.score).toFixed(2)}
                <span className="text-[14px] font-normal text-[#78716C]">
                  {" "}/ {detail.submission.max_score}
                </span>
              </div>
            </div>
            <div className="rounded-[10px] border border-[#DED9CE] bg-[#F8F7F2] p-3">
              <div className="text-[12.5px] text-[#78716C]">Số test đúng</div>
              <div className="mt-1 text-[20px] font-bold text-[#292524] tabular-nums">
                {activeRun?.passed_tests ?? detail.submission.passed_tests} / {activeRun?.total_tests ?? detail.submission.total_tests}
              </div>
            </div>
            <div className="rounded-[10px] border border-[#DED9CE] bg-[#F8F7F2] p-3">
              <div className="text-[12.5px] text-[#78716C]">Thời gian / RAM max</div>
              <div className="mt-1 text-[14.5px] font-semibold text-[#292524] tabular-nums flex flex-col">
                <span className="inline-flex items-center gap-1"><Clock className="h-3.5 w-3.5 text-[#78716C]" /> {activeRun?.max_time_ms ?? detail.submission.max_time_ms} ms</span>
                <span className="inline-flex items-center gap-1"><Cpu className="h-3.5 w-3.5 text-[#78716C]" /> {((activeRun?.max_memory_kb ?? detail.submission.max_memory_kb) / 1024).toFixed(1)} MB</span>
              </div>
            </div>
          </div>

          {/* System error banner (distinct from contestant error) */}
          {activeRun?.system_error && (
            <div className="rounded-[10px] border border-[#9B3F26]/40 bg-[#F3E5DD] p-3.5 flex items-start gap-3">
              <ServerCrash className="h-5 w-5 text-[#9B3F26] shrink-0 mt-0.5" />
              <div className="text-[14px]">
                <p className="font-semibold text-[#9B3F26]">Lỗi hệ thống chấm (Internal Error — không phải lỗi thí sinh)</p>
                <pre className="mt-1 text-[13px] text-[#292524] whitespace-pre-wrap font-mono">{activeRun.system_error}</pre>
              </div>
            </div>
          )}

          {/* Action bar & Run History */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DED9CE] pb-3">
            <div className="flex items-center gap-1 bg-[#F8F7F2] p-1 rounded-[8px] border border-[#DED9CE]">
              {[
                { key: "tests", label: `Chi tiết test (${detail.test_results.length})` },
                { key: "code", label: "Mã nguồn" },
                { key: "compile", label: "Biên dịch" },
              ].map((t) => (
                <button
                  key={t.key}
                  onClick={() => setTab(t.key as "tests" | "code" | "compile")}
                  className={`px-3 py-1.5 rounded-[6px] text-[14px] font-medium cursor-pointer transition-colors ${
                    tab === t.key
                      ? "bg-[#F3E5DD] text-[#9B3F26]"
                      : "text-[#78716C] hover:text-[#292524]"
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {detail.runs.length > 0 && (
                <div className="inline-flex items-center gap-1.5 text-[13.5px]">
                  <History className="h-4 w-4 text-[#78716C]" />
                  <select
                    value={selectedRunId}
                    onChange={(e) => {
                      setSelectedRunId(e.target.value);
                      loadDetail(detail.submission.id, e.target.value);
                    }}
                    className="rounded-[8px] border border-[#DED9CE] bg-white px-2.5 py-1.5 text-[13.5px]"
                  >
                    {detail.runs.map((r) => (
                      <option key={r.id} value={r.id}>
                        Lần chấm #{r.run_number} · {r.verdict} ({r.score}đ)
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <Button
                variant="secondary"
                size="sm"
                onClick={() =>
                  apiDownload(
                    `/api/submissions/${detail.submission.id}/download`,
                    detail.submission.original_filename
                  )
                }
              >
                <Download className="h-4 w-4" /> Tải bài
              </Button>
              {hasRole("teacher") && (
                <Button size="sm" loading={rejudging} onClick={handleRejudge}>
                  <RefreshCw className="h-4 w-4" /> Chấm lại
                </Button>
              )}
            </div>
          </div>

          {/* Tab 1: Per-test table + IO diff */}
          {tab === "tests" && (
            <div className="rounded-[10px] border border-[#DED9CE] overflow-hidden">
              {detail.test_results.length === 0 ? (
                <div className="p-8 text-center text-[#78716C] text-[14.5px]">
                  Chưa có kết quả chi tiết từng test (bài đang chờ chấm hoặc lỗi biên dịch).
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-[14px] border-collapse">
                    <thead>
                      <tr className="bg-[#F8F7F2] border-b border-[#DED9CE] text-left text-[#78716C]">
                        <th className="py-2.5 px-3 font-semibold">Tên test</th>
                        <th className="py-2.5 px-3 font-semibold">Trạng thái</th>
                        <th className="py-2.5 px-3 font-semibold text-right">Điểm</th>
                        <th className="py-2.5 px-3 font-semibold text-right">Thời gian</th>
                        <th className="py-2.5 px-3 font-semibold text-right">Bộ nhớ</th>
                        <th className="py-2.5 px-3 font-semibold">Thông báo / Đối chiếu</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#DED9CE]">
                      {detail.test_results.map((tr) => {
                        const isExp = expandedTestId === tr.id;
                        return (
                          <React.Fragment key={tr.id}>
                            <tr className="hover:bg-[#F8F7F2]/60">
                              <td className="py-2.5 px-3 font-mono font-medium text-[#292524]">
                                {tr.test_name}
                                {tr.is_hidden && (
                                  <span className="ml-1.5 text-[11px] text-[#78716C]">(ẩn)</span>
                                )}
                              </td>
                              <td className="py-2.5 px-3">
                                <VerdictBadge verdict={tr.verdict} compact />
                              </td>
                              <td className="py-2.5 px-3 text-right tabular-nums font-medium">
                                {tr.score.toFixed(2)} / {tr.max_score.toFixed(2)}
                              </td>
                              <td className="py-2.5 px-3 text-right tabular-nums text-[#78716C]">
                                {tr.time_ms} ms
                              </td>
                              <td className="py-2.5 px-3 text-right tabular-nums text-[#78716C]">
                                {(tr.memory_kb / 1024).toFixed(1)} MB
                              </td>
                              <td className="py-2.5 px-3">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-[#292524] truncate max-w-[260px]" title={tr.checker_message}>
                                    {tr.checker_message || "—"}
                                  </span>
                                  {tr.can_view_io ? (
                                    <button
                                      onClick={() => setExpandedTestId(isExp ? null : tr.id)}
                                      className="inline-flex items-center gap-1 text-[13px] font-medium text-[#9B3F26] hover:underline cursor-pointer shrink-0"
                                    >
                                      <Eye className="h-3.5 w-3.5" />
                                      IO
                                      {isExp ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                                    </button>
                                  ) : (
                                    <span className="inline-flex items-center gap-1 text-[12.5px] text-[#78716C]">
                                      <EyeOff className="h-3.5 w-3.5" /> Đã ẩn
                                    </span>
                                  )}
                                </div>
                              </td>
                            </tr>
                            {isExp && tr.can_view_io && (
                              <tr className="bg-[#F8F7F2]/70">
                                <td colSpan={6} className="p-3.5">
                                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                                    <div>
                                      <div className="text-[12.5px] font-semibold text-[#78716C] mb-1">Input</div>
                                      <pre className="rounded-[8px] border border-[#DED9CE] bg-white p-2.5 text-[12.5px] font-mono max-h-44 overflow-auto whitespace-pre-wrap">
                                        {tr.input_preview || "(trống)"}
                                      </pre>
                                    </div>
                                    <div>
                                      <div className="text-[12.5px] font-semibold text-[#16A34A] mb-1">Expected Output</div>
                                      <pre className="rounded-[8px] border border-[#DED9CE] bg-white p-2.5 text-[12.5px] font-mono max-h-44 overflow-auto whitespace-pre-wrap">
                                        {tr.expected_output_preview || "(trống)"}
                                      </pre>
                                    </div>
                                    <div>
                                      <div className="text-[12.5px] font-semibold text-[#9B3F26] mb-1">Actual Output</div>
                                      <pre className="rounded-[8px] border border-[#DED9CE] bg-white p-2.5 text-[12.5px] font-mono max-h-44 overflow-auto whitespace-pre-wrap">
                                        {tr.actual_output_preview || "(trống)"}
                                      </pre>
                                    </div>
                                  </div>
                                  {tr.stderr_preview && (
                                    <div className="mt-2.5">
                                      <div className="text-[12.5px] font-semibold text-[#DC2626] mb-1">Stderr</div>
                                      <pre className="rounded-[8px] border border-[#DC2626]/30 bg-white p-2.5 text-[12.5px] font-mono max-h-32 overflow-auto whitespace-pre-wrap">
                                        {tr.stderr_preview}
                                      </pre>
                                    </div>
                                  )}
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* Tab 2: Source code */}
          {tab === "code" && (
            <CodeViewer
              code={detail.submission.source_code || "// Không có nội dung mã nguồn"}
              filename={detail.submission.original_filename}
              language={detail.submission.language_code}
            />
          )}

          {/* Tab 3: Compile log */}
          {tab === "compile" && (
            <div className="rounded-[10px] border border-[#DED9CE] bg-white p-4">
              <div className="flex items-center gap-2 font-semibold text-[#292524] mb-2">
                <FileCode2 className="h-4 w-4 text-[#9B3F26]" />
                Nhật ký biên dịch ({activeRun?.compile_status || "chưa biên dịch"})
              </div>
              <pre className="rounded-[8px] bg-[#1e1b18] text-[#f5f3ef] p-3.5 font-mono text-[13px] whitespace-pre-wrap max-h-80 overflow-auto">
                {activeRun?.compile_output || "Không có thông báo từ trình biên dịch."}
              </pre>
            </div>
          )}
        </div>
      )}
    </Drawer>
  );
}
