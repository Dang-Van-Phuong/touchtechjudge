"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  PlayCircle,
  PauseCircle,
  StopCircle,
  RefreshCw,
  Server,
  AlertTriangle,
  FlaskConical,
  CheckCircle2,
  Loader2,
  Clock,
} from "lucide-react";
import { API_BASE, apiFetch, getStoredToken } from "@/lib/api";
import type { Contestant, Problem, SubmissionItem, TestCase, WorkerInfo } from "@/lib/types";
import { useContest } from "@/contexts/ContestContext";
import { useToast } from "@/contexts/ToastContext";
import {
  Button,
  Card,
  EmptyState,
  PageHeader,
  VerdictBadge,
  inputClass,
  labelClass,
} from "@/components/ui/Primitives";

interface JudgingStatus {
  queue: {
    queue_length: number;
    is_paused: boolean;
    workers: WorkerInfo[];
    online_workers: number;
  };
  progress: {
    total: number;
    pending: number;
    judging: number;
    done: number;
    ie: number;
    stale: number;
    cancelled: number;
  };
}

export default function JudgingPage() {
  const { activeContest } = useContest();
  const { notify } = useToast();

  const [status, setStatus] = useState<JudgingStatus | null>(null);
  const [problems, setProblems] = useState<Problem[]>([]);
  const [contestants, setContestants] = useState<Contestant[]>([]);
  const [submissions, setSubmissions] = useState<SubmissionItem[]>([]);
  const [selectedContestants, setSelectedContestants] = useState<string[]>([]);
  const [selectedProblems, setSelectedProblems] = useState<string[]>([]);
  const [liveFeed, setLiveFeed] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  // Single test dry-run state
  const [dryProbId, setDryProbId] = useState("");
  const [dryTests, setDryTests] = useState<TestCase[]>([]);
  const [dryTestId, setDryTestId] = useState("");
  const [drySubId, setDrySubId] = useState("");
  const [dryResult, setDryResult] = useState<{
    verdict: string;
    score: number;
    max_score: number;
    time_ms: number;
    memory_kb: number;
    checker_message: string;
    actual_output_preview: string;
    compile_output?: string;
  } | null>(null);
  const [runningDry, setRunningDry] = useState(false);

  const load = useCallback(async () => {
    if (!activeContest) return;
    try {
      const [st, pList, cList, sList] = await Promise.all([
        apiFetch<JudgingStatus>(`/api/judging/status?contest_id=${activeContest.id}`),
        apiFetch<Problem[]>(`/api/contests/${activeContest.id}/problems`),
        apiFetch<Contestant[]>(`/api/contests/${activeContest.id}/contestants`),
        apiFetch<SubmissionItem[]>(`/api/submissions?contest_id=${activeContest.id}&selected_only=true`),
      ]);
      setStatus(st);
      setProblems(pList);
      setContestants(cList);
      setSubmissions(sList);
      if (pList.length > 0 && !dryProbId) {
        setDryProbId(pList[0].id);
      }
      if (sList.length > 0 && !drySubId) {
        setDrySubId(sList[0].id);
      }
    } catch (err) {
      notify("error", "Không thể tải trạng thái chấm", err instanceof Error ? err.message : "");
    }
  }, [activeContest, notify, dryProbId, drySubId]);

  useEffect(() => {
    load();
  }, [load]);

  // Load test cases for single test dry run
  useEffect(() => {
    if (!activeContest || !dryProbId) return;
    apiFetch<{ test_cases: TestCase[] }>(
      `/api/contests/${activeContest.id}/testcases/problems/${dryProbId}`
    )
      .then((res) => {
        setDryTests(res.test_cases);
        if (res.test_cases.length > 0) setDryTestId(res.test_cases[0].id);
      })
      .catch(() => setDryTests([]));
  }, [activeContest, dryProbId]);

  // Live SSE real-time stream
  useEffect(() => {
    const token = getStoredToken();
    if (!token || !activeContest) return;
    const es = new EventSource(
      `${API_BASE}/api/judging/stream?token=${encodeURIComponent(token)}&contest_id=${activeContest.id}`
    );
    es.addEventListener("judge_started", (ev) => {
      try {
        const parsed = JSON.parse((ev as MessageEvent).data);
        setLiveFeed((prev) => [
          `[${new Date().toLocaleTimeString("vi-VN")}] Bắt đầu chấm bài ${parsed.data?.problem_code || ""} trên ${parsed.data?.worker_id || "worker"}`,
          ...prev.slice(0, 14),
        ]);
      } catch {
        // ignore
      }
      load();
    });
    es.addEventListener("judge_completed", (ev) => {
      try {
        const parsed = JSON.parse((ev as MessageEvent).data);
        setLiveFeed((prev) => [
          `[${new Date().toLocaleTimeString("vi-VN")}] Hoàn thành → ${parsed.data?.verdict} (${parsed.data?.score}/${parsed.data?.max_score}đ)`,
          ...prev.slice(0, 14),
        ]);
      } catch {
        // ignore
      }
      load();
    });
    es.addEventListener("queue_updated", () => load());
    return () => es.close();
  }, [activeContest, load]);

  const trigger = async (
    mode: string,
    extra: { contestant_ids?: string[]; problem_ids?: string[] } = {}
  ) => {
    if (!activeContest) return;
    setBusy(true);
    try {
      const res = await apiFetch<{ enqueued: number; message?: string }>("/api/judging/trigger", {
        method: "POST",
        body: JSON.stringify({
          contest_id: activeContest.id,
          mode,
          contestant_ids: extra.contestant_ids || [],
          problem_ids: extra.problem_ids || [],
          reason: mode,
        }),
      });
      if (res.enqueued > 0) {
        notify("success", `Đã đưa ${res.enqueued} bài vào hàng đợi chấm`);
      } else {
        notify("info", res.message || "Không có bài nào cần chấm.");
      }
      load();
    } catch (err) {
      notify("error", "Không thể kích hoạt chấm bài", err instanceof Error ? err.message : "");
    } finally {
      setBusy(false);
    }
  };

  if (!activeContest) {
    return (
      <EmptyState
        icon={<PlayCircle className="h-6 w-6" />}
        title="Chưa chọn kỳ thi"
        description="Vui lòng chọn kỳ thi để điều khiển quá trình chấm bài."
      />
    );
  }

  const prog = status?.progress || { total: 0, pending: 0, judging: 0, done: 0, ie: 0, stale: 0, cancelled: 0 };
  const pct = prog.total > 0 ? Math.round((prog.done / prog.total) * 100) : 0;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Trung tâm chấm bài tự động"
        subtitle={`Kỳ thi: ${activeContest.name} · Điều phối hàng đợi Redis, máy chấm Sandbox Bubblewrap và theo dõi thời gian thực.`}
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={load}>
              <RefreshCw className="h-4 w-4" /> Làm mới
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={async () => {
                const nextPaused = !(status?.queue.is_paused ?? false);
                await apiFetch(`/api/judging/pause?paused=${nextPaused}`, { method: "POST" });
                notify("info", nextPaused ? "Đã tạm dừng lấy bài mới từ hàng đợi" : "Đã tiếp tục hàng đợi chấm");
                load();
              }}
            >
              <PauseCircle className="h-4 w-4" />
              {status?.queue.is_paused ? "Tiếp tục hàng đợi" : "Tạm dừng hàng đợi"}
            </Button>
            <Button
              variant="danger"
              size="sm"
              onClick={async () => {
                const r = await apiFetch<{ cancelled: number }>(
                  `/api/judging/cancel?contest_id=${activeContest.id}`,
                  { method: "POST" }
                );
                notify("warning", `Đã hủy ${r.cancelled} tác vụ đang chờ`);
                load();
              }}
            >
              <StopCircle className="h-4 w-4" /> Hủy tác vụ chờ
            </Button>
          </>
        }
      />

      {/* Real-time Progress Banner */}
      <Card className="p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-[14px] text-[#78716C]">Tiến trình chấm kỳ thi</div>
            <div className="text-[24px] font-bold text-[#292524] tabular-nums">
              {prog.done} / {prog.total} bài nộp đã chấm ({pct}%)
            </div>
          </div>
          <div className="flex flex-wrap gap-3 text-[14px]">
            <span className="inline-flex items-center gap-1.5 text-[#D97706] font-medium">
              <Clock className="h-4 w-4" /> Chờ chấm: {prog.pending}
            </span>
            <span className="inline-flex items-center gap-1.5 text-[#2563EB] font-medium">
              <Loader2 className={`h-4 w-4 ${prog.judging > 0 ? "animate-spin" : ""}`} /> Đang chấm: {prog.judging}
            </span>
            <span className="inline-flex items-center gap-1.5 text-[#16A34A] font-medium">
              <CheckCircle2 className="h-4 w-4" /> Hoàn tất: {prog.done}
            </span>
          </div>
        </div>

        <div className="w-full h-3 rounded-full bg-[#F3E5DD] overflow-hidden">
          <div
            className="h-full bg-[#9B3F26] transition-all duration-300"
            style={{ width: `${pct}%` }}
          />
        </div>

        {/* Quick Batch Trigger Buttons */}
        <div className="flex flex-wrap gap-2 pt-2">
          <Button loading={busy} onClick={() => trigger("all")}>
            <PlayCircle className="h-4 w-4" /> Chấm toàn bộ kỳ thi ({prog.total})
          </Button>
          <Button variant="soft" loading={busy} onClick={() => trigger("ungraded")}>
            Chấm bài chưa chấm ({prog.pending + prog.cancelled})
          </Button>
          {prog.stale > 0 && (
            <Button variant="soft" loading={busy} onClick={() => trigger("stale")}>
              <AlertTriangle className="h-4 w-4" /> Chấm lại bài lệch cấu hình ({prog.stale})
            </Button>
          )}
          <Button variant="secondary" loading={busy} onClick={() => trigger("ie_errors")}>
            Chấm lại lỗi hệ thống IE ({prog.ie})
          </Button>
        </div>
      </Card>

      {/* Selective Grading (By Contestants / By Problems) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <Card className="p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-[16.5px] font-bold">Chấm theo thí sinh được chọn</h2>
            <Button
              size="sm"
              disabled={selectedContestants.length === 0}
              onClick={() => trigger("contestants", { contestant_ids: selectedContestants })}
            >
              Chấm {selectedContestants.length} thí sinh
            </Button>
          </div>
          <div className="max-h-52 overflow-y-auto divide-y divide-[#DED9CE] border border-[#DED9CE] rounded-[8px]">
            {contestants.map((c) => (
              <label key={c.id} className="flex items-center gap-2.5 px-3 py-2 text-[14px] hover:bg-[#F8F7F2] cursor-pointer">
                <input
                  type="checkbox"
                  checked={selectedContestants.includes(c.id)}
                  onChange={(e) =>
                    setSelectedContestants((prev) =>
                      e.target.checked ? [...prev, c.id] : prev.filter((x) => x !== c.id)
                    )
                  }
                  className="accent-[#9B3F26]"
                />
                <span className="font-mono font-semibold text-[#9B3F26]">{c.sbd}</span>
                <span className="truncate">{c.full_name}</span>
              </label>
            ))}
          </div>
        </Card>

        <Card className="p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-[16.5px] font-bold">Chấm theo bài thi được chọn</h2>
            <Button
              size="sm"
              disabled={selectedProblems.length === 0}
              onClick={() => trigger("problems", { problem_ids: selectedProblems })}
            >
              Chấm {selectedProblems.length} bài thi
            </Button>
          </div>
          <div className="max-h-52 overflow-y-auto divide-y divide-[#DED9CE] border border-[#DED9CE] rounded-[8px]">
            {problems.map((p) => (
              <label key={p.id} className="flex items-center gap-2.5 px-3 py-2 text-[14px] hover:bg-[#F8F7F2] cursor-pointer">
                <input
                  type="checkbox"
                  checked={selectedProblems.includes(p.id)}
                  onChange={(e) =>
                    setSelectedProblems((prev) =>
                      e.target.checked ? [...prev, p.id] : prev.filter((x) => x !== p.id)
                    )
                  }
                  className="accent-[#9B3F26]"
                />
                <span className="font-mono font-semibold text-[#9B3F26]">{p.code}</span>
                <span className="truncate">{p.title}</span>
              </label>
            ))}
          </div>
        </Card>
      </div>

      {/* Single-Test Dry Run & Live Worker Monitor */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <Card className="lg:col-span-7 p-5 space-y-3">
          <h2 className="text-[16.5px] font-bold flex items-center gap-2">
            <FlaskConical className="h-4.5 w-4.5 text-[#9B3F26]" />
            Chạy thử một test cụ thể (Kiểm tra nhanh trong Sandbox)
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className={labelClass}>Bài thi</label>
              <select value={dryProbId} onChange={(e) => setDryProbId(e.target.value)} className={inputClass}>
                {problems.map((p) => (
                  <option key={p.id} value={p.id}>{p.code}</option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelClass}>Test case</label>
              <select value={dryTestId} onChange={(e) => setDryTestId(e.target.value)} className={inputClass}>
                {dryTests.map((t) => (
                  <option key={t.id} value={t.id}>{t.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelClass}>Bài nộp kiểm tra</label>
              <select value={drySubId} onChange={(e) => setDrySubId(e.target.value)} className={inputClass}>
                {submissions
                  .filter((s) => !dryProbId || s.problem_id === dryProbId)
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.sbd} · {s.original_filename}
                    </option>
                  ))}
              </select>
            </div>
          </div>

          <Button
            variant="soft"
            size="sm"
            loading={runningDry}
            disabled={!dryProbId || !dryTestId || !drySubId}
            onClick={async () => {
              setRunningDry(true);
              try {
                const res = await apiFetch<typeof dryResult>("/api/judging/single-test", {
                  method: "POST",
                  body: JSON.stringify({
                    problem_id: dryProbId,
                    test_case_id: dryTestId,
                    submission_id: drySubId,
                  }),
                });
                setDryResult(res);
              } catch (err) {
                notify("error", "Chạy thử test thất bại", err instanceof Error ? err.message : "");
              } finally {
                setRunningDry(false);
              }
            }}
          >
            Chạy thử 1 test ngay
          </Button>

          {dryResult && (
            <div className="rounded-[10px] border border-[#DED9CE] bg-[#F8F7F2] p-3.5 space-y-2 text-[14px]">
              <div className="flex flex-wrap items-center gap-3">
                <VerdictBadge verdict={dryResult.verdict} />
                <span className="font-semibold tabular-nums">
                  {dryResult.score}/{dryResult.max_score} điểm
                </span>
                <span className="text-[#78716C] tabular-nums">
                  {dryResult.time_ms} ms · {(dryResult.memory_kb / 1024).toFixed(1)} MB
                </span>
              </div>
              <div className="text-[#292524]">{dryResult.checker_message}</div>
              {dryResult.actual_output_preview && (
                <pre className="rounded bg-white border border-[#DED9CE] p-2 font-mono text-[12.5px] max-h-32 overflow-auto">
                  {dryResult.actual_output_preview}
                </pre>
              )}
            </div>
          )}
        </Card>

        <Card className="lg:col-span-5 p-5 space-y-3">
          <h2 className="text-[16.5px] font-bold flex items-center gap-2">
            <Server className="h-4.5 w-4.5 text-[#9B3F26]" />
            Trạng thái máy chấm & Sự kiện trực tiếp
          </h2>
          <div className="space-y-2">
            {(status?.queue.workers || []).map((w) => (
              <div
                key={w.worker_id}
                className="flex items-center justify-between rounded-[8px] border border-[#DED9CE] px-3 py-2 text-[13.5px]"
              >
                <div className="min-w-0">
                  <div className="font-mono font-medium truncate">{w.worker_id}</div>
                  <div className="text-[12px] text-[#78716C]">
                    Sandbox: {w.sandbox_mode} · Xong: {w.jobs_completed} · Lỗi: {w.jobs_failed}
                  </div>
                </div>
                <span
                  className={`rounded px-2 py-0.5 text-[12px] font-semibold ${
                    w.status === "online"
                      ? "bg-[#ECFDF3] text-[#16A34A]"
                      : w.status === "busy"
                      ? "bg-[#EFF6FF] text-[#2563EB]"
                      : "bg-[#FEF2F2] text-[#DC2626]"
                  }`}
                >
                  {w.status}
                </span>
              </div>
            ))}
          </div>

          <div className="rounded-[8px] border border-[#DED9CE] bg-[#1e1b18] text-[#f5f3ef] p-3 font-mono text-[12.5px] h-40 overflow-y-auto space-y-1">
            {liveFeed.length === 0 ? (
              <div className="text-[#a8a29e]">Đang lắng nghe luồng sự kiện SSE thời gian thực...</div>
            ) : (
              liveFeed.map((line, idx) => <div key={idx}>{line}</div>)
            )}
          </div>
        </Card>
      </div>
    </div>
  );
}
