"use client";

import React, { useRef, useState } from "react";
import {
  Plus,
  Copy,
  Archive,
  RotateCcw,
  Lock,
  Unlock,
  Download,
  Upload,
  Trash2,
  Edit3,
  CheckCircle2,
  Trophy,
  Search,
  ArrowRight,
  ArrowLeft,
  Eye,
  FileText,
  BookOpen,
} from "lucide-react";
import { apiDownload, apiFetch, formatDateTime } from "@/lib/api";
import type { Contest, Problem } from "@/lib/types";
import { CHECKER_LABELS } from "@/lib/verdicts";
import { useContest } from "@/contexts/ContestContext";
import { useAuth } from "@/contexts/AuthContext";
import { useToast } from "@/contexts/ToastContext";
import {
  Button,
  Card,
  Drawer,
  EmptyState,
  PageHeader,
  inputClass,
  labelClass,
} from "@/components/ui/Primitives";
import { ProblemStatementPreview } from "@/components/features/ProblemStatementPreview";
import { PdfPreviewDrawer } from "@/components/features/PdfPreviewDrawer";
import { MathMarkdownEditor } from "@/components/ui/MathMarkdownEditor";

const ALL_LANGS = [
  { code: "cpp", label: "C++" },
  { code: "c", label: "C" },
  { code: "python3", label: "Python 3" },
  { code: "pascal", label: "Pascal" },
  { code: "java", label: "Java" },
];

interface DraftProblem {
  code: string;
  title: string;
  max_score: number;
  time_limit_ms: number;
  memory_limit_mb: number;
  io_mode: "file" | "stdio";
  input_filename: string;
  output_filename: string;
  checker_type: string;
  statement_md: string;
  input_desc: string;
  output_desc: string;
  constraints_md: string;
  sample_in: string;
  sample_out: string;
  pdf_file: File | null;
}

function makeDefaultDraftProblem(index: number, score: number): DraftProblem {
  const num = index + 1;
  const code = `BAI${num}`;
  return {
    code,
    title: `Bài ${num}`,
    max_score: score,
    time_limit_ms: 1000,
    memory_limit_mb: 256,
    io_mode: "file",
    input_filename: `${code}.INP`,
    output_filename: `${code}.OUT`,
    checker_type: "token",
    statement_md: "",
    input_desc: "",
    output_desc: "",
    constraints_md: "",
    sample_in: "",
    sample_out: "",
    pdf_file: null,
  };
}

