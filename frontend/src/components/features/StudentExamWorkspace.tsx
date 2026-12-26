"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  BookOpen,
  Clock,
  Cpu,
  FileText,
  Send,
  Upload,
  CheckCircle2,
  Eye,
  RotateCcw,
  Code2,
  Loader2,
} from "lucide-react";
import { API_BASE, apiDownload, apiFetch, formatDateTime, getStoredToken } from "@/lib/api";
import type { Problem, SubmissionItem } from "@/lib/types";
import { CHECKER_LABELS, LANG_LABELS } from "@/lib/verdicts";
import { useContest } from "@/contexts/ContestContext";
import { useAuth } from "@/contexts/AuthContext";
import { useToast } from "@/contexts/ToastContext";
import {
  Button,
  Card,
  EmptyState,
  LoadingState,
  VerdictBadge,
  inputClass,
} from "@/components/ui/Primitives";
import { MathMarkdown } from "@/components/ui/MathMarkdown";
import { SubmissionDetailDrawer } from "@/components/features/SubmissionDetailDrawer";
import { PdfPreviewDrawer } from "@/components/features/PdfPreviewDrawer";

function getStarterCode(lang: string, p: Problem): string {
  const isFile = p.io_mode === "file";
  const inp = p.input_filename || `${p.code}.INP`;
  const out = p.output_filename || `${p.code}.OUT`;

  if (lang === "cpp") {
    return `#include <bits/stdc++.h>
using namespace std;

int main() {
    ios::sync_with_stdio(false);
    cin.tie(nullptr);
${isFile ? `    freopen("${inp}", "r", stdin);\n    freopen("${out}", "w", stdout);\n` : ""}    // Viết lời giải bài ${p.code} tại đây
    
    return 0;
}
`;
  }
  if (lang === "c") {
    return `#include <stdio.h>

int main() {
${isFile ? `    freopen("${inp}", "r", stdin);\n    freopen("${out}", "w", stdout);\n` : ""}    // Viết lời giải bài ${p.code} tại đây
    
    return 0;
}
`;
  }
  if (lang === "python3") {
    if (isFile) {
      return `import sys
sys.stdin = open("${inp}", "r", encoding="utf-8")
sys.stdout = open("${out}", "w", encoding="utf-8")

# Viết lời giải bài ${p.code} tại đây
`;
    }
    return `import sys

# Viết lời giải bài ${p.code} tại đây
data = sys.stdin.read().split()
`;
  }
  if (lang === "pascal") {
    return `program ${p.code};
${isFile ? `var\n  f1, f2: text;\n` : ""}begin
${isFile ? `  assign(f1, '${inp}'); reset(f1);\n  assign(f2, '${out}'); rewrite(f2);\n` : ""}  { Viết lời giải bài ${p.code} tại đây }
${isFile ? `  close(f1);\n  close(f2);\n` : ""}end.
`;
  }
  if (lang === "java") {
    return `import java.io.*;
import java.util.*;

public class Main {
    public static void main(String[] args) throws Exception {
        // Viết lời giải bài ${p.code} tại đây
    }
}
`;
  }
  return "";
}

