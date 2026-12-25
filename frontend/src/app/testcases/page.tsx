"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  FlaskConical,
  Upload,
  Plus,
  Eye,
  Trash2,
  AlertTriangle,
  CheckCircle2,
  Wand2,
  Play,
  Sliders,
  FolderUp,
  Layers,
} from "lucide-react";
import { apiFetch, formatBytes } from "@/lib/api";
import type { Problem, Subtask, TestCase } from "@/lib/types";
import { useContest } from "@/contexts/ContestContext";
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

interface TestBundle {
  problem: {
    id: string;
    code: string;
    title: string;
    max_score: number;
    time_limit_ms: number;
    memory_limit_mb: number;
    test_version: number;
  };
  total_test_score: number;
  score_mismatch: boolean;
  duplicates: string[];
  missing_io: string[];
  subtasks: Subtask[];
  test_cases: TestCase[];
}

export default function TestCasesPage() {
  const { activeContest } = useContest();
  const { notify } = useToast();

  const [problems, setProblems] = useState<Problem[]>([]);
  const [selectedProbId, setSelectedProbId] = useState<string>("");
  const [bundle, setBundle] = useState<TestBundle | null>(null);
  const [loading, setLoading] = useState(true);

  const [addDrawer, setAddDrawer] = useState(false);
  const [ioDrawer, setIoDrawer] = useState<{
    id: string;
    name: string;
    input_content: string;
    output_content: string;
    input_size: number;
    output_size: number;
  } | null>(null);
  const [genDrawer, setGenDrawer] = useState(false);
  const [subtaskDrawer, setSubtaskDrawer] = useState(false);
  const [validationRes, setValidationRes] = useState<{
    ok: boolean;
    passed: number;
    total: number;
    error?: string;
    results?: Array<{ test_name: string; verdict: string; time_ms: number; message: string }>;
  } | null>(null);
  const [runningStd, setRunningStd] = useState(false);
  const [dragOver, setDragOver] = useState(false);

  const zipRef = useRef<HTMLInputElement>(null);
  const folderRef = useRef<HTMLInputElement>(null);

  const [newTest, setNewTest] = useState({
    name: "TEST05",
    input_content: "",
    output_content: "",
    score: 1,
    is_sample: false,
    is_hidden: true,
    subtask_id: "",
  });

  const [newSubtask, setNewSubtask] = useState({
    code: "SUB1",
    name: "Subtask 1",
    points: 5,
    scoring_mode: "all_or_nothing",
  });

  const [genForm, setGenForm] = useState({
    generator_lang: "python3",
    generator_code: `import sys, random\nseed = int(sys.argv[1]) if len(sys.argv) > 1 else 1\nrandom.seed(seed)\nn = random.randint(5, 20)\narr = [random.randint(-100, 100) for _ in range(n)]\nprint(n)\nprint(*arr)\n`,
    count: 3,
    name_prefix: "GEN",
    start_index: 1,
    score_per_test: 1,
    auto_generate_outputs: true,
  });

  const loadProblems = useCallback(async () => {
    if (!activeContest) {
      setProblems([]);
      setBundle(null);
      setLoading(false);
      return;
    }
    const list = await apiFetch<Problem[]>(`/api/contests/${activeContest.id}/problems`);
    setProblems(list);
    if (list.length > 0 && !list.some((p) => p.id === selectedProbId)) {
      setSelectedProbId(list[0].id);
    } else if (list.length === 0) {
      setSelectedProbId("");
      setBundle(null);
      setLoading(false);
    }
  }, [activeContest, selectedProbId]);

  const loadTests = useCallback(async () => {
    if (!activeContest || !selectedProbId) return;
    setLoading(true);
    try {
      const data = await apiFetch<TestBundle>(
        `/api/contests/${activeContest.id}/testcases/problems/${selectedProbId}`
      );
      setBundle(data);
    } catch (err) {
      notify("error", "Không thể tải bộ test", err instanceof Error ? err.message : "");
    } finally {
      setLoading(false);
    }
  }, [activeContest, selectedProbId, notify]);

  useEffect(() => {
    loadProblems();
  }, [loadProblems]);

  useEffect(() => {
    if (selectedProbId) loadTests();
  }, [selectedProbId, loadTests]);

  const uploadZip = async (file: File, attachToSelected: boolean) => {
    if (!activeContest) return;
    const fd = new FormData();
    fd.append("file", file);
    if (attachToSelected && selectedProbId) {
      fd.append("problem_id", selectedProbId);
    }
    try {
      const rep = await apiFetch<{ tests_imported: number; warnings: string[] }>(
        `/api/contests/${activeContest.id}/testcases/import-zip`,
        { method: "POST", body: fd }
      );
      notify(
        "success",
        `Đã nhập ${rep.tests_imported} test từ ZIP`,
        rep.warnings?.length ? `${rep.warnings.length} cảnh báo cấu trúc` : undefined
      );
      await loadProblems();
      await loadTests();
    } catch (err) {
      notify("error", "Nhập bộ test ZIP thất bại", err instanceof Error ? err.message : "");
    }
  };

  const uploadFolder = async (files: FileList) => {
    if (!activeContest || files.length === 0) return;
    const fd = new FormData();
    Array.from(files).forEach((f) => {
      fd.append("files", f);
      const rel = (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name;
      fd.append("relative_paths", rel);
    });
    try {
      const rep = await apiFetch<{ tests_imported: number }>(
        `/api/contests/${activeContest.id}/testcases/import-folder`,
        { method: "POST", body: fd }
      );
      notify("success", `Đã nhập ${rep.tests_imported} test từ thư mục Themis`);
      await loadProblems();
      await loadTests();
    } catch (err) {
      notify("error", "Nhập thư mục bộ test thất bại", err instanceof Error ? err.message : "");
    }
  };

  const handleViewIo = async (tc: TestCase) => {
    if (!activeContest || !selectedProbId) return;
    try {
      const data = await apiFetch<{
        id: string;
        name: string;
        input_content: string;
        output_content: string;
        input_size: number;
        output_size: number;
      }>(`/api/contests/${activeContest.id}/testcases/problems/${selectedProbId}/${tc.id}/io`);
      setIoDrawer(data);
    } catch (err) {
      notify("error", "Không đọc được nội dung IO", err instanceof Error ? err.message : "");
    }
  };

  if (!activeContest) {
    return (
      <EmptyState
        icon={<FlaskConical className="h-6 w-6" />}
        title="Chưa chọn kỳ thi"
        description="Vui lòng chọn kỳ thi để quản lý bộ test."
      />
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Quản lý bộ test"
        subtitle="Tương thích cấu trúc Tasks/BAI1/TEST01 của Themis · Hỗ trợ Subtask, sinh test và kiểm thử lời giải chuẩn."
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={() => folderRef.current?.click()}>
              <FolderUp className="h-4 w-4" /> Tải thư mục Tasks/
            </Button>
            <Button variant="secondary" size="sm" onClick={() => zipRef.current?.click()}>
              <Upload className="h-4 w-4" /> Nhập file ZIP
            </Button>
            {selectedProbId && (
              <>
                <Button variant="soft" size="sm" onClick={() => setGenDrawer(true)}>
                  <Wand2 className="h-4 w-4" /> Sinh test
                </Button>
                <Button size="sm" onClick={() => setAddDrawer(true)}>
                  <Plus className="h-4 w-4" /> Thêm test
                </Button>
              </>
            )}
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
          if (f) uploadZip(f, false);
          e.target.value = "";
        }}
      />
      <input
        ref={folderRef}
        type="file"
        multiple
        // @ts-expect-error webkitdirectory is standard in Chromium/Firefox/Safari
        webkitdirectory=""
        className="hidden"
        onChange={(e) => {
          if (e.target.files) uploadFolder(e.target.files);
          e.target.value = "";
        }}
      />

      {/* Drag & drop zone + Problem selector */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <Card className="lg:col-span-5 p-4">
          <label className={labelClass}>Chọn bài thi</label>
          <select
            value={selectedProbId}
            onChange={(e) => {
              setSelectedProbId(e.target.value);
              setValidationRes(null);
            }}
            className={inputClass}
          >
            {problems.length === 0 && <option value="">Chưa có bài thi</option>}
            {problems.map((p) => (
              <option key={p.id} value={p.id}>
                [{p.code}] {p.title} ({p.test_count} test · {p.max_score}đ)
              </option>
            ))}
          </select>
        </Card>

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            const f = e.dataTransfer.files?.[0];
            if (f && f.name.toLowerCase().endsWith(".zip")) {
              uploadZip(f, false);
            } else {
              notify("warning", "Vui lòng kéo thả tệp ZIP chứa bộ test Themis");
            }
          }}
          className={`lg:col-span-7 rounded-[12px] border-2 border-dashed p-4 flex items-center justify-between gap-4 transition-colors ${
            dragOver
              ? "border-[#9B3F26] bg-[#F3E5DD]/60"
              : "border-[#DED9CE] bg-white"
          }`}
        >
          <div className="text-[14px]">
            <div className="font-semibold text-[#292524]">
              Kéo thả file ZIP bộ test chuẩn Themis vào đây
            </div>
            <div className="text-[#78716C] text-[13px]">
              Tự động nhận diện mã bài, thư mục TEST01/TEST02, tệp .INP/.OUT và kiểm tra Zip Slip / Zip Bomb.
            </div>
          </div>
          <Button variant="secondary" size="sm" onClick={() => zipRef.current?.click()}>
            Chọn tệp ZIP
          </Button>
        </div>
      </div>

      {loading ? (
        <LoadingState />
      ) : !bundle ? (
        <EmptyState
          icon={<FlaskConical className="h-6 w-6" />}
          title="Chưa có dữ liệu bộ test"
          description="Tạo bài thi hoặc kéo thả file ZIP bộ test Themis để bắt đầu."
        />
      ) : (
        <>
          {/* Warnings strip */}
          {(bundle.score_mismatch || bundle.duplicates.length > 0 || bundle.missing_io.length > 0) && (
            <Card className="p-4 border-[#FDE68A] bg-[#FFFBEB] space-y-1.5 text-[14px] text-[#92400e]">
              {bundle.score_mismatch && (
                <div className="flex items-center gap-2 font-medium">
                  <AlertTriangle className="h-4 w-4 text-[#D97706] shrink-0" />
                  Cảnh báo: Tổng điểm các test ({bundle.total_test_score}) không khớp điểm tối đa bài thi ({bundle.problem.max_score}).
                </div>
              )}
              {bundle.missing_io.map((m, i) => (
                <div key={i}>• Thiếu dữ liệu: {m}</div>
              ))}
              {bundle.duplicates.map((d, i) => (
                <div key={i}>• Trùng dữ liệu: {d}</div>
              ))}
            </Card>
          )}

          {/* Action toolbar */}
          <Card className="p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3 text-[14px]">
              <span>
                Tổng test: <strong className="tabular-nums">{bundle.test_cases.length}</strong>
              </span>
              <span>
                Tổng điểm test:{" "}
                <strong className={bundle.score_mismatch ? "text-[#D97706]" : "text-[#16A34A]"}>
                  {bundle.total_test_score} / {bundle.problem.max_score}
                </strong>
              </span>
              <span>
                Subtasks: <strong>{bundle.subtasks.length}</strong>
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button variant="secondary" size="sm" onClick={() => setSubtaskDrawer(true)}>
                <Layers className="h-4 w-4" /> Subtasks
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={async () => {
                  await apiFetch(
                    `/api/contests/${activeContest.id}/testcases/problems/${selectedProbId}/bulk-config`,
                    { method: "POST", body: JSON.stringify({ distribute_evenly: true }) }
                  );
                  notify("success", "Đã chia đều điểm tối đa cho toàn bộ test");
                  loadTests();
                }}
              >
                <Sliders className="h-4 w-4" /> Chia đều điểm
              </Button>
              <Button
                variant="secondary"
                size="sm"
                loading={runningStd}
                onClick={async () => {
                  setRunningStd(true);
                  try {
                    const r = await apiFetch<{ ok: boolean; generated: number; error?: string }>(
                      `/api/contests/${activeContest.id}/testcases/problems/${selectedProbId}/generate-outputs`,
                      { method: "POST" }
                    );
                    if (r.ok) notify("success", `Đã sinh ${r.generated} tệp Output từ lời giải chuẩn`);
                    else notify("warning", "Sinh Output có lỗi", r.error);
                    loadTests();
                  } finally {
                    setRunningStd(false);
                  }
                }}
              >
                Sinh Output từ giải chuẩn
              </Button>
              <Button
                variant="soft"
                size="sm"
                loading={runningStd}
                onClick={async () => {
                  setRunningStd(true);
                  try {
                    const r = await apiFetch<{
                      ok: boolean;
                      passed: number;
                      total: number;
                      error?: string;
                      results?: Array<{ test_name: string; verdict: string; time_ms: number; message: string }>;
                    }>(
                      `/api/contests/${activeContest.id}/testcases/problems/${selectedProbId}/validate-standard`,
                      { method: "POST" }
                    );
                    setValidationRes(r);
                    notify(
                      r.ok ? "success" : "warning",
                      r.ok ? `Lời giải chuẩn ĐẠT ${r.passed}/${r.total} test` : `Kiểm thử lời giải chuẩn: ${r.passed}/${r.total}`,
                      r.error
                    );
                  } finally {
                    setRunningStd(false);
                  }
                }}
              >
                <Play className="h-4 w-4" /> Kiểm thử lời giải chuẩn
              </Button>
            </div>
          </Card>

          {validationRes && (
            <Card className="p-4">
              <div className="flex items-center justify-between mb-2">
                <div className="font-semibold flex items-center gap-2">
                  <CheckCircle2 className={`h-5 w-5 ${validationRes.ok ? "text-[#16A34A]" : "text-[#D97706]"}`} />
                  Kết quả kiểm thử lời giải chuẩn: {validationRes.passed}/{validationRes.total} test AC
                </div>
                <Button variant="ghost" size="sm" onClick={() => setValidationRes(null)}>Đóng</Button>
              </div>
              {validationRes.error && <p className="text-[14px] text-[#DC2626] mb-2">{validationRes.error}</p>}
              {validationRes.results && (
                <div className="flex flex-wrap gap-2">
                  {validationRes.results.map((r) => (
                    <div
                      key={r.test_name}
                      className="rounded-[8px] border border-[#DED9CE] bg-[#F8F7F2] px-2.5 py-1.5 text-[13px] flex items-center gap-2"
                    >
                      <span className="font-mono font-medium">{r.test_name}</span>
                      <VerdictBadge verdict={r.verdict} compact />
                      <span className="text-[#78716C] tabular-nums">{r.time_ms}ms</span>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          )}

          {/* Test Cases Table */}
          <Card className="overflow-hidden">
            <div className="overflow-x-auto max-h-[540px]">
              <table className="w-full text-[14.5px] border-collapse">
                <thead className="sticky top-0 z-10 bg-[#F8F7F2] border-b border-[#DED9CE]">
                  <tr className="text-left text-[#78716C]">
                    <th className="py-3 px-4 font-semibold">Tên test</th>
                    <th className="py-3 px-3 font-semibold">Subtask</th>
                    <th className="py-3 px-3 font-semibold text-right">Điểm</th>
                    <th className="py-3 px-3 font-semibold">Input / Output</th>
                    <th className="py-3 px-3 font-semibold">Phân loại</th>
                    <th className="py-3 px-4 font-semibold text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DED9CE]">
                  {bundle.test_cases.map((tc) => {
                    const st = bundle.subtasks.find((s) => s.id === tc.subtask_id);
                    return (
                      <tr key={tc.id} className="hover:bg-[#F8F7F2]/60">
                        <td className="py-2.5 px-4 font-mono font-semibold text-[#292524]">{tc.name}</td>
                        <td className="py-2.5 px-3 text-[#78716C]">
                          <select
                            value={tc.subtask_id || ""}
                            onChange={async (e) => {
                              await apiFetch(
                                `/api/contests/${activeContest.id}/testcases/problems/${selectedProbId}/${tc.id}`,
                                {
                                  method: "PATCH",
                                  body: JSON.stringify({ subtask_id: e.target.value || null }),
                                }
                              );
                              loadTests();
                            }}
                            className="rounded-[6px] border border-[#DED9CE] bg-white px-2 py-1 text-[13px]"
                          >
                            <option value="">Không phân nhóm</option>
                            {bundle.subtasks.map((s) => (
                              <option key={s.id} value={s.id}>{s.code} ({s.points}đ)</option>
                            ))}
                          </select>
                          {st && <span className="sr-only">{st.name}</span>}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums">
                          <input
                            type="number"
                            step="0.25"
                            defaultValue={tc.score}
                            onBlur={async (e) => {
                              const val = Number(e.target.value);
                              if (val !== tc.score) {
                                await apiFetch(
                                  `/api/contests/${activeContest.id}/testcases/problems/${selectedProbId}/${tc.id}`,
                                  { method: "PATCH", body: JSON.stringify({ score: val }) }
                                );
                                loadTests();
                              }
                            }}
                            className="w-20 text-right rounded-[6px] border border-[#DED9CE] px-2 py-1 text-[13.5px]"
                          />
                        </td>
                        <td className="py-2.5 px-3 text-[13px] tabular-nums">
                          <span className={tc.has_input ? "text-[#16A34A]" : "text-[#DC2626] font-semibold"}>
                            IN: {tc.has_input ? formatBytes(tc.input_size) : "THIẾU"}
                          </span>
                          {" · "}
                          <span className={tc.has_output ? "text-[#16A34A]" : "text-[#DC2626] font-semibold"}>
                            OUT: {tc.has_output ? formatBytes(tc.output_size) : "THIẾU"}
                          </span>
                        </td>
                        <td className="py-2.5 px-3">
                          <button
                            onClick={async () => {
                              await apiFetch(
                                `/api/contests/${activeContest.id}/testcases/problems/${selectedProbId}/${tc.id}`,
                                {
                                  method: "PATCH",
                                  body: JSON.stringify({ is_sample: !tc.is_sample, is_hidden: tc.is_sample }),
                                }
                              );
                              loadTests();
                            }}
                            className={`rounded-[6px] px-2 py-0.5 text-[12.5px] font-medium cursor-pointer ${
                              tc.is_sample
                                ? "bg-[#EFF6FF] text-[#2563EB]"
                                : "bg-[#F5F4EF] text-[#78716C]"
                            }`}
                          >
                            {tc.is_sample ? "Test mẫu" : "Test ẩn"}
                          </button>
                        </td>
                        <td className="py-2.5 px-4 text-right space-x-1.5">
                          <Button variant="secondary" size="sm" onClick={() => handleViewIo(tc)}>
                            <Eye className="h-3.5 w-3.5" /> Xem IO
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="text-[#DC2626] hover:bg-[#FEF2F2]"
                            onClick={async () => {
                              await apiFetch(
                                `/api/contests/${activeContest.id}/testcases/problems/${selectedProbId}/${tc.id}`,
                                { method: "DELETE" }
                              );
                              notify("success", `Đã xóa test ${tc.name}`);
                              loadTests();
                            }}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}

      {/* View / Edit IO Drawer */}
      <Drawer
        open={Boolean(ioDrawer)}
        onClose={() => setIoDrawer(null)}
        title={ioDrawer ? `Nội dung dữ liệu ${ioDrawer.name}` : ""}
        widthClass="max-w-3xl"
      >
        {ioDrawer && (
          <div className="space-y-4">
            <div>
              <label className={labelClass}>Input ({formatBytes(ioDrawer.input_size)})</label>
              <textarea
                rows={8}
                value={ioDrawer.input_content}
                onChange={(e) => setIoDrawer({ ...ioDrawer, input_content: e.target.value })}
                className={`${inputClass} font-mono text-[13.5px]`}
              />
            </div>
            <div>
              <label className={labelClass}>Expected Output ({formatBytes(ioDrawer.output_size)})</label>
              <textarea
                rows={8}
                value={ioDrawer.output_content}
                onChange={(e) => setIoDrawer({ ...ioDrawer, output_content: e.target.value })}
                className={`${inputClass} font-mono text-[13.5px]`}
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setIoDrawer(null)}>Đóng</Button>
              <Button
                onClick={async () => {
                  await apiFetch(
                    `/api/contests/${activeContest.id}/testcases/problems/${selectedProbId}/${ioDrawer.id}`,
                    {
                      method: "PATCH",
                      body: JSON.stringify({
                        input_content: ioDrawer.input_content,
                        output_content: ioDrawer.output_content,
                      }),
                    }
                  );
                  notify("success", `Đã cập nhật dữ liệu ${ioDrawer.name}`);
                  setIoDrawer(null);
                  loadTests();
                }}
              >
                Lưu nội dung test
              </Button>
            </div>
          </div>
        )}
      </Drawer>

      {/* Add Test Case Drawer */}
      <Drawer open={addDrawer} onClose={() => setAddDrawer(false)} title="Thêm test case mới">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              await apiFetch(`/api/contests/${activeContest.id}/testcases/problems/${selectedProbId}`, {
                method: "POST",
                body: JSON.stringify({
                  ...newTest,
                  score: Number(newTest.score),
                  subtask_id: newTest.subtask_id || null,
                }),
              });
              notify("success", `Đã thêm test ${newTest.name}`);
              setAddDrawer(false);
              loadTests();
            } catch (err) {
              notify("error", "Không thể thêm test", err instanceof Error ? err.message : "");
            }
          }}
          className="space-y-4"
        >
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelClass}>Tên test *</label>
              <input
                required
                value={newTest.name}
                onChange={(e) => setNewTest({ ...newTest, name: e.target.value })}
                className={`${inputClass} font-mono`}
              />
            </div>
            <div>
              <label className={labelClass}>Điểm</label>
              <input
                type="number"
                step="0.25"
                value={newTest.score}
                onChange={(e) => setNewTest({ ...newTest, score: Number(e.target.value) })}
                className={inputClass}
              />
            </div>
          </div>
          <div>
            <label className={labelClass}>Nội dung Input</label>
            <textarea
              rows={5}
              value={newTest.input_content}
              onChange={(e) => setNewTest({ ...newTest, input_content: e.target.value })}
              className={`${inputClass} font-mono text-[13.5px]`}
            />
          </div>
          <div>
            <label className={labelClass}>Nội dung Output</label>
            <textarea
              rows={5}
              value={newTest.output_content}
              onChange={(e) => setNewTest({ ...newTest, output_content: e.target.value })}
              className={`${inputClass} font-mono text-[13.5px]`}
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setAddDrawer(false)}>Hủy</Button>
            <Button type="submit">Thêm test</Button>
          </div>
        </form>
      </Drawer>

      {/* Subtasks Drawer */}
      <Drawer open={subtaskDrawer} onClose={() => setSubtaskDrawer(false)} title="Quản lý Subtask (Nhóm test)">
        <div className="space-y-5">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await apiFetch(`/api/contests/${activeContest.id}/testcases/problems/${selectedProbId}/subtasks`, {
                method: "POST",
                body: JSON.stringify({ ...newSubtask, points: Number(newSubtask.points) }),
              });
              notify("success", `Đã thêm subtask ${newSubtask.code}`);
              loadTests();
            }}
            className="space-y-3 rounded-[10px] border border-[#DED9CE] bg-[#F8F7F2] p-4"
          >
            <div className="font-semibold text-[14.5px]">Tạo nhóm Subtask mới</div>
            <div className="grid grid-cols-2 gap-3">
              <input
                placeholder="Mã (SUB1)"
                value={newSubtask.code}
                onChange={(e) => setNewSubtask({ ...newSubtask, code: e.target.value })}
                className={inputClass}
                required
              />
              <input
                type="number"
                step="0.5"
                placeholder="Điểm"
                value={newSubtask.points}
                onChange={(e) => setNewSubtask({ ...newSubtask, points: Number(e.target.value) })}
                className={inputClass}
              />
            </div>
            <input
              placeholder="Tên mô tả (VD: Subtask 1 - N <= 1000)"
              value={newSubtask.name}
              onChange={(e) => setNewSubtask({ ...newSubtask, name: e.target.value })}
              className={inputClass}
              required
            />
            <select
              value={newSubtask.scoring_mode}
              onChange={(e) => setNewSubtask({ ...newSubtask, scoring_mode: e.target.value })}
              className={inputClass}
            >
              <option value="all_or_nothing">Đúng tất cả mới có điểm (All-or-nothing)</option>
              <option value="sum_of_tests">Cộng điểm từng test</option>
              <option value="min_ratio">Theo tỉ lệ thấp nhất trong nhóm</option>
            </select>
            <Button type="submit" size="sm">Thêm Subtask</Button>
          </form>

          <div className="space-y-2">
            {bundle?.subtasks.map((st) => (
              <div
                key={st.id}
                className="flex items-center justify-between rounded-[8px] border border-[#DED9CE] p-3"
              >
                <div>
                  <div className="font-semibold text-[#292524]">
                    [{st.code}] {st.name} — <span className="text-[#9B3F26]">{st.points} điểm</span>
                  </div>
                  <div className="text-[13px] text-[#78716C]">Chế độ: {st.scoring_mode}</div>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-[#DC2626]"
                  onClick={async () => {
                    await apiFetch(
                      `/api/contests/${activeContest.id}/testcases/problems/${selectedProbId}/subtasks/${st.id}`,
                      { method: "DELETE" }
                    );
                    loadTests();
                  }}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            ))}
          </div>
        </div>
      </Drawer>

      {/* Generator Drawer */}
      <Drawer
        open={genDrawer}
        onClose={() => setGenDrawer(false)}
        widthClass="max-w-2xl"
        title="Sinh bộ test tự động bằng chương trình tạo dữ liệu"
        subtitle="Chương trình sinh chạy trong Bubblewrap sandbox, nhận chỉ số test qua argv[1] và xuất Input ra stdout."
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              const r = await apiFetch<{ ok: boolean; created_count?: number; error?: string }>(
                `/api/contests/${activeContest.id}/testcases/problems/${selectedProbId}/generate`,
                { method: "POST", body: JSON.stringify(genForm) }
              );
              if (r.ok) {
                notify("success", `Đã sinh thành công ${r.created_count} test mới`);
                setGenDrawer(false);
                loadTests();
              } else {
                notify("error", "Sinh test thất bại", r.error);
              }
            } catch (err) {
              notify("error", "Lỗi sinh test", err instanceof Error ? err.message : "");
            }
          }}
          className="space-y-4"
        >
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className={labelClass}>Ngôn ngữ</label>
              <select
                value={genForm.generator_lang}
                onChange={(e) => setGenForm({ ...genForm, generator_lang: e.target.value })}
                className={inputClass}
              >
                <option value="python3">Python 3</option>
                <option value="cpp">C++</option>
              </select>
            </div>
            <div>
              <label className={labelClass}>Số lượng test</label>
              <input
                type="number"
                min="1"
                max="30"
                value={genForm.count}
                onChange={(e) => setGenForm({ ...genForm, count: Number(e.target.value) })}
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass}>Tiền tố tên</label>
              <input
                value={genForm.name_prefix}
                onChange={(e) => setGenForm({ ...genForm, name_prefix: e.target.value })}
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass}>Điểm / test</label>
              <input
                type="number"
                step="0.25"
                value={genForm.score_per_test}
                onChange={(e) => setGenForm({ ...genForm, score_per_test: Number(e.target.value) })}
                className={inputClass}
              />
            </div>
          </div>

          <div>
            <label className={labelClass}>Mã nguồn chương trình sinh dữ liệu</label>
            <textarea
              rows={9}
              value={genForm.generator_code}
              onChange={(e) => setGenForm({ ...genForm, generator_code: e.target.value })}
              className={`${inputClass} font-mono text-[13.5px]`}
            />
          </div>

          <label className="flex items-center gap-2 text-[14px] cursor-pointer">
            <input
              type="checkbox"
              checked={genForm.auto_generate_outputs}
              onChange={(e) => setGenForm({ ...genForm, auto_generate_outputs: e.target.checked })}
              className="accent-[#9B3F26]"
            />
            Tự động chạy lời giải chuẩn để sinh file Output tương ứng
          </label>

          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setGenDrawer(false)}>Hủy</Button>
            <Button type="submit">Chạy sinh test</Button>
          </div>
        </form>
      </Drawer>
    </div>
  );
}
