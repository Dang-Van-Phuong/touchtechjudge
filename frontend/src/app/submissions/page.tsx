"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  FileCode2,
  Upload,
  FolderUp,
  Send,
  Search,
  Eye,
  Download,
  CheckCircle2,
  AlertTriangle,
  Copy,
} from "lucide-react";
import { apiDownload, apiFetch, formatDateTime } from "@/lib/api";
import type { Contestant, Problem, SubmissionItem } from "@/lib/types";
import { LANG_LABELS } from "@/lib/verdicts";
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
  VerdictBadge,
  inputClass,
  labelClass,
} from "@/components/ui/Primitives";
import { SubmissionDetailDrawer } from "@/components/features/SubmissionDetailDrawer";

export default function SubmissionsPage() {
  const { activeContest } = useContest();
  const { user, hasRole } = useAuth();
  const { notify } = useToast();
  const isTeacher = hasRole("teacher");

  const [subs, setSubs] = useState<SubmissionItem[]>([]);
  const [problems, setProblems] = useState<Problem[]>([]);
  const [contestants, setContestants] = useState<Contestant[]>([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState("");
  const [problemFilter, setProblemFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [langFilter, setLangFilter] = useState("");
  const [detailSubId, setDetailSubId] = useState<string | null>(null);
  const [submitDrawer, setSubmitDrawer] = useState(false);
  const [importReport, setImportReport] = useState<{
    submissions_imported: number;
    duplicates_detected: string[];
    unmatched_files: string[];
    warnings: string[];
  } | null>(null);

  const zipRef = useRef<HTMLInputElement>(null);
  const folderRef = useRef<HTMLInputElement>(null);

  const [onlineForm, setOnlineForm] = useState({
    problem_id: "",
    contestant_id: "",
    language_code: "cpp",
    source_code: "",
    auto_judge: true,
  });
  const [submittingOnline, setSubmittingOnline] = useState(false);

  const load = useCallback(async () => {
    if (!activeContest) {
      setSubs([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const qs = new URLSearchParams({ contest_id: activeContest.id });
      if (search.trim()) qs.set("search", search.trim());
      if (problemFilter) qs.set("problem_id", problemFilter);
      if (statusFilter) qs.set("status_filter", statusFilter);
      if (langFilter) qs.set("language_code", langFilter);

      const [sList, pList] = await Promise.all([
        apiFetch<SubmissionItem[]>(`/api/submissions?${qs.toString()}`),
        apiFetch<Problem[]>(`/api/contests/${activeContest.id}/problems`),
      ]);
      setSubs(sList);
      setProblems(pList);
      if (pList.length > 0 && !onlineForm.problem_id) {
        setOnlineForm((f) => ({ ...f, problem_id: pList[0].id }));
      }

      if (isTeacher) {
        const cList = await apiFetch<Contestant[]>(`/api/contests/${activeContest.id}/contestants`);
        setContestants(cList);
        if (cList.length > 0 && !onlineForm.contestant_id) {
          setOnlineForm((f) => ({ ...f, contestant_id: cList[0].id }));
        }
      }
    } catch (err) {
      notify("error", "Không thể tải danh sách bài nộp", err instanceof Error ? err.message : "");
    } finally {
      setLoading(false);
    }
  }, [activeContest, search, problemFilter, statusFilter, langFilter, isTeacher, notify]);

  useEffect(() => {
    load();
  }, [load]);

  const handleUploadZip = async (file: File) => {
    if (!activeContest) return;
    const fd = new FormData();
    fd.append("contest_id", activeContest.id);
    fd.append("file", file);
    try {
      const res = await apiFetch<{
        submissions_imported: number;
        duplicates_detected: string[];
        unmatched_files: string[];
        warnings: string[];
      }>("/api/submissions/import-zip", { method: "POST", body: fd });
      setImportReport(res);
      notify("success", `Đã nhập ${res.submissions_imported} bài làm từ ZIP`);
      load();
    } catch (err) {
      notify("error", "Nhập bài làm ZIP thất bại", err instanceof Error ? err.message : "");
    }
  };

  const handleUploadFolder = async (files: FileList) => {
    if (!activeContest || files.length === 0) return;
    const fd = new FormData();
    fd.append("contest_id", activeContest.id);
    Array.from(files).forEach((f) => {
      fd.append("files", f);
      const rel = (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name;
      fd.append("relative_paths", rel);
    });
    try {
      const res = await apiFetch<{
        submissions_imported: number;
        duplicates_detected: string[];
        unmatched_files: string[];
        warnings: string[];
      }>("/api/submissions/import-folder", { method: "POST", body: fd });
      setImportReport(res);
      notify("success", `Đã nhập ${res.submissions_imported} bài làm từ thư mục Contestants/`);
      load();
    } catch (err) {
      notify("error", "Nhập thư mục bài làm thất bại", err instanceof Error ? err.message : "");
    }
  };

  if (!activeContest) {
    return (
      <EmptyState
        icon={<FileCode2 className="h-6 w-6" />}
        title="Chưa chọn kỳ thi"
        description="Vui lòng chọn kỳ thi để quản lý hoặc nộp bài làm."
      />
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Quản lý bài nộp"
        subtitle="Hỗ trợ nhập thư mục Contestants/SBD001 chuẩn Themis, nhập ZIP và nộp bài trực tuyến. Không ghi đè bài làm gốc."
        actions={
          <>
            {isTeacher && (
              <>
                <Button variant="secondary" size="sm" onClick={() => folderRef.current?.click()}>
                  <FolderUp className="h-4 w-4" /> Nhập thư mục Contestants/
                </Button>
                <Button variant="secondary" size="sm" onClick={() => zipRef.current?.click()}>
                  <Upload className="h-4 w-4" /> Nhập file ZIP
                </Button>
              </>
            )}
            <Button size="sm" onClick={() => setSubmitDrawer(true)}>
              <Send className="h-4 w-4" /> Nộp bài trực tuyến
            </Button>
          </>
        }
      />

      <input
        ref={zipRef}
        type="file"
        accept=".zip"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleUploadZip(f);
          e.target.value = "";
        }}
      />
      <input
        ref={folderRef}
        type="file"
        multiple
        // @ts-expect-error webkitdirectory
        webkitdirectory=""
        className="hidden"
        onChange={(e) => {
          if (e.target.files) handleUploadFolder(e.target.files);
          e.target.value = "";
        }}
      />

      {importReport && (
        <Card className="p-4 border-[#DED9CE] bg-[#F8F7F2] text-[14px] space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-[#16A34A]">
              Đã nạp {importReport.submissions_imported} bài làm mới (bài gốc được bảo toàn nguyên vẹn).
            </span>
            <Button variant="ghost" size="sm" onClick={() => setImportReport(null)}>Đóng</Button>
          </div>
          {importReport.duplicates_detected.length > 0 && (
            <div className="text-[#D97706]">
              Bài nộp trùng nội dung: {importReport.duplicates_detected.slice(0, 5).join(", ")}
            </div>
          )}
          {importReport.unmatched_files.length > 0 && (
            <div className="text-[#DC2626]">
              Tệp sai tên / không khớp mã bài: {importReport.unmatched_files.slice(0, 5).join(", ")}
            </div>
          )}
        </Card>
      )}

      {/* Filters */}
      <Card className="p-4 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="h-4 w-4 text-[#78716C] absolute left-3 top-3" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm theo SBD, họ tên, mã bài, tên file..."
            className={`${inputClass} pl-9`}
          />
        </div>
        <select
          value={problemFilter}
          onChange={(e) => setProblemFilter(e.target.value)}
          className="rounded-[8px] border border-[#DED9CE] bg-white px-3 py-2 text-[14px]"
        >
          <option value="">Tất cả bài thi</option>
          {problems.map((p) => (
            <option key={p.id} value={p.id}>{p.code}</option>
          ))}
        </select>
        <select
          value={langFilter}
          onChange={(e) => setLangFilter(e.target.value)}
          className="rounded-[8px] border border-[#DED9CE] bg-white px-3 py-2 text-[14px]"
        >
          <option value="">Tất cả ngôn ngữ</option>
          {Object.entries(LANG_LABELS).map(([k, v]) => (
            <option key={k} value={k}>{v}</option>
          ))}
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-[8px] border border-[#DED9CE] bg-white px-3 py-2 text-[14px]"
        >
          <option value="">Tất cả trạng thái</option>
          {["AC", "PC", "WA", "TLE", "MLE", "RE", "CE", "PE", "IE", "Pending", "Judging"].map((st) => (
            <option key={st} value={st}>{st}</option>
          ))}
        </select>
      </Card>

      {loading ? (
        <LoadingState />
      ) : subs.length === 0 ? (
        <EmptyState
          icon={<FileCode2 className="h-6 w-6" />}
          title="Chưa có bài nộp nào"
          description="Nhập thư mục Contestants/ của Themis hoặc bấm Nộp bài trực tuyến."
          action={<Button onClick={() => setSubmitDrawer(true)}>Nộp bài trực tuyến</Button>}
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto max-h-[580px]">
            <table className="w-full text-[14.5px] border-collapse">
              <thead className="sticky top-0 z-10 bg-[#F8F7F2] border-b border-[#DED9CE]">
                <tr className="text-left text-[#78716C]">
                  <th className="py-3 px-4 font-semibold">Thí sinh</th>
                  <th className="py-3 px-3 font-semibold">Bài thi / File</th>
                  <th className="py-3 px-3 font-semibold">Ngôn ngữ</th>
                  <th className="py-3 px-3 font-semibold">Trạng thái</th>
                  <th className="py-3 px-3 font-semibold text-right">Điểm</th>
                  <th className="py-3 px-3 font-semibold text-right">Thời gian</th>
                  <th className="py-3 px-3 font-semibold">Thời điểm nộp</th>
                  <th className="py-3 px-4 font-semibold text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DED9CE]">
                {subs.map((s) => (
                  <tr key={s.id} className="hover:bg-[#F8F7F2]/60">
                    <td className="py-2.5 px-4">
                      <div className="font-mono font-semibold text-[#9B3F26]">{s.sbd}</div>
                      <div className="text-[13px] text-[#78716C]">{s.contestant_name}</div>
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono font-semibold text-[#292524]">{s.problem_code}</span>
                        {s.is_selected_for_grading && (
                          <span
                            title="Bài được chọn chấm chính thức"
                            className="inline-flex items-center gap-0.5 rounded bg-[#ECFDF3] text-[#16A34A] px-1.5 py-0.5 text-[11px] font-semibold"
                          >
                            <CheckCircle2 className="h-3 w-3" /> Chính thức
                          </span>
                        )}
                        {s.is_stale && (
                          <span
                            title="Kết quả cũ chưa khớp cấu hình/test mới"
                            className="inline-flex items-center gap-0.5 rounded bg-[#FFFBEB] text-[#D97706] px-1.5 py-0.5 text-[11px] font-semibold"
                          >
                            <AlertTriangle className="h-3 w-3" /> Cần chấm lại
                          </span>
                        )}
                        {s.is_duplicate_hash && isTeacher && (
                          <span
                            title="Phát hiện trùng mã băm SHA-256 với bài nộp khác"
                            className="inline-flex items-center gap-0.5 rounded bg-[#F3E5DD] text-[#9B3F26] px-1.5 py-0.5 text-[11px]"
                          >
                            <Copy className="h-3 w-3" /> Trùng mã
                          </span>
                        )}
                      </div>
                      <div className="text-[12.5px] font-mono text-[#78716C]">{s.original_filename}</div>
                    </td>
                    <td className="py-2.5 px-3 text-[#292524]">
                      {LANG_LABELS[s.language_code] || s.language_code}
                    </td>
                    <td className="py-2.5 px-3">
                      <VerdictBadge verdict={s.status} compact />
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums font-bold text-[#292524]">
                      {s.score.toFixed(2)}{" "}
                      <span className="font-normal text-[#78716C] text-[13px]">/ {s.max_score}</span>
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums text-[#78716C]">
                      {s.max_time_ms} ms
                    </td>
                    <td className="py-2.5 px-3 text-[13px] text-[#78716C] tabular-nums">
                      {formatDateTime(s.submitted_at)}
                    </td>
                    <td className="py-2.5 px-4 text-right space-x-1">
                      <Button variant="soft" size="sm" onClick={() => setDetailSubId(s.id)}>
                        <Eye className="h-3.5 w-3.5" /> Chi tiết
                      </Button>
                      {isTeacher && !s.is_selected_for_grading && (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={async () => {
                            await apiFetch(`/api/submissions/${s.id}/select`, { method: "POST" });
                            notify("success", "Đã chọn bài nộp làm bài chấm chính thức");
                            load();
                          }}
                        >
                          Chọn chấm
                        </Button>
                      )}
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => apiDownload(`/api/submissions/${s.id}/download`, s.original_filename)}
                        title="Tải xuống mã nguồn"
                      >
                        <Download className="h-4 w-4" />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Online Submit Drawer */}
      <Drawer
        open={submitDrawer}
        onClose={() => setSubmitDrawer(false)}
        widthClass="max-w-3xl"
        title="Nộp bài trực tuyến"
        subtitle={
          user?.role === "contestant"
            ? `Thí sinh: ${user.full_name} (${user.contestant_sbd || user.username})`
            : "Nộp mã nguồn và đưa trực tiếp vào hàng đợi chấm thực tế."
        }
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setSubmittingOnline(true);
            try {
              await apiFetch("/api/submissions/online", {
                method: "POST",
                body: JSON.stringify({
                  contest_id: activeContest.id,
                  problem_id: onlineForm.problem_id,
                  contestant_id: isTeacher ? onlineForm.contestant_id : null,
                  language_code: onlineForm.language_code,
                  source_code: onlineForm.source_code,
                  auto_judge: onlineForm.auto_judge,
                }),
              });
              notify("success", "Đã nộp bài thành công!", "Bài làm đã được chuyển vào hàng đợi chấm.");
              setSubmitDrawer(false);
              setOnlineForm((f) => ({ ...f, source_code: "" }));
              setTimeout(load, 800);
            } catch (err) {
              notify("error", "Nộp bài thất bại", err instanceof Error ? err.message : "");
            } finally {
              setSubmittingOnline(false);
            }
          }}
          className="space-y-4"
        >
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {isTeacher && (
              <div>
                <label className={labelClass}>Thí sinh *</label>
                <select
                  required
                  value={onlineForm.contestant_id}
                  onChange={(e) => setOnlineForm({ ...onlineForm, contestant_id: e.target.value })}
                  className={inputClass}
                >
                  {contestants.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.sbd} · {c.full_name}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div>
              <label className={labelClass}>Bài thi *</label>
              <select
                required
                value={onlineForm.problem_id}
                onChange={(e) => setOnlineForm({ ...onlineForm, problem_id: e.target.value })}
                className={inputClass}
              >
                {problems.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.code} · {p.title}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelClass}>Ngôn ngữ *</label>
              <select
                value={onlineForm.language_code}
                onChange={(e) => setOnlineForm({ ...onlineForm, language_code: e.target.value })}
                className={inputClass}
              >
                <option value="cpp">C++ (GCC)</option>
                <option value="c">C (GCC)</option>
                <option value="python3">Python 3</option>
                <option value="pascal">Free Pascal (FPC)</option>
                <option value="java">Java (OpenJDK 21)</option>
                <option value="output_only">Output-only</option>
              </select>
            </div>
          </div>

          <div>
            <label className={labelClass}>Mã nguồn chương trình *</label>
            <textarea
              required
              rows={14}
              value={onlineForm.source_code}
              onChange={(e) => setOnlineForm({ ...onlineForm, source_code: e.target.value })}
              className={`${inputClass} font-mono text-[13.5px]`}
              placeholder="Dán mã nguồn tại đây..."
            />
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-[#DED9CE]">
            <label className="flex items-center gap-2 text-[14px] cursor-pointer">
              <input
                type="checkbox"
                checked={onlineForm.auto_judge}
                onChange={(e) => setOnlineForm({ ...onlineForm, auto_judge: e.target.checked })}
                className="accent-[#9B3F26]"
              />
              Tự động chấm ngay sau khi nộp
            </label>
            <div className="flex gap-2">
              <Button type="button" variant="secondary" onClick={() => setSubmitDrawer(false)}>Hủy</Button>
              <Button type="submit" loading={submittingOnline}>
                <Send className="h-4 w-4" /> Gửi bài nộp
              </Button>
            </div>
          </div>
        </form>
      </Drawer>

      <SubmissionDetailDrawer
        submissionId={detailSubId}
        onClose={() => setDetailSubId(null)}
        onRejudged={load}
      />
    </div>
  );
}