export function StudentExamWorkspace() {
  const { activeContest } = useContest();
  const { user } = useAuth();
  const { notify } = useToast();

  const [problems, setProblems] = useState<Problem[]>([]);
  const [selectedId, setSelectedId] = useState<string>("");
  const [submissions, setSubmissions] = useState<SubmissionItem[]>([]);
  const [loading, setLoading] = useState(true);

  const [language, setLanguage] = useState<string>("cpp");
  const [codeByProblem, setCodeByProblem] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [detailSubId, setDetailSubId] = useState<string | null>(null);
  const [pdfPreviewOpen, setPdfPreviewOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const loadData = useCallback(async () => {
    if (!activeContest) {
      setProblems([]);
      setSubmissions([]);
      setLoading(false);
      return;
    }
    try {
      const [pList, sList] = await Promise.all([
        apiFetch<Problem[]>(`/api/contests/${activeContest.id}/problems`),
        apiFetch<SubmissionItem[]>(`/api/submissions?contest_id=${activeContest.id}`),
      ]);
      setProblems(pList);
      setSubmissions(sList);
      if (pList.length > 0) {
        setSelectedId((prev) => (pList.some((p) => p.id === prev) ? prev : pList[0].id));
      } else {
        setSelectedId("");
      }
    } catch (err) {
      notify("error", "Không thể tải đề thi", err instanceof Error ? err.message : "");
    } finally {
      setLoading(false);
    }
  }, [activeContest, notify]);

  useEffect(() => {
    setLoading(true);
    loadData();
  }, [loadData]);

  // Listen for live grading completion via SSE
  useEffect(() => {
    const token = getStoredToken();
    if (!token || !activeContest) return;
    const es = new EventSource(
      `${API_BASE}/api/judging/stream?token=${encodeURIComponent(token)}&contest_id=${activeContest.id}`
    );
    const refresh = () => loadData();
    es.addEventListener("judge_completed", refresh);
    es.addEventListener("judge_started", refresh);
    return () => es.close();
  }, [activeContest, loadData]);

  const currentProblem = problems.find((p) => p.id === selectedId) || problems[0] || null;
  const allowedLangs =
    currentProblem?.allowed_languages?.length
      ? currentProblem.allowed_languages
      : activeContest?.allowed_languages?.length
      ? activeContest.allowed_languages
      : ["cpp", "c", "python3", "pascal", "java"];

  useEffect(() => {
    if (currentProblem && !allowedLangs.includes(language)) {
      setLanguage(allowedLangs[0] || "cpp");
    }
  }, [currentProblem, allowedLangs, language]);

  const draftKey = currentProblem ? `${currentProblem.id}:${language}` : "";
  const currentCode =
    draftKey && codeByProblem[draftKey] !== undefined
      ? codeByProblem[draftKey]
      : currentProblem
      ? getStarterCode(language, currentProblem)
      : "";

  const setCurrentCode = (val: string) => {
    if (!draftKey) return;
    setCodeByProblem((prev) => ({ ...prev, [draftKey]: val }));
  };

  const handleSubmit = async () => {
    if (!activeContest || !currentProblem) return;
    if (!currentCode.trim()) {
      notify("warning", "Vui lòng nhập mã nguồn trước khi nộp bài.");
      return;
    }
    setSubmitting(true);
    try {
      await apiFetch("/api/submissions/online", {
        method: "POST",
        body: JSON.stringify({
          contest_id: activeContest.id,
          problem_id: currentProblem.id,
          language_code: language,
          source_code: currentCode,
          auto_judge: true,
        }),
      });
      notify(
        "success",
        `Đã nộp bài ${currentProblem.code}!`,
        "Hệ thống đang tự động biên dịch và chấm điểm trong Sandbox."
      );
      setTimeout(loadData, 600);
    } catch (err) {
      notify("error", "Nộp bài thất bại", err instanceof Error ? err.message : "");
    } finally {
      setSubmitting(false);
    }
  };

  const handleLoadFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setCurrentCode(reader.result);
        notify("info", `Đã nạp mã nguồn từ tệp ${file.name}`);
      }
    };
    reader.readAsText(file);
  };

  if (!activeContest) {
    return (
      <EmptyState
        icon={<BookOpen className="h-6 w-6" />}
        title="Chưa chọn kỳ thi"
        description="Vui lòng chọn một kỳ thi ở thanh trên cùng để bắt đầu làm bài."
      />
    );
  }

  if (loading) {
    return <LoadingState message="Đang tải danh sách câu hỏi trong kỳ thi..." />;
  }

  if (problems.length === 0) {
    return (
      <EmptyState
        icon={<BookOpen className="h-6 w-6" />}
        title="Kỳ thi chưa có câu hỏi nào"
        description="Giáo viên chưa công bố đề bài cho kỳ thi này."
      />
    );
  }

  const problemSubs = submissions.filter((s) => s.problem_id === currentProblem?.id);
  const lineCount = currentCode.split("\n").length;

  return (
    <div className="space-y-5">
      {/* Step 1: Problem Selector Strip (Các câu trong kỳ thi) */}
      <Card className="p-4">
        <div className="flex items-center justify-between gap-2 mb-3">
          <div className="text-[14px] font-semibold text-[#78716C]">
            Danh sách câu hỏi trong kỳ thi ({problems.length} câu):
          </div>
          {activeContest.is_locked && (
            <span className="rounded-[6px] bg-[#FEF2F2] text-[#DC2626] px-2.5 py-0.5 text-[12.5px] font-semibold">
              Kỳ thi đã khóa nộp bài
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          {problems.map((p, idx) => {
            const active = p.id === currentProblem?.id;
            const mySubs = submissions.filter((s) => s.problem_id === p.id);
            const best = mySubs.reduce<SubmissionItem | null>(
              (acc, s) => (!acc || s.score > acc.score ? s : acc),
              null
            );
            return (
              <button
                key={p.id}
                onClick={() => setSelectedId(p.id)}
                className={`text-left rounded-[10px] border p-3 transition-colors cursor-pointer ${
                  active
                    ? "border-[#9B3F26] bg-[#F3E5DD] text-[#292524]"
                    : "border-[#DED9CE] bg-[#F8F7F2]/60 hover:bg-[#F8F7F2] text-[#292524]"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`font-mono text-[12.5px] font-bold px-2 py-0.5 rounded-[6px] ${
                      active ? "bg-[#9B3F26] text-white" : "bg-white text-[#9B3F26] border border-[#DED9CE]"
                    }`}
                  >
                    Câu {idx + 1} · {p.code}
                  </span>
                  <span className="text-[12.5px] font-semibold tabular-nums text-[#78716C]">
                    {p.max_score}đ
                  </span>
                </div>
                <div className="font-semibold text-[14.5px] mt-1.5 truncate">{p.title}</div>
                <div className="mt-1.5 flex items-center justify-between text-[12px]">
                  <span className="text-[#78716C] tabular-nums">
                    {p.time_limit_ms}ms · {p.memory_limit_mb}MB
                  </span>
                  {best ? (
                    <span
                      className={`font-bold tabular-nums ${
                        best.status === "AC"
                          ? "text-[#16A34A]"
                          : best.score > 0
                          ? "text-[#D97706]"
                          : "text-[#DC2626]"
                      }`}
                    >
                      {best.score.toFixed(2)}/{p.max_score}
                    </span>
                  ) : (
                    <span className="text-[#78716C]">Chưa nộp</span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </Card>

      {/* Step 2: Problem Statement Card */}
      {currentProblem && (
        <Card className="p-6 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#DED9CE] pb-4">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-[13.5px] font-bold rounded-[6px] bg-[#F3E5DD] text-[#9B3F26] px-2.5 py-0.5">
                  {currentProblem.code}
                </span>
                <h2 className="text-[22px] font-bold text-[#292524]">{currentProblem.title}</h2>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-4 text-[13.5px] text-[#78716C]">
                <span className="inline-flex items-center gap-1 tabular-nums">
                  <Clock className="h-4 w-4 text-[#9B3F26]" /> Giới hạn thời gian:{" "}
                  <strong className="text-[#292524]">{currentProblem.time_limit_ms} ms</strong>
                </span>
                <span className="inline-flex items-center gap-1 tabular-nums">
                  <Cpu className="h-4 w-4 text-[#9B3F26]" /> Bộ nhớ:{" "}
                  <strong className="text-[#292524]">{currentProblem.memory_limit_mb} MB</strong>
                </span>
                <span>
                  I/O:{" "}
                  <strong className="text-[#292524] font-mono">
                    {currentProblem.io_mode === "file"
                      ? `${currentProblem.input_filename || `${currentProblem.code}.INP`} / ${currentProblem.output_filename || `${currentProblem.code}.OUT`}`
                      : "Standard Input / Output"}
                  </strong>
                </span>
                <span>
                  Trình chấm:{" "}
                  <strong className="text-[#292524]">
                    {CHECKER_LABELS[currentProblem.checker_type] || currentProblem.checker_type}
                  </strong>
                </span>
              </div>
            </div>

            {currentProblem.pdf_path && (
              <div className="flex items-center gap-2">
                <Button
                  variant="soft"
                  size="sm"
                  onClick={() => setPdfPreviewOpen(true)}
                >
                  <FileText className="h-4 w-4" /> Xem đề PDF
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() =>
                    apiDownload(
                      `/api/contests/${activeContest.id}/problems/${currentProblem.id}/pdf`,
                      `${currentProblem.code}.pdf`
                    )
                  }
                >
                  Tải PDF
                </Button>
              </div>
            )}
          </div>

          <div className="space-y-4">
            {currentProblem.statement_md && (
              <div>
                <h3 className="text-[16px] font-bold text-[#9B3F26] mb-1.5">Đề bài</h3>
                <MathMarkdown content={currentProblem.statement_md} />
              </div>
            )}
            {currentProblem.input_desc && (
              <div>
                <h3 className="text-[16px] font-bold text-[#9B3F26] mb-1.5">Dữ liệu vào</h3>
                <MathMarkdown content={currentProblem.input_desc} />
              </div>
            )}
            {currentProblem.output_desc && (
              <div>
                <h3 className="text-[16px] font-bold text-[#9B3F26] mb-1.5">Dữ liệu ra</h3>
                <MathMarkdown content={currentProblem.output_desc} />
              </div>
            )}
            {currentProblem.constraints_md && (
              <div>
                <h3 className="text-[16px] font-bold text-[#9B3F26] mb-1.5">Ràng buộc & Phân bổ điểm</h3>
                <MathMarkdown content={currentProblem.constraints_md} />
              </div>
            )}
            {currentProblem.sample_io?.length > 0 && (
              <div>
                <h3 className="text-[16px] font-bold text-[#9B3F26] mb-2">Ví dụ minh họa</h3>
                {currentProblem.sample_io.map((s, idx) => (
                  <div key={idx} className="grid grid-cols-1 md:grid-cols-2 gap-3 mb-2">
                    <div>
                      <div className="text-[13px] font-semibold text-[#78716C] mb-1">
                        Input ví dụ #{idx + 1}
                      </div>
                      <pre className="rounded-[8px] border border-[#DED9CE] bg-[#F8F7F2] p-3 font-mono text-[13.5px] whitespace-pre-wrap">
                        {s.input}
                      </pre>
                    </div>
                    <div>
                      <div className="text-[13px] font-semibold text-[#78716C] mb-1">
                        Output ví dụ #{idx + 1}
                      </div>
                      <pre className="rounded-[8px] border border-[#DED9CE] bg-[#F8F7F2] p-3 font-mono text-[13.5px] whitespace-pre-wrap">
                        {s.output}
                      </pre>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </Card>
      )}

      {/* Step 3: Inline Direct Code Editor (Bên dưới đề bài) */}
      {currentProblem && (
        <Card className="overflow-hidden">
          <div className="px-5 py-3.5 bg-[#F8F7F2] border-b border-[#DED9CE] flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Code2 className="h-5 w-5 text-[#9B3F26]" />
              <h3 className="text-[16.5px] font-bold text-[#292524]">
                Trình soạn thảo mã nguồn — {currentProblem.code}
              </h3>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
                className="rounded-[8px] border border-[#DED9CE] bg-white px-3 py-1.5 text-[14px] font-medium text-[#292524]"
                aria-label="Chọn ngôn ngữ lập trình"
              >
                {allowedLangs.map((code) => (
                  <option key={code} value={code}>
                    {LANG_LABELS[code] || code}
                  </option>
                ))}
              </select>

              <input
                ref={fileInputRef}
                type="file"
                accept=".cpp,.cc,.c,.py,.pas,.pp,.java,.txt"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleLoadFile(f);
                  e.target.value = "";
                }}
              />
              <Button
                variant="secondary"
                size="sm"
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload className="h-4 w-4" /> Mở tệp code
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setCurrentCode(getStarterCode(language, currentProblem))}
                title="Khôi phục khung code mẫu"
              >
                <RotateCcw className="h-4 w-4" /> Code mẫu
              </Button>
            </div>
          </div>

          {/* Code Editor Surface */}
          <div className="bg-[#1e1b18] text-[#f5f3ef] flex font-mono text-[14px] leading-6">
            <div
              aria-hidden="true"
              className="select-none py-4 px-3 text-right text-[#78716C] bg-[#292524]/60 border-r border-[#3f3a36] tabular-nums min-w-[48px]"
            >
              {Array.from({ length: Math.max(16, lineCount) }, (_, i) => (
                <div key={i}>{i + 1}</div>
              ))}
            </div>
            <textarea
              value={currentCode}
              onChange={(e) => setCurrentCode(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Tab") {
                  e.preventDefault();
                  const target = e.currentTarget;
                  const start = target.selectionStart;
                  const end = target.selectionEnd;
                  const next = currentCode.slice(0, start) + "    " + currentCode.slice(end);
                  setCurrentCode(next);
                  requestAnimationFrame(() => {
                    target.selectionStart = target.selectionEnd = start + 4;
                  });
                }
              }}
              spellCheck={false}
              rows={Math.max(16, Math.min(28, lineCount + 2))}
              className="w-full bg-transparent text-[#f5f3ef] p-4 focus:outline-none resize-y whitespace-pre overflow-x-auto"
              placeholder="// Gõ mã nguồn lời giải của bạn tại đây..."
            />
          </div>

          <div className="px-5 py-3.5 bg-[#F8F7F2] border-t border-[#DED9CE] flex flex-wrap items-center justify-between gap-3">
            <div className="text-[13.5px] text-[#78716C]">
              {user?.role === "contestant"
                ? `Thí sinh: ${user.full_name} (${user.contestant_sbd || user.username})`
                : "Chế độ xem thử thí sinh (nếu nộp bài sẽ lưu dưới tài khoản thí sinh liên kết)."}
            </div>
            <Button
              loading={submitting}
              disabled={activeContest.is_locked}
              onClick={handleSubmit}
              size="lg"
            >
              <Send className="h-4 w-4" />
              Nộp bài & Chấm ngay
            </Button>
          </div>
        </Card>
      )}

      {/* Step 4: Live Submission History for this Problem */}
      {currentProblem && (
        <Card className="overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#DED9CE] flex items-center justify-between">
            <h3 className="text-[16px] font-bold text-[#292524] flex items-center gap-2">
              <CheckCircle2 className="h-4.5 w-4.5 text-[#9B3F26]" />
              Lịch sử nộp bài câu {currentProblem.code} ({problemSubs.length})
            </h3>
          </div>
          {problemSubs.length === 0 ? (
            <div className="p-6 text-center text-[14.5px] text-[#78716C]">
              Bạn chưa nộp bài nào cho câu {currentProblem.code}. Hãy gõ code ở trên và bấm <strong>Nộp bài & Chấm ngay</strong>.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-[14px] border-collapse">
                <thead className="bg-[#F8F7F2] border-b border-[#DED9CE] text-left text-[#78716C]">
                  <tr>
                    <th className="py-2.5 px-4 font-semibold">Thời gian nộp</th>
                    <th className="py-2.5 px-3 font-semibold">Ngôn ngữ</th>
                    <th className="py-2.5 px-3 font-semibold">Kết quả</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Điểm</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Test đạt</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Thời gian chạy</th>
                    <th className="py-2.5 px-4 font-semibold text-right">Chi tiết</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DED9CE]">
                  {problemSubs.map((s) => (
                    <tr key={s.id} className="hover:bg-[#F8F7F2]/60">
                      <td className="py-2.5 px-4 text-[#78716C] tabular-nums">
                        {formatDateTime(s.submitted_at)}
                      </td>
                      <td className="py-2.5 px-3 font-medium">
                        {LANG_LABELS[s.language_code] || s.language_code}
                      </td>
                      <td className="py-2.5 px-3">
                        {s.status === "Pending" || s.status === "Judging" ? (
                          <span className="inline-flex items-center gap-1.5 text-[#2563EB] font-semibold text-[13px]">
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            {s.status === "Judging" ? "Đang chấm..." : "Đang chờ chấm..."}
                          </span>
                        ) : (
                          <VerdictBadge verdict={s.status} compact />
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right font-bold text-[#9B3F26] tabular-nums">
                        {s.score.toFixed(2)} / {s.max_score}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums">
                        {s.passed_tests}/{s.total_tests}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-[#78716C]">
                        {s.max_time_ms} ms
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <Button variant="soft" size="sm" onClick={() => setDetailSubId(s.id)}>
                          <Eye className="h-3.5 w-3.5" /> Xem
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      <SubmissionDetailDrawer
        submissionId={detailSubId}
        onClose={() => setDetailSubId(null)}
        onRejudged={loadData}
      />

      {currentProblem && (
        <PdfPreviewDrawer
          open={pdfPreviewOpen}
          onClose={() => setPdfPreviewOpen(false)}
          title={`${currentProblem.code} — ${currentProblem.title}`}
          contestId={activeContest.id}
          problemId={currentProblem.id}
          problemCode={currentProblem.code}
        />
      )}
    </div>
  );
}
