"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Plus,
  BookOpen,
  Edit3,
  Copy,
  Trash2,
  FileText,
  Upload,
  Download,
  Clock,
  Cpu,
  AlertTriangle,
  Eye,
  Code2,
} from "lucide-react";
import { apiDownload, apiFetch } from "@/lib/api";
import type { Problem } from "@/lib/types";
import { CHECKER_LABELS } from "@/lib/verdicts";
import { useContest } from "@/contexts/ContestContext";
import { useAuth } from "@/contexts/AuthContext";
import { useToast } from "@/contexts/ToastContext";
import {
  Button,
  Card,
  Drawer,
  EmptyState,
  LoadingState,
  PageHeader,
  inputClass,
  labelClass,
} from "@/components/ui/Primitives";
import { MathMarkdown } from "@/components/ui/MathMarkdown";
import { StudentExamWorkspace } from "@/components/features/StudentExamWorkspace";
import { PdfPreviewDrawer } from "@/components/features/PdfPreviewDrawer";
import { ProblemStatementPreview } from "@/components/features/ProblemStatementPreview";
import { MathMarkdownEditor } from "@/components/ui/MathMarkdownEditor";
import { InlineProblemCoder } from "@/components/features/InlineProblemCoder";

export default function ProblemsPage() {
  const { activeContest } = useContest();
  const { hasRole } = useAuth();
  const { notify } = useToast();
  const isTeacher = hasRole("teacher");
  const [studentPreviewMode, setStudentPreviewMode] = useState(false);

  const [problems, setProblems] = useState<Problem[]>([]);
  const [loading, setLoading] = useState(true);
  const [viewProblem, setViewProblem] = useState<Problem | null>(null);
  const [pdfViewProblem, setPdfViewProblem] = useState<Problem | null>(null);
  const [editDrawer, setEditDrawer] = useState(false);
  const [editTab, setEditTab] = useState<"edit" | "preview">("edit");
  const [editing, setEditing] = useState<Problem | null>(null);
  const [saving, setSaving] = useState(false);
  const [pdfProblemId, setPdfProblemId] = useState<string | null>(null);
  const pdfInputRef = useRef<HTMLInputElement>(null);

  const [form, setForm] = useState({
    code: "",
    title: "",
    statement_md: "",
    input_desc: "",
    output_desc: "",
    constraints_md: "",
    sample_in: "",
    sample_out: "",
    max_score: 5,
    time_limit_ms: 1000,
    memory_limit_mb: 256,
    io_mode: "file" as "file" | "stdio",
    input_filename: "",
    output_filename: "",
    checker_type: "token",
    epsilon: 1e-6,
    partial_scoring: false,
    custom_checker_lang: "cpp",
    custom_checker_code: "",
    standard_solution_lang: "cpp",
    standard_solution_code: "",
    is_active: true,
  });

  const load = useCallback(async () => {
    if (!activeContest) {
      setProblems([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const list = await apiFetch<Problem[]>(`/api/contests/${activeContest.id}/problems`);
      setProblems(list);
    } catch (err) {
      notify("error", "Không thể tải danh sách bài thi", err instanceof Error ? err.message : "");
    } finally {
      setLoading(false);
    }
  }, [activeContest, notify]);

  useEffect(() => {
    load();
  }, [load]);

  const openCreate = () => {
    setEditing(null);
    setForm({
      code: "",
      title: "",
      statement_md: "Cho số nguyên $N$...\n\n**Yêu cầu:** ...",
      input_desc: "Dòng 1 chứa số nguyên $N$.",
      output_desc: "In ra kết quả bài toán.",
      constraints_md: "- $1 \\le N \\le 10^5$",
      sample_in: "",
      sample_out: "",
      max_score: 5,
      time_limit_ms: 1000,
      memory_limit_mb: 256,
      io_mode: "file",
      input_filename: "",
      output_filename: "",
      checker_type: "token",
      epsilon: 1e-6,
      partial_scoring: false,
      custom_checker_lang: "cpp",
      custom_checker_code: "",
      standard_solution_lang: "cpp",
      standard_solution_code: "",
      is_active: true,
    });
    setEditDrawer(true);
  };

  const openEdit = (p: Problem) => {
    setEditing(p);
    const cfg = (p.checker_config || {}) as Record<string, unknown>;
    setForm({
      code: p.code,
      title: p.title,
      statement_md: p.statement_md,
      input_desc: p.input_desc,
      output_desc: p.output_desc,
      constraints_md: p.constraints_md,
      sample_in: p.sample_io?.[0]?.input || "",
      sample_out: p.sample_io?.[0]?.output || "",
      max_score: p.max_score,
      time_limit_ms: p.time_limit_ms,
      memory_limit_mb: p.memory_limit_mb,
      io_mode: p.io_mode,
      input_filename: p.input_filename,
      output_filename: p.output_filename,
      checker_type: p.checker_type,
      epsilon: Number(cfg.epsilon ?? 1e-6),
      partial_scoring: Boolean(cfg.partial_scoring ?? false),
      custom_checker_lang: String(cfg.custom_checker_lang ?? "cpp"),
      custom_checker_code: String(cfg.custom_checker_code ?? ""),
      standard_solution_lang: p.standard_solution_lang || "cpp",
      standard_solution_code: p.standard_solution_code || "",
      is_active: p.is_active,
    });
    setEditDrawer(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeContest) return;
    setSaving(true);
    try {
      const payload = {
        code: form.code,
        title: form.title,
        statement_md: form.statement_md,
        input_desc: form.input_desc,
        output_desc: form.output_desc,
        constraints_md: form.constraints_md,
        sample_io:
          form.sample_in || form.sample_out
            ? [{ input: form.sample_in, output: form.sample_out }]
            : [],
        max_score: Number(form.max_score),
        time_limit_ms: Number(form.time_limit_ms),
        memory_limit_mb: Number(form.memory_limit_mb),
        io_mode: form.io_mode,
        input_filename: form.input_filename,
        output_filename: form.output_filename,
        checker_type: form.checker_type,
        checker_config: {
          epsilon: Number(form.epsilon),
          partial_scoring: form.partial_scoring,
          custom_checker_lang: form.custom_checker_lang,
          custom_checker_code: form.custom_checker_code,
        },
        standard_solution_lang: form.standard_solution_lang,
        standard_solution_code: form.standard_solution_code,
        is_active: form.is_active,
      };
      if (editing) {
        await apiFetch(`/api/contests/${activeContest.id}/problems/${editing.id}`, {
          method: "PATCH",
          body: JSON.stringify(payload),
        });
        notify("success", `Đã cập nhật bài ${form.code}`);
      } else {
        await apiFetch(`/api/contests/${activeContest.id}/problems`, {
          method: "POST",
          body: JSON.stringify(payload),
        });
        notify("success", `Đã thêm bài thi ${form.code}`);
      }
      setEditDrawer(false);
      await load();
    } catch (err) {
      notify("error", "Lưu bài thi thất bại", err instanceof Error ? err.message : "");
    } finally {
      setSaving(false);
    }
  };

  const handleUploadPdf = async (file: File) => {
    if (!activeContest || !pdfProblemId) return;
    const fd = new FormData();
    fd.append("file", file);
    try {
      await apiFetch(`/api/contests/${activeContest.id}/problems/${pdfProblemId}/pdf`, {
        method: "POST",
        body: fd,
      });
      notify("success", "Đã đính kèm đề thi PDF");
      await load();
    } catch (err) {
      notify("error", "Tải PDF thất bại", err instanceof Error ? err.message : "");
    }
  };

  if (!activeContest) {
    return (
      <EmptyState
        icon={<BookOpen className="h-6 w-6" />}
        title="Chưa chọn kỳ thi"
        description="Vui lòng chọn hoặc tạo một kỳ thi ở mục Kỳ thi trước khi quản lý đề thi."
      />
    );
  }

  if (!isTeacher || studentPreviewMode) {
    return (
      <div className="space-y-5">
        <PageHeader
          title={isTeacher ? "Xem thử giao diện làm bài của thí sinh" : "Làm bài thi"}
          subtitle={`Kỳ thi: ${activeContest.name} · Chọn câu hỏi bên dưới, đọc đề và gõ code trực tiếp để nộp chấm ngay.`}
          actions={
            isTeacher ? (
              <Button variant="secondary" size="sm" onClick={() => setStudentPreviewMode(false)}>
                Quay lại quản lý đề thi
              </Button>
            ) : undefined
          }
        />
        <StudentExamWorkspace />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Quản lý đề thi"
        subtitle={`Kỳ thi: ${activeContest.name} · Hỗ trợ soạn đề Markdown, công thức toán LaTeX và đính kèm PDF.`}
        actions={
          isTeacher && (
            <>
              <Button variant="soft" size="sm" onClick={() => setStudentPreviewMode(true)}>
                <Code2 className="h-4 w-4" /> Xem giao diện làm bài thí sinh
              </Button>
              <Button onClick={openCreate}>
                <Plus className="h-4 w-4" /> Thêm bài thi
              </Button>
            </>
          )
        }
      />

      <input
        ref={pdfInputRef}
        type="file"
        accept=".pdf"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleUploadPdf(f);
          e.target.value = "";
        }}
      />

      {loading ? (
        <LoadingState />
      ) : problems.length === 0 ? (
        <EmptyState
          icon={<BookOpen className="h-6 w-6" />}
          title="Chưa có bài thi nào"
          description="Thêm bài thi thủ công hoặc nhập trực tiếp bộ test Themis ở phân hệ Bộ test."
          action={isTeacher && <Button onClick={openCreate}>Thêm bài thi đầu tiên</Button>}
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {problems.map((p) => {
            const scoreWarn = p.test_count > 0 && Math.abs(p.total_test_score - p.max_score) > 0.01;
            return (
              <Card key={p.id} className="p-5 flex flex-col justify-between gap-4">
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-[13.5px] font-bold rounded-[6px] bg-[#F3E5DD] text-[#9B3F26] px-2.5 py-0.5">
                          {p.code}
                        </span>
                        <span className="text-[12.5px] rounded-[6px] border border-[#DED9CE] bg-[#F8F7F2] px-2 py-0.5 text-[#78716C]">
                          {p.io_mode === "file"
                            ? `${p.input_filename || `${p.code}.INP`} / ${p.output_filename || `${p.code}.OUT`}`
                            : "Standard I/O"}
                        </span>
                        {!p.is_active && (
                          <span className="text-[12px] rounded-[6px] bg-[#FEF2F2] text-[#DC2626] px-2 py-0.5">
                            Đang ẩn
                          </span>
                        )}
                      </div>
                      <h3 className="text-[18px] font-bold text-[#292524] mt-2">{p.title}</h3>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-[20px] font-bold text-[#9B3F26] tabular-nums">
                        {p.max_score} điểm
                      </div>
                      <div className="text-[12.5px] text-[#78716C] tabular-nums">
                        {p.test_count} test ({p.total_test_score}đ)
                      </div>
                    </div>
                  </div>

                  <div className="mt-3 flex flex-wrap gap-3 text-[13.5px] text-[#78716C]">
                    <span className="inline-flex items-center gap-1 tabular-nums">
                      <Clock className="h-3.5 w-3.5" /> {p.time_limit_ms} ms
                    </span>
                    <span className="inline-flex items-center gap-1 tabular-nums">
                      <Cpu className="h-3.5 w-3.5" /> {p.memory_limit_mb} MB
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Code2 className="h-3.5 w-3.5" /> {CHECKER_LABELS[p.checker_type] || p.checker_type}
                    </span>
                  </div>

                  {scoreWarn && isTeacher && (
                    <div className="mt-3 rounded-[8px] border border-[#FDE68A] bg-[#FFFBEB] px-3 py-1.5 text-[13px] text-[#92400e] flex items-center gap-2">
                      <AlertTriangle className="h-4 w-4 text-[#D97706] shrink-0" />
                      Tổng điểm test ({p.total_test_score}) không khớp điểm tối đa bài thi ({p.max_score}).
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-[#DED9CE]">
                  <Button variant="soft" size="sm" onClick={() => setViewProblem(p)}>
                    <Eye className="h-3.5 w-3.5" /> Xem đề
                  </Button>
                  {p.pdf_path && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => setPdfViewProblem(p)}
                    >
                      <FileText className="h-3.5 w-3.5" /> Xem PDF
                    </Button>
                  )}
                  {isTeacher && (
                    <>
                      <Button variant="secondary" size="sm" onClick={() => openEdit(p)}>
                        <Edit3 className="h-3.5 w-3.5" /> Sửa
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          setPdfProblemId(p.id);
                          pdfInputRef.current?.click();
                        }}
                      >
                        <Upload className="h-3.5 w-3.5" /> PDF
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={async () => {
                          await apiFetch(`/api/contests/${activeContest.id}/problems/${p.id}/clone`, {
                            method: "POST",
                          });
                          notify("success", `Đã sao chép bài ${p.code}`);
                          load();
                        }}
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() =>
                          apiDownload(
                            `/api/contests/${activeContest.id}/problems/${p.id}/export-json`,
                            `${p.code}.json`
                          )
                        }
                        title="Xuất JSON"
                      >
                        <Download className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="ml-auto text-[#DC2626] hover:bg-[#FEF2F2]"
                        onClick={async () => {
                          await apiFetch(`/api/contests/${activeContest.id}/problems/${p.id}`, {
                            method: "DELETE",
                          });
                          notify("success", `Đã xóa bài ${p.code}`);
                          load();
                        }}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Problem Statement Reader Drawer */}
      <Drawer
        open={Boolean(viewProblem)}
        onClose={() => setViewProblem(null)}
        widthClass="max-w-3xl"
        title={viewProblem ? `${viewProblem.code} — ${viewProblem.title}` : ""}
        subtitle={
          viewProblem
            ? `Giới hạn: ${viewProblem.time_limit_ms}ms · ${viewProblem.memory_limit_mb}MB · Điểm tối đa: ${viewProblem.max_score}`
            : ""
        }
      >
        {viewProblem && (
          <div className="space-y-5">
            <div className="rounded-[10px] border border-[#DED9CE] bg-[#F8F7F2] p-3.5 text-[14px] flex flex-wrap gap-4">
              <span>
                Phương thức I/O:{" "}
                <strong>
                  {viewProblem.io_mode === "file"
                    ? `File (${viewProblem.input_filename} / ${viewProblem.output_filename})`
                    : "Standard Input / Output"}
                </strong>
              </span>
              <span>
                Trình chấm: <strong>{CHECKER_LABELS[viewProblem.checker_type] || viewProblem.checker_type}</strong>
              </span>
            </div>

            {viewProblem.statement_md && (
              <div>
                <h3 className="text-[16px] font-bold text-[#9B3F26] mb-1.5">Đề bài</h3>
                <MathMarkdown content={viewProblem.statement_md} />
              </div>
            )}
            {viewProblem.input_desc && (
              <div>
                <h3 className="text-[16px] font-bold text-[#9B3F26] mb-1.5">Dữ liệu vào</h3>
                <MathMarkdown content={viewProblem.input_desc} />
              </div>
            )}
            {viewProblem.output_desc && (
              <div>
                <h3 className="text-[16px] font-bold text-[#9B3F26] mb-1.5">Dữ liệu ra</h3>
                <MathMarkdown content={viewProblem.output_desc} />
              </div>
            )}
            {viewProblem.constraints_md && (
              <div>
                <h3 className="text-[16px] font-bold text-[#9B3F26] mb-1.5">Ràng buộc & Phân bổ điểm</h3>
                <MathMarkdown content={viewProblem.constraints_md} />
              </div>
            )}
            {viewProblem.sample_io?.length > 0 && (
              <div>
                <h3 className="text-[16px] font-bold text-[#9B3F26] mb-2">Ví dụ minh họa</h3>
                {viewProblem.sample_io.map((s, idx) => (
                  <div key={idx} className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-2">
                    <div>
                      <div className="text-[13px] font-semibold text-[#78716C] mb-1">Input #{idx + 1}</div>
                      <pre className="rounded-[8px] border border-[#DED9CE] bg-[#F8F7F2] p-3 font-mono text-[13.5px] whitespace-pre-wrap">
                        {s.input}
                      </pre>
                    </div>
                    <div>
                      <div className="text-[13px] font-semibold text-[#78716C] mb-1">Output #{idx + 1}</div>
                      <pre className="rounded-[8px] border border-[#DED9CE] bg-[#F8F7F2] p-3 font-mono text-[13.5px] whitespace-pre-wrap">
                        {s.output}
                      </pre>
                    </div>
                  </div>
                ))}
              </div>
            )}
            <div className="pt-4 border-t border-[#DED9CE]">
              <InlineProblemCoder
                contestId={activeContest.id}
                problem={viewProblem}
                isContestLocked={activeContest.is_locked}
              />
            </div>
          </div>
        )}
      </Drawer>

      {/* Create / Edit Problem Drawer */}
      <Drawer
        open={editDrawer}
        onClose={() => {
          setEditDrawer(false);
          setEditTab("edit");
        }}
        widthClass="max-w-3xl"
        title={editing ? `Chỉnh sửa bài ${editing.code}` : "Thêm bài thi mới"}
        subtitle="Cấu hình đầy đủ đề bài, giới hạn tài nguyên, I/O Themis, checker và lời giải chuẩn."
      >
        <div className="flex items-center gap-1 bg-[#F8F7F2] p-1 rounded-[8px] border border-[#DED9CE] mb-4 w-fit">
          <button
            type="button"
            onClick={() => setEditTab("edit")}
            className={`px-3.5 py-1.5 rounded-[6px] text-[14px] font-medium cursor-pointer ${
              editTab === "edit" ? "bg-[#F3E5DD] text-[#9B3F26]" : "text-[#78716C] hover:text-[#292524]"
            }`}
          >
            Soạn thảo đề
          </button>
          <button
            type="button"
            onClick={() => setEditTab("preview")}
            className={`px-3.5 py-1.5 rounded-[6px] text-[14px] font-medium cursor-pointer inline-flex items-center gap-1.5 ${
              editTab === "preview" ? "bg-[#F3E5DD] text-[#9B3F26]" : "text-[#78716C] hover:text-[#292524]"
            }`}
          >
            <Eye className="h-3.5 w-3.5" /> Xem trước đề
          </button>
        </div>

        {editTab === "preview" ? (
          <div className="space-y-4">
            <ProblemStatementPreview data={form} />
            <div className="flex justify-end gap-2 pt-3 border-t border-[#DED9CE]">
              <Button type="button" variant="secondary" onClick={() => setEditTab("edit")}>
                Quay lại chỉnh sửa
              </Button>
            </div>
          </div>
        ) : (
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className={labelClass}>Mã bài *</label>
              <input
                required
                value={form.code}
                onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })}
                className={`${inputClass} font-mono`}
                placeholder="VD: BAI1"
              />
            </div>
            <div className="sm:col-span-2">
              <label className={labelClass}>Tên bài thi *</label>
              <input
                required
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                className={inputClass}
                placeholder="Tổng dãy số nguyên"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className={labelClass}>Điểm tối đa</label>
              <input
                type="number"
                step="0.5"
                value={form.max_score}
                onChange={(e) => setForm({ ...form, max_score: Number(e.target.value) })}
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass}>Giới hạn TG (ms)</label>
              <input
                type="number"
                step="100"
                value={form.time_limit_ms}
                onChange={(e) => setForm({ ...form, time_limit_ms: Number(e.target.value) })}
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass}>Giới hạn RAM (MB)</label>
              <input
                type="number"
                step="32"
                value={form.memory_limit_mb}
                onChange={(e) => setForm({ ...form, memory_limit_mb: Number(e.target.value) })}
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass}>Kiểu I/O</label>
              <select
                value={form.io_mode}
                onChange={(e) => setForm({ ...form, io_mode: e.target.value as "file" | "stdio" })}
                className={inputClass}
              >
                <option value="file">File (.INP / .OUT)</option>
                <option value="stdio">Standard I/O</option>
              </select>
            </div>
          </div>

          {form.io_mode === "file" && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={labelClass}>Tên file Input</label>
                <input
                  value={form.input_filename}
                  onChange={(e) => setForm({ ...form, input_filename: e.target.value })}
                  className={`${inputClass} font-mono`}
                  placeholder={`${form.code || "BAI1"}.INP`}
                />
              </div>
              <div>
                <label className={labelClass}>Tên file Output</label>
                <input
                  value={form.output_filename}
                  onChange={(e) => setForm({ ...form, output_filename: e.target.value })}
                  className={`${inputClass} font-mono`}
                  placeholder={`${form.code || "BAI1"}.OUT`}
                />
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={labelClass}>Phương thức so sánh (Checker)</label>
              <select
                value={form.checker_type}
                onChange={(e) => setForm({ ...form, checker_type: e.target.value })}
                className={inputClass}
              >
                {Object.entries(CHECKER_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>{v}</option>
                ))}
              </select>
            </div>
            {(form.checker_type === "float_abs" || form.checker_type === "float_rel") && (
              <div>
                <label className={labelClass}>Sai số cho phép (Epsilon)</label>
                <input
                  type="number"
                  step="any"
                  value={form.epsilon}
                  onChange={(e) => setForm({ ...form, epsilon: Number(e.target.value) })}
                  className={inputClass}
                />
              </div>
            )}
          </div>

          {form.checker_type === "custom" && (
            <div className="rounded-[10px] border border-[#DED9CE] bg-[#F8F7F2] p-3.5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[14px] font-semibold">Mã nguồn Custom Checker (chạy trong Sandbox)</span>
                <select
                  value={form.custom_checker_lang}
                  onChange={(e) => setForm({ ...form, custom_checker_lang: e.target.value })}
                  className="rounded-[6px] border border-[#DED9CE] bg-white px-2.5 py-1 text-[13.5px]"
                >
                  <option value="cpp">C++</option>
                  <option value="python3">Python 3</option>
                </select>
              </div>
              <textarea
                rows={6}
                value={form.custom_checker_code}
                onChange={(e) => setForm({ ...form, custom_checker_code: e.target.value })}
                className={`${inputClass} font-mono text-[13px]`}
                placeholder="Nhận sys.argv[1]=input, sys.argv[2]=actual, sys.argv[3]=expected hoặc chuẩn Themis C7External (in dòng cuối 0.0..1.0)..."
              />
            </div>
          )}

          <div>
            <label className={labelClass}>Nội dung đề bài (Markdown + Ký hiệu toán học)</label>
            <MathMarkdownEditor
              rows={5}
              value={form.statement_md}
              onChange={(val) => setForm({ ...form, statement_md: val })}
              placeholder="Gõ nội dung đề bài hoặc bấm các nút ký hiệu toán học phía trên..."
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={labelClass}>Mô tả dữ liệu vào</label>
              <MathMarkdownEditor
                rows={3}
                compact
                value={form.input_desc}
                onChange={(val) => setForm({ ...form, input_desc: val })}
              />
            </div>
            <div>
              <label className={labelClass}>Mô tả dữ liệu ra</label>
              <MathMarkdownEditor
                rows={3}
                compact
                value={form.output_desc}
                onChange={(val) => setForm({ ...form, output_desc: val })}
              />
            </div>
          </div>

          <div>
            <label className={labelClass}>Ràng buộc</label>
            <MathMarkdownEditor
              rows={2}
              compact
              value={form.constraints_md}
              onChange={(val) => setForm({ ...form, constraints_md: val })}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={labelClass}>Ví dụ Input</label>
              <textarea
                rows={3}
                value={form.sample_in}
                onChange={(e) => setForm({ ...form, sample_in: e.target.value })}
                className={`${inputClass} font-mono text-[13.5px]`}
              />
            </div>
            <div>
              <label className={labelClass}>Ví dụ Output</label>
              <textarea
                rows={3}
                value={form.sample_out}
                onChange={(e) => setForm({ ...form, sample_out: e.target.value })}
                className={`${inputClass} font-mono text-[13.5px]`}
              />
            </div>
          </div>

          <div className="rounded-[10px] border border-[#DED9CE] bg-[#F8F7F2] p-3.5 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[14px] font-semibold">Chương trình giải chuẩn (dùng để sinh Output & kiểm thử bộ test)</span>
              <select
                value={form.standard_solution_lang}
                onChange={(e) => setForm({ ...form, standard_solution_lang: e.target.value })}
                className="rounded-[6px] border border-[#DED9CE] bg-white px-2.5 py-1 text-[13.5px]"
              >
                <option value="cpp">C++</option>
                <option value="c">C</option>
                <option value="python3">Python 3</option>
                <option value="pascal">Pascal</option>
                <option value="java">Java</option>
              </select>
            </div>
            <textarea
              rows={6}
              value={form.standard_solution_code}
              onChange={(e) => setForm({ ...form, standard_solution_code: e.target.value })}
              className={`${inputClass} font-mono text-[13px]`}
              placeholder="Dán lời giải chuẩn tại đây..."
            />
          </div>

          <div className="flex items-center justify-between pt-3 border-t border-[#DED9CE]">
            <label className="flex items-center gap-2 text-[14px] cursor-pointer">
              <input
                type="checkbox"
                checked={form.is_active}
                onChange={(e) => setForm({ ...form, is_active: e.target.checked })}
                className="accent-[#9B3F26]"
              />
              Kích hoạt bài thi trong kỳ thi
            </label>
            <div className="flex gap-2">
              <Button type="button" variant="secondary" onClick={() => setEditDrawer(false)}>Hủy</Button>
              <Button type="submit" loading={saving}>
                {editing ? "Lưu thay đổi" : "Thêm bài thi"}
              </Button>
            </div>
          </div>
        </form>
        )}
      </Drawer>

      {pdfViewProblem && (
        <PdfPreviewDrawer
          open={Boolean(pdfViewProblem)}
          onClose={() => setPdfViewProblem(null)}
          title={`${pdfViewProblem.code} — ${pdfViewProblem.title}`}
          contestId={activeContest.id}
          problemId={pdfViewProblem.id}
          problemCode={pdfViewProblem.code}
        />
      )}
    </div>
  );
}
