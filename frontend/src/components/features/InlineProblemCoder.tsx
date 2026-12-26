"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  Code2,
  Download,
  FlaskConical,
  PenTool,
  Play,
  RotateCcw,
  Send,
  Upload,
  AlertTriangle,
  CheckCircle2,
} from "lucide-react";
import { apiFetch } from "@/lib/api";
import type { Problem } from "@/lib/types";
import { LANG_LABELS } from "@/lib/verdicts";
import { useAuth } from "@/contexts/AuthContext";
import { useToast } from "@/contexts/ToastContext";
import { Button, Drawer, inputClass, labelClass } from "@/components/ui/Primitives";
import { InteractiveWhiteboard } from "@/components/features/InteractiveWhiteboard";

export function getStarterCodeForProblem(lang: string, p: Problem): string {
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

function downloadTextFile(filename: string, content: string) {
  const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function InlineProblemCoder({
  contestId,
  problem,
  isContestLocked = false,
  onSubmitted,
}: {
  contestId: string;
  problem: Problem;
  isContestLocked?: boolean;
  onSubmitted?: () => void;
}) {
  const { user, hasRole } = useAuth();
  const { notify } = useToast();
  const isTeacher = hasRole("teacher");

  const allowedLangs =
    problem.allowed_languages?.length
      ? problem.allowed_languages
      : ["cpp", "c", "python3", "pascal", "java"];

  const [language, setLanguage] = useState(allowedLangs[0] || "cpp");
  const [code, setCode] = useState(() => getStarterCodeForProblem(allowedLangs[0] || "cpp", problem));
  const [submitting, setSubmitting] = useState(false);

  // Export .INP & Create Test Case panel
  const [tcPanelOpen, setTcPanelOpen] = useState(false);
  const [tcName, setTcName] = useState("TEST_CUSTOM_01");
  const [tcScore, setTcScore] = useState(1.0);
  const [tcInput, setTcInput] = useState(problem.sample_io?.[0]?.input || "");
  const [tcOutput, setTcOutput] = useState(problem.sample_io?.[0]?.output || "");
  const [savingTc, setSavingTc] = useState(false);

  // Chạy thử (Custom Run) panel
  const [runPanelOpen, setRunPanelOpen] = useState(false);
  const [runInput, setRunInput] = useState(problem.sample_io?.[0]?.input || "");
  const [runOutput, setRunOutput] = useState("");
  const [runMeta, setRunMeta] = useState<{
    status: string;
    time_ms: number;
    memory_kb: number;
    message: string;
    stderr: string;
  } | null>(null);
  const [runningCustom, setRunningCustom] = useState(false);

  // Whiteboard Drawer
  const [boardOpen, setBoardOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const nextLang = allowedLangs.includes(language) ? language : allowedLangs[0] || "cpp";
    setLanguage(nextLang);
    setCode(getStarterCodeForProblem(nextLang, problem));
    setTcInput(problem.sample_io?.[0]?.input || "");
    setTcOutput(problem.sample_io?.[0]?.output || "");
    setRunInput(problem.sample_io?.[0]?.input || "");
    setRunOutput("");
    setRunMeta(null);
  }, [problem.id]);

  const inpFilename = problem.input_filename?.trim() || `${problem.code}.INP`;
  const outFilename = problem.output_filename?.trim() || `${problem.code}.OUT`;
  const lineCount = code.split("\n").length;

  const handleCustomRun = async () => {
    if (!code.trim()) {
      notify("warning", "Vui lòng nhập mã nguồn trước khi chạy thử.");
      return;
    }
    setRunningCustom(true);
    setRunMeta(null);
    try {
      const res = await apiFetch<{
        status: string;
        output: string;
        stderr: string;
        time_ms: number;
        memory_kb: number;
        message: string;
      }>("/api/judging/custom-run", {
        method: "POST",
        body: JSON.stringify({
          problem_id: problem.id,
          language_code: language,
          source_code: code,
          input_data: runInput,
        }),
      });
      setRunOutput(res.output || "");
      setRunMeta({
        status: res.status,
        time_ms: res.time_ms,
        memory_kb: res.memory_kb,
        message: res.message,
        stderr: res.stderr || "",
      });
      if (res.status === "TLE") {
        notify("warning", "Quá thời gian chạy (TLE)!", res.message);
      } else if (res.status === "MLE") {
        notify("warning", "Tràn bộ nhớ (MLE)!", res.message);
      } else if (res.status !== "OK") {
        notify("error", res.message);
      }
    } catch (err) {
      notify("error", "Chạy thử thất bại", err instanceof Error ? err.message : "");
    } finally {
      setRunningCustom(false);
    }
  };

  const handleExportInp = () => {
    downloadTextFile(inpFilename, tcInput || problem.sample_io?.[0]?.input || "");
    notify("success", `Đã xuất tệp ${inpFilename}`);
  };

  const handleSaveTestCase = async () => {
    if (!tcName.trim()) {
      notify("warning", "Vui lòng nhập tên test case.");
      return;
    }
    setSavingTc(true);
    try {
      await apiFetch(`/api/contests/${contestId}/testcases/problems/${problem.id}`, {
        method: "POST",
        body: JSON.stringify({
          name: tcName.trim(),
          input_content: tcInput,
          output_content: tcOutput,
          score: Number(tcScore),
          is_sample: false,
          is_hidden: true,
        }),
      });
      notify("success", `Đã lưu test case ${tcName} vào bài ${problem.code}`);
      setTcName(`TEST_CUSTOM_${Math.floor(10 + Math.random() * 89)}`);
    } catch (err) {
      notify("error", "Lưu test case thất bại", err instanceof Error ? err.message : "");
    } finally {
      setSavingTc(false);
    }
  };

  const handleSubmit = async () => {
    if (!code.trim()) {
      notify("warning", "Vui lòng nhập mã nguồn trước khi nộp bài.");
      return;
    }
    setSubmitting(true);
    try {
      await apiFetch("/api/submissions/online", {
        method: "POST",
        body: JSON.stringify({
          contest_id: contestId,
          problem_id: problem.id,
          language_code: language,
          source_code: code,
          auto_judge: true,
        }),
      });
      notify("success", `Đã nộp bài ${problem.code}!`, "Hệ thống đang tự động biên dịch và chấm điểm.");
      onSubmitted?.();
    } catch (err) {
      notify("error", "Nộp bài thất bại", err instanceof Error ? err.message : "");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className="rounded-[12px] border border-[#DED9CE] bg-white overflow-hidden">
        {/* Editor Header */}
        <div className="px-4 py-3 bg-[#F8F7F2] border-b border-[#DED9CE] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Code2 className="h-4.5 w-4.5 text-[#9B3F26]" />
            <span className="text-[15.5px] font-bold text-[#292524]">
              Gõ code trực tiếp — {problem.code}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={language}
              onChange={(e) => {
                const l = e.target.value;
                setLanguage(l);
                setCode(getStarterCodeForProblem(l, problem));
              }}
              className="rounded-[8px] border border-[#DED9CE] bg-white px-2.5 py-1.5 text-[13.5px] font-medium text-[#292524]"
            >
              {allowedLangs.map((c) => (
                <option key={c} value={c}>
                  {LANG_LABELS[c] || c}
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
                if (!f) return;
                const reader = new FileReader();
                reader.onload = () => {
                  if (typeof reader.result === "string") setCode(reader.result);
                };
                reader.readAsText(f);
                e.target.value = "";
              }}
            />
            <Button type="button" variant="secondary" size="sm" onClick={() => fileInputRef.current?.click()}>
              <Upload className="h-3.5 w-3.5" /> Mở tệp
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setCode(getStarterCodeForProblem(language, problem))}
            >
              <RotateCcw className="h-3.5 w-3.5" /> Code mẫu
            </Button>
            <Button type="button" variant="soft" size="sm" onClick={() => setBoardOpen(true)}>
              <PenTool className="h-3.5 w-3.5" /> Bảng nháp & Máy tính
            </Button>
          </div>
        </div>

        {/* Code Surface */}
        <div className="bg-[#1e1b18] text-[#f5f3ef] flex font-mono text-[13.5px] leading-6">
          <div
            aria-hidden="true"
            className="select-none py-3.5 px-3 text-right text-[#78716C] bg-[#292524]/60 border-r border-[#3f3a36] tabular-nums min-w-[44px]"
          >
            {Array.from({ length: Math.max(14, lineCount) }, (_, i) => (
              <div key={i}>{i + 1}</div>
            ))}
          </div>
          <textarea
            value={code}
            onChange={(e) => setCode(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Tab") {
                e.preventDefault();
                const target = e.currentTarget;
                const start = target.selectionStart;
                const end = target.selectionEnd;
                const next = code.slice(0, start) + "    " + code.slice(end);
                setCode(next);
                requestAnimationFrame(() => {
                  target.selectionStart = target.selectionEnd = start + 4;
                });
              }
            }}
            spellCheck={false}
            rows={Math.max(14, Math.min(26, lineCount + 2))}
            className="w-full bg-transparent text-[#f5f3ef] p-3.5 focus:outline-none resize-y whitespace-pre overflow-x-auto"
          />
        </div>

        {/* Action Footer: Export .INP, Create Test Case, Chạy thử, Nộp bài */}
        <div className="px-4 py-3 bg-[#F8F7F2] border-t border-[#DED9CE] flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="secondary" size="sm" onClick={handleExportInp}>
              <Download className="h-3.5 w-3.5" /> Xuất file {inpFilename}
            </Button>
            <Button
              type="button"
              variant={tcPanelOpen ? "soft" : "secondary"}
              size="sm"
              onClick={() => setTcPanelOpen((v) => !v)}
            >
              <FlaskConical className="h-3.5 w-3.5" /> Tạo file Test Case
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant={runPanelOpen ? "soft" : "secondary"}
              onClick={() => setRunPanelOpen((v) => !v)}
            >
              <Play className="h-4 w-4" /> {runPanelOpen ? "Đóng chạy thử" : "Chạy thử"}
            </Button>
            <Button
              type="button"
              loading={submitting}
              disabled={isContestLocked}
              onClick={handleSubmit}
            >
              <Send className="h-4 w-4" /> Nộp bài
            </Button>
          </div>
        </div>
      </div>

      {/* Chạy thử (Custom Run) Panel — Input | Output + Run button */}
      {runPanelOpen && (
        <div className="rounded-[12px] border-2 border-[#16A34A]/40 bg-white p-4 space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className={labelClass}>Input:</label>
              <textarea
                rows={5}
                value={runInput}
                onChange={(e) => setRunInput(e.target.value)}
                className={`${inputClass} font-mono text-[13.5px]`}
                placeholder="Nhập dữ liệu đầu vào để chạy thử..."
              />
            </div>
            <div>
              <label className={labelClass}>Output:</label>
              <textarea
                rows={5}
                readOnly
                value={runOutput}
                className={`${inputClass} font-mono text-[13.5px] bg-[#F8F7F2]`}
                placeholder="Kết quả chương trình in ra sẽ hiển thị tại đây..."
              />
            </div>
          </div>

          <div className="flex flex-col items-center gap-2">
            <Button
              type="button"
              loading={runningCustom}
              onClick={handleCustomRun}
              className="!bg-[#16A34A] hover:!bg-[#15803d] text-white px-6"
            >
              <Play className="h-4 w-4" /> Chạy thử
            </Button>

            {runMeta && (
              <div
                className={`w-full rounded-[8px] border px-3.5 py-2.5 text-[13.5px] ${
                  runMeta.status === "OK"
                    ? "bg-[#ECFDF3] border-[#BBF7D0] text-[#16A34A]"
                    : runMeta.status === "TLE" || runMeta.status === "MLE"
                    ? "bg-[#FFFBEB] border-[#FDE68A] text-[#92400e]"
                    : "bg-[#FEF2F2] border-[#FECACA] text-[#DC2626]"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 font-semibold">
                  <span className="inline-flex items-center gap-1.5">
                    {runMeta.status === "OK" ? (
                      <CheckCircle2 className="h-4 w-4" />
                    ) : (
                      <AlertTriangle className="h-4 w-4" />
                    )}
                    {runMeta.message}
                  </span>
                  <span className="tabular-nums text-[12.5px]">
                    Thời gian: {runMeta.time_ms} ms · Bộ nhớ: {(runMeta.memory_kb / 1024).toFixed(1)} MB
                  </span>
                </div>
                {runMeta.stderr && (
                  <pre className="mt-2 rounded bg-white/80 p-2 font-mono text-[12.5px] text-[#292524] whitespace-pre-wrap max-h-36 overflow-auto">
                    {runMeta.stderr}
                  </pre>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Collapsible Test Case & .INP/.OUT Creator Panel */}
      {tcPanelOpen && (
        <div className="rounded-[12px] border border-[#DED9CE] bg-[#F8F7F2] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-[14.5px] font-bold text-[#292524] flex items-center gap-2">
              <FlaskConical className="h-4 w-4 text-[#9B3F26]" />
              Tạo nhanh tệp Input ({inpFilename}) & Test Case ({outFilename})
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => downloadTextFile(inpFilename, tcInput)}
              >
                <Download className="h-3.5 w-3.5" /> Tải {inpFilename}
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => downloadTextFile(outFilename, tcOutput)}
              >
                <Download className="h-3.5 w-3.5" /> Tải {outFilename}
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className={labelClass}>Dữ liệu vào ({inpFilename})</label>
              <textarea
                rows={4}
                value={tcInput}
                onChange={(e) => setTcInput(e.target.value)}
                className={`${inputClass} font-mono text-[13px]`}
                placeholder="Nhập dữ liệu Input..."
              />
            </div>
            <div>
              <label className={labelClass}>Đáp án kỳ vọng ({outFilename})</label>
              <textarea
                rows={4}
                value={tcOutput}
                onChange={(e) => setTcOutput(e.target.value)}
                className={`${inputClass} font-mono text-[13px]`}
                placeholder="Nhập dữ liệu Output..."
              />
            </div>
          </div>

          {isTeacher && (
            <div className="flex flex-wrap items-end justify-between gap-3 pt-2 border-t border-[#DED9CE]">
              <div className="flex flex-wrap items-center gap-3">
                <div>
                  <label className="block text-[12.5px] font-medium text-[#78716C] mb-1">Tên test</label>
                  <input
                    value={tcName}
                    onChange={(e) => setTcName(e.target.value)}
                    className="rounded-[8px] border border-[#DED9CE] bg-white px-2.5 py-1.5 text-[13.5px] font-mono w-40"
                  />
                </div>
                <div>
                  <label className="block text-[12.5px] font-medium text-[#78716C] mb-1">Điểm test</label>
                  <input
                    type="number"
                    step="0.25"
                    value={tcScore}
                    onChange={(e) => setTcScore(Number(e.target.value))}
                    className="rounded-[8px] border border-[#DED9CE] bg-white px-2.5 py-1.5 text-[13.5px] w-24"
                  />
                </div>
              </div>
              <Button type="button" size="sm" loading={savingTc} onClick={handleSaveTestCase}>
                Lưu vào bộ test bài {problem.code}
              </Button>
            </div>
          )}
          {!isTeacher && user?.role === "contestant" && (
            <p className="text-[12.5px] text-[#78716C]">
              Mẹo: Bạn có thể nhập bộ dữ liệu thử nghiệm riêng và bấm <strong>Tải {inpFilename}</strong> / <strong>Tải {outFilename}</strong> để kiểm tra bài làm trên máy.
            </p>
          )}
        </div>
      )}

      {/* Whiteboard Drawer */}
      <Drawer
        open={boardOpen}
        onClose={() => setBoardOpen(false)}
        widthClass="max-w-5xl"
        title={`Bảng nháp tương tác — ${problem.code}`}
        subtitle="Phác thảo ý tưởng, vẽ cây/đồ thị và lưu ảnh PNG khi cần."
      >
        <InteractiveWhiteboard height={540} title={`Nháp bài ${problem.code}`} />
      </Drawer>
    </div>
  );
}