export default function ContestsPage() {
  const { contests, activeContest, setActiveContestId, refreshContests } = useContest();
  const { hasRole } = useAuth();
  const { notify } = useToast();

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editing, setEditing] = useState<Contest | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [importTargetId, setImportTargetId] = useState<string | null>(null);
  const [importReport, setImportReport] = useState<Record<string, unknown> | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  // 2-step contest creation wizard state
  const [wizardStep, setWizardStep] = useState<1 | 2>(1);
  const [problemCount, setProblemCount] = useState<number>(3);
  const [draftProblems, setDraftProblems] = useState<DraftProblem[]>([]);
  const [activeDraftIdx, setActiveDraftIdx] = useState<number>(0);
  const [draftPreviewMode, setDraftPreviewMode] = useState<boolean>(false);
  const [localPdfPreview, setLocalPdfPreview] = useState<{ title: string; file: File } | null>(null);

  const [form, setForm] = useState({
    code: "",
    name: "",
    description: "",
    start_time: "",
    end_time: "",
    total_score: 20,
    mode: "offline" as "offline" | "online" | "hybrid",
    scoring_policy: "last_submission" as "last_submission" | "best_submission",
    tie_break_rule: "score_then_ac_tests" as "score_then_ac_tests" | "score_then_time" | "score_then_sbd",
    allowed_languages: ["c", "cpp", "python3", "pascal", "java"],
    show_scoreboard: false,
    show_hidden_tests: false,
  });

  const syncDraftProblemsCount = (count: number, totalScore: number) => {
    const safeCount = Math.max(1, Math.min(20, Math.floor(count || 1)));
    setProblemCount(safeCount);
    const perScore = Math.round((totalScore / safeCount) * 100) / 100;
    setDraftProblems((prev) => {
      const next: DraftProblem[] = [];
      for (let i = 0; i < safeCount; i++) {
        if (prev[i]) {
          next.push(prev[i]);
        } else {
          next.push(makeDefaultDraftProblem(i, perScore));
        }
      }
      return next;
    });
    setActiveDraftIdx((idx) => Math.min(idx, safeCount - 1));
  };

  const openCreate = () => {
    setEditing(null);
    setWizardStep(1);
    setDraftPreviewMode(false);
    setForm({
      code: "",
      name: "",
      description: "",
      start_time: "",
      end_time: "",
      total_score: 20,
      mode: "offline",
      scoring_policy: "last_submission",
      tie_break_rule: "score_then_ac_tests",
      allowed_languages: ["c", "cpp", "python3", "pascal", "java"],
      show_scoreboard: false,
      show_hidden_tests: false,
    });
    const initialCount = 3;
    setProblemCount(initialCount);
    const perScore = Math.round((20 / initialCount) * 100) / 100;
    setDraftProblems(Array.from({ length: initialCount }, (_, i) => makeDefaultDraftProblem(i, perScore)));
    setActiveDraftIdx(0);
    setDrawerOpen(true);
  };

  const openEdit = (c: Contest) => {
    setEditing(c);
    setWizardStep(1);
    setForm({
      code: c.code,
      name: c.name,
      description: c.description,
      start_time: c.start_time ? c.start_time.slice(0, 16) : "",
      end_time: c.end_time ? c.end_time.slice(0, 16) : "",
      total_score: c.total_score,
      mode: c.mode,
      scoring_policy: c.scoring_policy,
      tie_break_rule: c.tie_break_rule,
      allowed_languages: c.allowed_languages || ["cpp", "python3"],
      show_scoreboard: Boolean(c.contestant_visibility?.show_scoreboard),
      show_hidden_tests: Boolean(c.contestant_visibility?.show_hidden_tests),
    });
    setDrawerOpen(true);
  };

  const updateDraftProblem = (idx: number, patch: Partial<DraftProblem>) => {
    setDraftProblems((prev) =>
      prev.map((item, i) => {
        if (i !== idx) return item;
        const updated = { ...item, ...patch };
        if (patch.code !== undefined && item.io_mode === "file") {
          const oldUpper = item.code.toUpperCase();
          const newUpper = patch.code.toUpperCase();
          if (!item.input_filename || item.input_filename === `${oldUpper}.INP`) {
            updated.input_filename = `${newUpper}.INP`;
          }
          if (!item.output_filename || item.output_filename === `${oldUpper}.OUT`) {
            updated.output_filename = `${newUpper}.OUT`;
          }
        }
        return updated;
      })
    );
  };

  const handleGoToStep2 = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.code.trim() || !form.name.trim()) {
      notify("warning", "Vui lòng nhập Mã kỳ thi và Tên kỳ thi trước khi tiếp tục.");
      return;
    }
    syncDraftProblemsCount(problemCount, Number(form.total_score) || 20);
    setDraftPreviewMode(false);
    setWizardStep(2);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        code: form.code,
        name: form.name,
        description: form.description,
        start_time: form.start_time ? new Date(form.start_time).toISOString() : null,
        end_time: form.end_time ? new Date(form.end_time).toISOString() : null,
        total_score: Number(form.total_score),
        mode: form.mode,
        scoring_policy: form.scoring_policy,
        tie_break_rule: form.tie_break_rule,
        allowed_languages: form.allowed_languages,
        contestant_visibility: {
          show_scoreboard: form.show_scoreboard,
          show_hidden_tests: form.show_hidden_tests,
          show_score: true,
          show_verdict: true,
          show_sample_io: true,
        },
      };

      if (editing) {
        await apiFetch(`/api/contests/${editing.id}`, {
          method: "PATCH",
          body: JSON.stringify(payload),
        });
        notify("success", "Đã cập nhật kỳ thi", form.name);
      } else {
        // Validate unique problem codes before creating
        const codes = draftProblems.map((p) => p.code.trim().toUpperCase());
        if (codes.some((c) => !c)) {
          notify("warning", "Vui lòng nhập đầy đủ Mã bài cho tất cả các câu.");
          setSaving(false);
          return;
        }
        if (new Set(codes).size !== codes.length) {
          notify("warning", "Mã bài giữa các câu không được trùng nhau.");
          setSaving(false);
          return;
        }

        const created = await apiFetch<Contest>("/api/contests", {
          method: "POST",
          body: JSON.stringify(payload),
        });

        // Create all configured problems and upload any attached PDFs
        let pdfCount = 0;
        for (let i = 0; i < draftProblems.length; i++) {
          const dp = draftProblems[i];
          const createdProb = await apiFetch<Problem>(`/api/contests/${created.id}/problems`, {
            method: "POST",
            body: JSON.stringify({
              code: dp.code.trim().toUpperCase(),
              title: dp.title.trim() || `Bài ${i + 1}`,
              statement_md: dp.statement_md,
              input_desc: dp.input_desc,
              output_desc: dp.output_desc,
              constraints_md: dp.constraints_md,
              sample_io:
                dp.sample_in || dp.sample_out
                  ? [{ input: dp.sample_in, output: dp.sample_out }]
                  : [],
              max_score: Number(dp.max_score),
              time_limit_ms: Number(dp.time_limit_ms),
              memory_limit_mb: Number(dp.memory_limit_mb),
              io_mode: dp.io_mode,
              input_filename: dp.input_filename,
              output_filename: dp.output_filename,
              checker_type: dp.checker_type,
              allowed_languages: form.allowed_languages,
              display_order: i + 1,
              is_active: true,
            }),
          });
          if (dp.pdf_file) {
            const fd = new FormData();
            fd.append("file", dp.pdf_file);
            await apiFetch(`/api/contests/${created.id}/problems/${createdProb.id}/pdf`, {
              method: "POST",
              body: fd,
            });
            pdfCount++;
          }
        }

        setActiveContestId(created.id);
        notify(
          "success",
          `Đã tạo kỳ thi ${created.code} với ${draftProblems.length} bài thi`,
          pdfCount > 0 ? `Đã đính kèm ${pdfCount} tệp đề PDF.` : undefined
        );
      }

      await refreshContests();
      setDrawerOpen(false);
    } catch (err) {
      notify("error", "Lưu kỳ thi thất bại", err instanceof Error ? err.message : "");
    } finally {
      setSaving(false);
    }
  };

  const handleAction = async (fn: () => Promise<void>, okTitle: string) => {
    try {
      await fn();
      await refreshContests();
      notify("success", okTitle);
    } catch (err) {
      notify("error", "Thao tác thất bại", err instanceof Error ? err.message : "");
    }
  };

  const handleArchiveUpload = async (file: File) => {
    if (!importTargetId) return;
    const fd = new FormData();
    fd.append("file", file);
    try {
      const res = await apiFetch<Record<string, unknown>>(
        `/api/contests/${importTargetId}/import-archive`,
        { method: "POST", body: fd }
      );
      setImportReport(res);
      notify("success", "Đã nhập gói lưu trữ / .contest thành công");
      await refreshContests();
    } catch (err) {
      notify("error", "Nhập gói thất bại", err instanceof Error ? err.message : "");
    }
  };

  const filtered = contests.filter((c) => {
    const q = search.trim().toLowerCase();
    const matchQ = !q || c.name.toLowerCase().includes(q) || c.code.toLowerCase().includes(q);
    const matchStatus = statusFilter === "all" || c.status === statusFilter;
    return matchQ && matchStatus;
  });

  const isAdmin = hasRole("contest_admin");
  const currentDraft = draftProblems[activeDraftIdx] || null;
  const sumDraftScores = Math.round(draftProblems.reduce((acc, p) => acc + (Number(p.max_score) || 0), 0) * 100) / 100;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Quản lý kỳ thi"
        subtitle="Tạo kỳ thi nhiều câu (chọn trước số câu và nhập đề từng câu), cấu hình quy chế, khóa, sao lưu ZIP và nhập .contest."
        actions={
          isAdmin && (
            <Button onClick={openCreate}>
              <Plus className="h-4 w-4" /> Tạo kỳ thi mới
            </Button>
          )
        }
      />

      <input
        ref={fileRef}
        type="file"
        accept=".zip,.contest"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleArchiveUpload(f);
          e.target.value = "";
        }}
      />

      {importReport && (
        <Card className="p-4 border-[#16A34A]/40 bg-[#ECFDF3]/40">
          <div className="flex items-start justify-between gap-3">
            <div className="text-[14px] space-y-1">
              <div className="font-semibold text-[#16A34A]">
                Kết quả nhập gói .contest / ZIP ({String(importReport.files_extracted || 0)} tệp giải nén an toàn)
              </div>
              {Array.isArray(importReport.notes) &&
                importReport.notes.map((n, i) => (
                  <p key={i} className="text-[#292524]">• {String(n)}</p>
                ))}
            </div>
            <Button variant="ghost" size="sm" onClick={() => setImportReport(null)}>Đóng</Button>
          </div>
        </Card>
      )}

      {/* Search & filter bar */}
      <Card className="p-4 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="h-4 w-4 text-[#78716C] absolute left-3 top-3" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm theo mã hoặc tên kỳ thi..."
            className={`${inputClass} pl-9`}
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-[8px] border border-[#DED9CE] bg-white px-3 py-2 text-[14.5px]"
        >
          <option value="all">Tất cả trạng thái</option>
          <option value="active">Đang hoạt động</option>
          <option value="draft">Nháp</option>
          <option value="locked">Đã khóa</option>
          <option value="archived">Đã lưu trữ</option>
        </select>
      </Card>

      {filtered.length === 0 ? (
        <EmptyState
          icon={<Trophy className="h-6 w-6" />}
          title="Không tìm thấy kỳ thi nào"
          description="Hãy tạo kỳ thi đầu tiên hoặc thay đổi bộ lọc tìm kiếm."
          action={isAdmin && <Button onClick={openCreate}>Tạo kỳ thi mới</Button>}
        />
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          {filtered.map((c) => {
            const isSelected = activeContest?.id === c.id;
            return (
              <Card
                key={c.id}
                className={`p-5 flex flex-col justify-between gap-4 ${
                  isSelected ? "border-[#9B3F26] ring-1 ring-[#9B3F26]/20" : ""
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-[13px] font-semibold rounded-[6px] bg-[#F3E5DD] text-[#9B3F26] px-2 py-0.5">
                          {c.code}
                        </span>
                        <span className="text-[12.5px] rounded-[6px] border border-[#DED9CE] bg-[#F8F7F2] px-2 py-0.5 text-[#78716C]">
                          {c.mode === "offline" ? "Chấm Offline" : c.mode === "online" ? "Thi Online" : "Hybrid"}
                        </span>
                        {c.is_locked && (
                          <span className="text-[12.5px] rounded-[6px] bg-[#FEF2F2] text-[#DC2626] px-2 py-0.5 font-medium">
                            Đã khóa
                          </span>
                        )}
                        {c.status === "archived" && (
                          <span className="text-[12.5px] rounded-[6px] bg-[#F5F4EF] text-[#78716C] px-2 py-0.5 font-medium">
                            Lưu trữ
                          </span>
                        )}
                      </div>
                      <h3 className="text-[18px] font-bold text-[#292524] mt-2">{c.name}</h3>
                    </div>
                    <Button
                      variant={isSelected ? "soft" : "secondary"}
                      size="sm"
                      onClick={() => {
                        setActiveContestId(c.id);
                        notify("info", `Đã chuyển kỳ thi làm việc: ${c.code}`);
                      }}
                    >
                      {isSelected ? (
                        <>
                          <CheckCircle2 className="h-4 w-4" /> Đang chọn
                        </>
                      ) : (
                        "Chọn làm việc"
                      )}
                    </Button>
                  </div>

                  {c.description && (
                    <p className="text-[14px] text-[#78716C] mt-2 line-clamp-2">{c.description}</p>
                  )}

                  <div className="mt-3 grid grid-cols-2 sm:grid-cols-3 gap-2 text-[13px] text-[#78716C] bg-[#F8F7F2] rounded-[8px] p-2.5 border border-[#DED9CE]/70">
                    <div>
                      Tổng điểm: <strong className="text-[#292524] tabular-nums">{c.total_score}</strong>
                    </div>
                    <div>
                      Chính sách:{" "}
                      <strong className="text-[#292524]">
                        {c.scoring_policy === "best_submission" ? "Điểm cao nhất" : "Bài cuối cùng"}
                      </strong>
                    </div>
                    <div>
                      Cập nhật: <strong className="text-[#292524]">{formatDateTime(c.updated_at)}</strong>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-[#DED9CE]">
                  {isAdmin && (
                    <>
                      <Button variant="secondary" size="sm" onClick={() => openEdit(c)}>
                        <Edit3 className="h-3.5 w-3.5" /> Sửa
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() =>
                          handleAction(
                            async () => {
                              await apiFetch(`/api/contests/${c.id}/clone`, { method: "POST" });
                            },
                            "Đã sao chép kỳ thi"
                          )
                        }
                      >
                        <Copy className="h-3.5 w-3.5" /> Sao chép
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() =>
                          handleAction(
                            async () => {
                              await apiFetch(`/api/contests/${c.id}/lock?locked=${!c.is_locked}`, {
                                method: "POST",
                              });
                            },
                            c.is_locked ? "Đã mở khóa kỳ thi" : "Đã khóa kỳ thi"
                          )
                        }
                      >
                        {c.is_locked ? <Unlock className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
                        {c.is_locked ? "Mở khóa" : "Khóa"}
                      </Button>
                      {c.status === "archived" ? (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() =>
                            handleAction(
                              async () => {
                                await apiFetch(`/api/contests/${c.id}/reopen`, { method: "POST" });
                              },
                              "Đã mở lại kỳ thi"
                            )
                          }
                        >
                          <RotateCcw className="h-3.5 w-3.5" /> Mở lại
                        </Button>
                      ) : (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() =>
                            handleAction(
                              async () => {
                                await apiFetch(`/api/contests/${c.id}/archive`, { method: "POST" });
                              },
                              "Đã lưu trữ kỳ thi"
                            )
                          }
                        >
                          <Archive className="h-3.5 w-3.5" /> Lưu trữ
                        </Button>
                      )}
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          setImportTargetId(c.id);
                          fileRef.current?.click();
                        }}
                      >
                        <Upload className="h-3.5 w-3.5" /> Nhập .contest/ZIP
                      </Button>
                    </>
                  )}
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => apiDownload(`/api/contests/${c.id}/export-zip`, `${c.code}_backup.zip`)}
                  >
                    <Download className="h-3.5 w-3.5" /> Xuất ZIP
                  </Button>
                  {isAdmin && (
                    confirmDeleteId === c.id ? (
                      <div className="inline-flex items-center gap-1.5 ml-auto">
                        <Button
                          variant="danger"
                          size="sm"
                          onClick={() =>
                            handleAction(async () => {
                              await apiFetch(`/api/contests/${c.id}`, { method: "DELETE" });
                              setConfirmDeleteId(null);
                            }, "Đã xóa kỳ thi")
                          }
                        >
                          Xác nhận xóa
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => setConfirmDeleteId(null)}>
                          Hủy
                        </Button>
                      </div>
                    ) : (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="ml-auto text-[#DC2626] hover:bg-[#FEF2F2]"
                        onClick={() => setConfirmDeleteId(c.id)}
                      >
                        <Trash2 className="h-3.5 w-3.5" /> Xóa
                      </Button>
                    )
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Create (2-step Wizard) / Edit Contest Drawer */}
      <Drawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        widthClass={wizardStep === 2 ? "max-w-4xl" : "max-w-2xl"}
        title={
          editing
            ? `Chỉnh sửa kỳ thi ${editing.code}`
            : wizardStep === 1
            ? "Tạo kỳ thi mới — Bước 1/2: Thông tin & Số câu"
            : `Tạo kỳ thi ${form.code || ""} — Bước 2/2: Nhập đề ${draftProblems.length} câu`
        }
        subtitle={
          editing
            ? "Cập nhật thông tin chung, thời gian, quy chế chấm và ngôn ngữ."
            : wizardStep === 1
            ? "Thiết lập thông tin kỳ thi và chọn số lượng câu hỏi trước khi nhập đề."
            : "Nhập nội dung đề, đính kèm PDF và xem trước từng câu trước khi khởi tạo kỳ thi."
        }
      >
        {!editing && (
          <div className="flex items-center gap-2 mb-5 text-[13.5px]">
            <button
              type="button"
              onClick={() => setWizardStep(1)}
              className={`inline-flex items-center gap-1.5 rounded-[8px] px-3 py-1.5 font-semibold cursor-pointer ${
                wizardStep === 1 ? "bg-[#F3E5DD] text-[#9B3F26]" : "bg-[#F8F7F2] text-[#78716C]"
              }`}
            >
              1. Thông tin & Số câu ({problemCount} câu)
            </button>
            <ArrowRight className="h-4 w-4 text-[#78716C]" />
            <button
              type="button"
              onClick={() => {
                if (form.code.trim() && form.name.trim()) {
                  syncDraftProblemsCount(problemCount, Number(form.total_score) || 20);
                  setWizardStep(2);
                }
              }}
              className={`inline-flex items-center gap-1.5 rounded-[8px] px-3 py-1.5 font-semibold cursor-pointer ${
                wizardStep === 2 ? "bg-[#F3E5DD] text-[#9B3F26]" : "bg-[#F8F7F2] text-[#78716C]"
              }`}
            >
              2. Nhập đề & Xem trước từng câu
            </button>
          </div>
        )}

        {/* STEP 1 (or Edit Contest) */}
        {(editing || wizardStep === 1) && (
          <form onSubmit={editing ? handleSave : handleGoToStep2} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className={labelClass}>Mã kỳ thi *</label>
                <input
                  required
                  value={form.code}
                  onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })}
                  className={`${inputClass} font-mono`}
                  placeholder="VD: HSG_2026"
                />
              </div>
              <div>
                <label className={labelClass}>Tổng điểm tối đa</label>
                <input
                  type="number"
                  step="0.5"
                  min="1"
                  value={form.total_score}
                  onChange={(e) => setForm({ ...form, total_score: Number(e.target.value) })}
                  className={inputClass}
                />
              </div>
            </div>

            <div>
              <label className={labelClass}>Tên kỳ thi *</label>
              <input
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className={inputClass}
                placeholder="Kỳ thi Chọn Học sinh giỏi Tin học..."
              />
            </div>

            {!editing && (
              <div className="rounded-[10px] border border-[#9B3F26]/30 bg-[#F3E5DD]/45 p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-[14.5px] font-bold text-[#9B3F26] flex items-center gap-1.5">
                    <BookOpen className="h-4 w-4" /> Số lượng câu hỏi (bài thi) trong kỳ thi *
                  </label>
                  <span className="text-[13px] text-[#78716C] tabular-nums">
                    Trung bình {(Number(form.total_score) / Math.max(1, problemCount)).toFixed(2)}đ / câu
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {[2, 3, 4, 5, 6].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => syncDraftProblemsCount(n, Number(form.total_score) || 20)}
                      className={`rounded-[8px] px-3.5 py-1.5 text-[14px] font-semibold cursor-pointer border ${
                        problemCount === n
                          ? "bg-[#9B3F26] text-white border-[#9B3F26]"
                          : "bg-white text-[#292524] border-[#DED9CE] hover:bg-[#F8F7F2]"
                      }`}
                    >
                      {n} câu
                    </button>
                  ))}
                  <div className="flex items-center gap-1.5 ml-1">
                    <span className="text-[13.5px] text-[#78716C]">Khác:</span>
                    <input
                      type="number"
                      min={1}
                      max={20}
                      value={problemCount}
                      onChange={(e) =>
                        syncDraftProblemsCount(Number(e.target.value), Number(form.total_score) || 20)
                      }
                      className="w-20 rounded-[8px] border border-[#DED9CE] bg-white px-2.5 py-1.5 text-[14px] text-center font-semibold tabular-nums"
                    />
                  </div>
                </div>
              </div>
            )}

            <div>
              <label className={labelClass}>Mô tả / Ghi chú quy chế</label>
              <textarea
                rows={2}
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                className={inputClass}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className={labelClass}>Thời gian bắt đầu</label>
                <input
                  type="datetime-local"
                  value={form.start_time}
                  onChange={(e) => setForm({ ...form, start_time: e.target.value })}
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>Thời gian kết thúc</label>
                <input
                  type="datetime-local"
                  value={form.end_time}
                  onChange={(e) => setForm({ ...form, end_time: e.target.value })}
                  className={inputClass}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className={labelClass}>Chế độ thi</label>
                <select
                  value={form.mode}
                  onChange={(e) => setForm({ ...form, mode: e.target.value as "offline" | "online" | "hybrid" })}
                  className={inputClass}
                >
                  <option value="offline">Chấm Offline (LAN)</option>
                  <option value="online">Thi Online (Internet)</option>
                  <option value="hybrid">Kết hợp (Hybrid)</option>
                </select>
              </div>
              <div>
                <label className={labelClass}>Chính sách tính điểm</label>
                <select
                  value={form.scoring_policy}
                  onChange={(e) =>
                    setForm({ ...form, scoring_policy: e.target.value as "last_submission" | "best_submission" })
                  }
                  className={inputClass}
                >
                  <option value="last_submission">Bài nộp cuối cùng</option>
                  <option value="best_submission">Điểm cao nhất</option>
                </select>
              </div>
              <div>
                <label className={labelClass}>Quy tắc đồng điểm</label>
                <select
                  value={form.tie_break_rule}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      tie_break_rule: e.target.value as "score_then_ac_tests" | "score_then_time" | "score_then_sbd",
                    })
                  }
                  className={inputClass}
                >
                  <option value="score_then_ac_tests">Điểm → Số test đạt</option>
                  <option value="score_then_time">Điểm → Tổng thời gian</option>
                  <option value="score_then_sbd">Điểm → Số báo danh</option>
                </select>
              </div>
            </div>

            <div>
              <label className={labelClass}>Ngôn ngữ lập trình được phép</label>
              <div className="flex flex-wrap gap-2">
                {ALL_LANGS.map((l) => {
                  const checked = form.allowed_languages.includes(l.code);
                  return (
                    <label
                      key={l.code}
                      className={`inline-flex items-center gap-2 rounded-[8px] border px-3 py-1.5 text-[14px] cursor-pointer ${
                        checked
                          ? "border-[#9B3F26] bg-[#F3E5DD] text-[#9B3F26] font-medium"
                          : "border-[#DED9CE] bg-white text-[#292524]"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => {
                          setForm({
                            ...form,
                            allowed_languages: checked
                              ? form.allowed_languages.filter((x) => x !== l.code)
                              : [...form.allowed_languages, l.code],
                          });
                        }}
                        className="accent-[#9B3F26]"
                      />
                      {l.label}
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2 rounded-[8px] border border-[#DED9CE] bg-[#F8F7F2] p-3.5">
              <div className="text-[14px] font-semibold text-[#292524]">Chính sách hiển thị cho thí sinh</div>
              <label className="flex items-center gap-2 text-[14px] cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.show_scoreboard}
                  onChange={(e) => setForm({ ...form, show_scoreboard: e.target.checked })}
                  className="accent-[#9B3F26]"
                />
                Cho phép thí sinh xem bảng điểm ngay cả khi chưa công bố chính thức
              </label>
              <label className="flex items-center gap-2 text-[14px] cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.show_hidden_tests}
                  onChange={(e) => setForm({ ...form, show_hidden_tests: e.target.checked })}
                  className="accent-[#9B3F26]"
                />
                Cho phép thí sinh xem Input/Output của test ẩn (mặc định: TẮT)
              </label>
            </div>

            <div className="flex items-center justify-end gap-2 pt-4 border-t border-[#DED9CE]">
              <Button type="button" variant="secondary" onClick={() => setDrawerOpen(false)}>
                Hủy
              </Button>
              {editing ? (
                <Button type="submit" loading={saving}>Lưu thay đổi</Button>
              ) : (
                <Button type="submit">
                  Tiếp tục: Nhập đề {problemCount} câu
                  <ArrowRight className="h-4 w-4" />
                </Button>
              )}
            </div>
          </form>
        )}

        {/* STEP 2: Input N problems + Preview + PDF attachment */}
        {!editing && wizardStep === 2 && currentDraft && (
          <form onSubmit={handleSave} className="space-y-4">
            {/* Problem Tabs */}
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#DED9CE]">
              <div className="flex flex-wrap gap-1.5">
                {draftProblems.map((dp, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => {
                      setActiveDraftIdx(idx);
                      setDraftPreviewMode(false);
                    }}
                    className={`rounded-[8px] px-3 py-1.5 text-[13.5px] font-semibold cursor-pointer border transition-colors ${
                      idx === activeDraftIdx
                        ? "bg-[#9B3F26] text-white border-[#9B3F26]"
                        : "bg-[#F8F7F2] text-[#292524] border-[#DED9CE] hover:bg-[#F3E5DD]"
                    }`}
                  >
                    Câu {idx + 1}: {dp.code || `BAI${idx + 1}`}
                    {dp.pdf_file ? " · PDF" : ""}
                  </button>
                ))}
              </div>
              <div className="text-[13px] text-[#78716C] tabular-nums">
                Tổng điểm các câu:{" "}
                <strong className={Math.abs(sumDraftScores - form.total_score) > 0.05 ? "text-[#D97706]" : "text-[#16A34A]"}>
                  {sumDraftScores} / {form.total_score}
                </strong>
              </div>
            </div>

            {/* Edit / Preview toggle for active problem */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1 bg-[#F8F7F2] p-1 rounded-[8px] border border-[#DED9CE]">
                <button
                  type="button"
                  onClick={() => setDraftPreviewMode(false)}
                  className={`px-3 py-1 rounded-[6px] text-[13.5px] font-medium cursor-pointer ${
                    !draftPreviewMode ? "bg-[#F3E5DD] text-[#9B3F26]" : "text-[#78716C]"
                  }`}
                >
                  Soạn thảo Câu {activeDraftIdx + 1}
                </button>
                <button
                  type="button"
                  onClick={() => setDraftPreviewMode(true)}
                  className={`px-3 py-1 rounded-[6px] text-[13.5px] font-medium cursor-pointer inline-flex items-center gap-1.5 ${
                    draftPreviewMode ? "bg-[#F3E5DD] text-[#9B3F26]" : "text-[#78716C]"
                  }`}
                >
                  <Eye className="h-3.5 w-3.5" /> Xem trước đề
                </button>
              </div>

              {currentDraft.pdf_file && (
                <Button
                  type="button"
                  variant="soft"
                  size="sm"
                  onClick={() =>
                    setLocalPdfPreview({
                      title: `${currentDraft.code} — ${currentDraft.title}`,
                      file: currentDraft.pdf_file!,
                    })
                  }
                >
                  <FileText className="h-3.5 w-3.5" /> Xem trước PDF ({currentDraft.pdf_file.name})
                </Button>
              )}
            </div>

            {draftPreviewMode ? (
              <ProblemStatementPreview
                data={{
                  ...currentDraft,
                  pdf_name: currentDraft.pdf_file?.name,
                }}
              />
            ) : (
              <div className="space-y-3.5">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className={labelClass}>Mã bài (Câu {activeDraftIdx + 1}) *</label>
                    <input
                      required
                      value={currentDraft.code}
                      onChange={(e) =>
                        updateDraftProblem(activeDraftIdx, { code: e.target.value.toUpperCase() })
                      }
                      className={`${inputClass} font-mono`}
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className={labelClass}>Tên bài thi *</label>
                    <input
                      required
                      value={currentDraft.title}
                      onChange={(e) => updateDraftProblem(activeDraftIdx, { title: e.target.value })}
                      className={inputClass}
                      placeholder="VD: Tổng dãy số nguyên"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>
                    <label className={labelClass}>Điểm tối đa</label>
                    <input
                      type="number"
                      step="0.25"
                      value={currentDraft.max_score}
                      onChange={(e) =>
                        updateDraftProblem(activeDraftIdx, { max_score: Number(e.target.value) })
                      }
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className={labelClass}>Thời gian (ms)</label>
                    <input
                      type="number"
                      step="100"
                      value={currentDraft.time_limit_ms}
                      onChange={(e) =>
                        updateDraftProblem(activeDraftIdx, { time_limit_ms: Number(e.target.value) })
                      }
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className={labelClass}>Bộ nhớ (MB)</label>
                    <input
                      type="number"
                      step="32"
                      value={currentDraft.memory_limit_mb}
                      onChange={(e) =>
                        updateDraftProblem(activeDraftIdx, { memory_limit_mb: Number(e.target.value) })
                      }
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className={labelClass}>Kiểu I/O</label>
                    <select
                      value={currentDraft.io_mode}
                      onChange={(e) =>
                        updateDraftProblem(activeDraftIdx, {
                          io_mode: e.target.value as "file" | "stdio",
                        })
                      }
                      className={inputClass}
                    >
                      <option value="file">File (.INP/.OUT)</option>
                      <option value="stdio">Standard I/O</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className={labelClass}>Phương thức chấm (Checker)</label>
                    <select
                      value={currentDraft.checker_type}
                      onChange={(e) =>
                        updateDraftProblem(activeDraftIdx, { checker_type: e.target.value })
                      }
                      className={inputClass}
                    >
                      {Object.entries(CHECKER_LABELS).map(([k, v]) => (
                        <option key={k} value={k}>{v}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className={labelClass}>Đính kèm đề thi PDF (tùy chọn)</label>
                    <input
                      type="file"
                      accept=".pdf"
                      onChange={(e) =>
                        updateDraftProblem(activeDraftIdx, {
                          pdf_file: e.target.files?.[0] || null,
                        })
                      }
                      className={`${inputClass} py-1.5 text-[13.5px]`}
                    />
                  </div>
                </div>

                <div>
                  <label className={labelClass}>Nội dung đề bài (Markdown + Ký hiệu toán học)</label>
                  <MathMarkdownEditor
                    rows={4}
                    value={currentDraft.statement_md}
                    onChange={(val) =>
                      updateDraftProblem(activeDraftIdx, { statement_md: val })
                    }
                    placeholder="Nhập đề bài (có thể bấm các nút ≤, ≥, xⁿ, ∑... ở trên) hoặc đính kèm file PDF..."
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className={labelClass}>Mô tả Input</label>
                    <MathMarkdownEditor
                      rows={2}
                      compact
                      value={currentDraft.input_desc}
                      onChange={(val) =>
                        updateDraftProblem(activeDraftIdx, { input_desc: val })
                      }
                    />
                  </div>
                  <div>
                    <label className={labelClass}>Mô tả Output</label>
                    <MathMarkdownEditor
                      rows={2}
                      compact
                      value={currentDraft.output_desc}
                      onChange={(val) =>
                        updateDraftProblem(activeDraftIdx, { output_desc: val })
                      }
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className={labelClass}>Ví dụ Input</label>
                    <textarea
                      rows={2}
                      value={currentDraft.sample_in}
                      onChange={(e) =>
                        updateDraftProblem(activeDraftIdx, { sample_in: e.target.value })
                      }
                      className={`${inputClass} font-mono text-[13px]`}
                    />
                  </div>
                  <div>
                    <label className={labelClass}>Ví dụ Output</label>
                    <textarea
                      rows={2}
                      value={currentDraft.sample_out}
                      onChange={(e) =>
                        updateDraftProblem(activeDraftIdx, { sample_out: e.target.value })
                      }
                      className={`${inputClass} font-mono text-[13px]`}
                    />
                  </div>
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-4 border-t border-[#DED9CE]">
              <Button type="button" variant="secondary" onClick={() => setWizardStep(1)}>
                <ArrowLeft className="h-4 w-4" /> Quay lại Bước 1
              </Button>
              <div className="flex items-center gap-2">
                {activeDraftIdx < draftProblems.length - 1 && (
                  <Button
                    type="button"
                    variant="soft"
                    onClick={() => {
                      setActiveDraftIdx((i) => i + 1);
                      setDraftPreviewMode(false);
                    }}
                  >
                    Sang Câu {activeDraftIdx + 2} <ArrowRight className="h-4 w-4" />
                  </Button>
                )}
                <Button type="submit" loading={saving}>
                  Tạo kỳ thi & {draftProblems.length} bài thi
                </Button>
              </div>
            </div>
          </form>
        )}
      </Drawer>

      <PdfPreviewDrawer
        open={Boolean(localPdfPreview)}
        onClose={() => setLocalPdfPreview(null)}
        title={localPdfPreview?.title || ""}
        localFile={localPdfPreview?.file || null}
      />
    </div>
  );
}
