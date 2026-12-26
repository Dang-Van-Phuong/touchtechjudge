"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  Clock,
  Cpu,
  Eye,
  FileText,
  Loader2,
  Lock,
  Maximize2,
  Minimize2,
  Play,
  ShieldAlert,
  Trophy,
} from "lucide-react";
import { API_BASE, apiDownload, apiFetch, formatDateTime, getStoredToken } from "@/lib/api";
import type { Problem, SubmissionItem } from "@/lib/types";
import { CHECKER_LABELS, LANG_LABELS } from "@/lib/verdicts";
import { useContest } from "@/contexts/ContestContext";
import { useToast } from "@/contexts/ToastContext";
import {
  Button,
  Card,
  EmptyState,
  LoadingState,
  VerdictBadge,
} from "@/components/ui/Primitives";
import { MathMarkdown } from "@/components/ui/MathMarkdown";
import { SubmissionDetailDrawer } from "@/components/features/SubmissionDetailDrawer";
import { PdfPreviewDrawer } from "@/components/features/PdfPreviewDrawer";
import { InlineProblemCoder } from "@/components/features/InlineProblemCoder";

export function StudentExamWorkspace() {
  const { contests, activeContest, setActiveContestId } = useContest();
  const { notify } = useToast();

  // Step 0: Contest picker before entering problems
  const [hasEnteredContest, setHasEnteredContest] = useState(false);

  const [problems, setProblems] = useState<Problem[]>([]);
  const [selectedId, setSelectedId] = useState<string>("");
  const [submissions, setSubmissions] = useState<SubmissionItem[]>([]);
  const [loading, setLoading] = useState(false);

  const [detailSubId, setDetailSubId] = useState<string | null>(null);
  const [pdfPreviewOpen, setPdfPreviewOpen] = useState(false);

  // Fullscreen Exam Mode & Exit/Tab-Switch Reminder
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [examGuardActive, setExamGuardActive] = useState(false);
  const [exitCount, setExitCount] = useState(0);
  const [exitReason, setExitReason] = useState<string>("");
  const [showExitWarning, setShowExitWarning] = useState(false);

  const enterFullscreen = useCallback(async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      }
      setIsFullscreen(true);
      setExamGuardActive(true);
      setShowExitWarning(false);
    } catch {
      // Browser may block fullscreen if not triggered by direct user gesture
      setExamGuardActive(true);
    }
  }, []);

  const exitFullscreenManually = useCallback(async () => {
    setExamGuardActive(false);
    setShowExitWarning(false);
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      }
    } catch {
      // ignore
    }
    setIsFullscreen(false);
  }, []);

  useEffect(() => {
    const onFullscreenChange = () => {
      const nowFs = Boolean(document.fullscreenElement);
      setIsFullscreen(nowFs);
      if (!nowFs && examGuardActive && hasEnteredContest) {
        setExitCount((c) => c + 1);
        setExitReason("Bạn vừa thoát chế độ toàn màn hình trong lúc làm bài!");
        setShowExitWarning(true);
        notify(
          "warning",
          "Nhắc nhở chế độ làm bài",
          "Bạn vừa thoát chế độ toàn màn hình. Vui lòng quay lại toàn màn hình để tiếp tục làm bài."
        );
      }
    };

    const onVisibilityChange = () => {
      if (document.hidden && examGuardActive && hasEnteredContest) {
        setExitCount((c) => c + 1);
        setExitReason("Bạn vừa chuyển sang tab hoặc cửa sổ khác trong lúc làm bài!");
        setShowExitWarning(true);
        notify(
          "warning",
          "Nhắc nhở chuyển tab",
          "Hệ thống ghi nhận bạn vừa rời khỏi màn hình làm bài."
        );
      }
    };

    document.addEventListener("fullscreenchange", onFullscreenChange);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      document.removeEventListener("fullscreenchange", onFullscreenChange);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [examGuardActive, hasEnteredContest, notify]);

  const loadData = useCallback(async () => {
    if (!activeContest || !hasEnteredContest) {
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
  }, [activeContest, hasEnteredContest, notify]);

  useEffect(() => {
    if (hasEnteredContest && activeContest) {
      setLoading(true);
      loadData();
    }
  }, [hasEnteredContest, activeContest, loadData]);

  // Listen for live grading completion via SSE
  useEffect(() => {
    const token = getStoredToken();
    if (!token || !activeContest || !hasEnteredContest) return;
    const es = new EventSource(
      `${API_BASE}/api/judging/stream?token=${encodeURIComponent(token)}&contest_id=${activeContest.id}`
    );
    const refresh = () => loadData();
    es.addEventListener("judge_completed", refresh);
    es.addEventListener("judge_started", refresh);
    return () => es.close();
  }, [activeContest, hasEnteredContest, loadData]);

  const handleEnterContest = async (contestId: string, withFullscreen: boolean) => {
    setActiveContestId(contestId);
    setHasEnteredContest(true);
    setExitCount(0);
    setShowExitWarning(false);
    if (withFullscreen) {
      await enterFullscreen();
    }
  };

  const handleBackToContestList = async () => {
    await exitFullscreenManually();
    setHasEnteredContest(false);
  };

  // STEP 0: Show list of available contests first
  if (!hasEnteredContest) {
    if (contests.length === 0) {
      return (
        <EmptyState
          icon={<Trophy className="h-6 w-6" />}
          title="Chưa có kỳ thi nào"
          description="Hiện tại chưa có bài thi nào được mở. Vui lòng quay lại sau hoặc liên hệ giáo viên."
        />
      );
    }

    return (
      <div className="space-y-4">
        <Card className="p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div>
              <h2 className="text-[18px] font-bold text-[#292524] flex items-center gap-2">
                <Trophy className="h-5 w-5 text-[#9B3F26]" />
                Danh sách bài thi hiện có ({contests.length})
              </h2>
              <p className="text-[14px] text-[#78716C] mt-0.5">
                Chọn một bài thi bên dưới để xem danh sách câu hỏi và bắt đầu làm bài ở chế độ toàn màn hình.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {contests.map((c) => {
              const isSelected = activeContest?.id === c.id;
              return (
                <div
                  key={c.id}
                  className={`rounded-[12px] border p-4 flex flex-col justify-between gap-4 transition-colors ${
                    isSelected
                      ? "border-[#9B3F26] bg-[#F3E5DD]/40"
                      : "border-[#DED9CE] bg-white hover:border-[#9B3F26]/60"
                  }`}
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[12.5px] font-bold rounded-[6px] bg-[#F3E5DD] text-[#9B3F26] px-2.5 py-0.5">
                        {c.code}
                      </span>
                      <div className="flex items-center gap-1.5">
                        {c.is_locked && (
                          <span className="inline-flex items-center gap-1 rounded-[6px] bg-[#FEF2F2] text-[#DC2626] px-2 py-0.5 text-[12px] font-semibold">
                            <Lock className="h-3 w-3" /> Đã khóa
                          </span>
                        )}
                        <span className="text-[12.5px] font-semibold text-[#78716C] tabular-nums">
                          {c.total_score}đ
                        </span>
                      </div>
                    </div>

                    <h3 className="text-[16.5px] font-bold text-[#292524] leading-snug">
                      {c.name}
                    </h3>

                    {c.description && (
                      <p className="text-[13.5px] text-[#78716C] line-clamp-2">
                        {c.description}
                      </p>
                    )}

                    <div className="pt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] text-[#78716C]">
                      <span>Ngôn ngữ: {c.allowed_languages.join(", ").toUpperCase()}</span>
                      <span>·</span>
                      <span>{c.mode === "online" ? "Trực tuyến" : "Nội bộ"}</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 pt-2 border-t border-[#DED9CE]/70">
                    <Button
                      variant="primary"
                      size="sm"
                      className="flex-1"
                      onClick={() => handleEnterContest(c.id, true)}
                    >
                      <Play className="h-4 w-4" /> Vào làm bài
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      </div>
    );
  }

  if (!activeContest) {
    return (
      <EmptyState
        icon={<BookOpen className="h-6 w-6" />}
        title="Chưa chọn kỳ thi"
        description="Vui lòng chọn một kỳ thi để bắt đầu làm bài."
        action={
          <Button variant="primary" onClick={handleBackToContestList}>
            Chọn kỳ thi
          </Button>
        }
      />
    );
  }

  if (loading) {
    return <LoadingState message="Đang tải danh sách câu hỏi trong kỳ thi..." />;
  }

  const currentProblem = problems.find((p) => p.id === selectedId) || problems[0] || null;
  const problemSubs = submissions.filter((s) => s.problem_id === currentProblem?.id);

  return (
    <div className="space-y-5">
      {/* Top Exam Control Bar: Back + Fullscreen Mode */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-[#DED9CE] bg-white px-4 py-3">
        <div className="flex items-center gap-3 min-w-0">
          <Button variant="secondary" size="sm" onClick={handleBackToContestList}>
            <ArrowLeft className="h-4 w-4" /> Danh sách kỳ thi
          </Button>
          <div className="min-w-0">
            <div className="text-[15px] font-bold text-[#292524] truncate">
              [{activeContest.code}] {activeContest.name}
            </div>
            <div className="text-[12.5px] text-[#78716C]">
              {isFullscreen
                ? "Đang ở chế độ toàn màn hình (Có giám sát chuyển tab)"
                : "Chưa bật chế độ toàn màn hình"}
              {exitCount > 0 && (
                <span className="ml-2 font-semibold text-[#DC2626]">
                  · Số lần thoát/chuyển tab: {exitCount}
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {!isFullscreen ? (
            <Button variant="primary" size="sm" onClick={enterFullscreen}>
              <Maximize2 className="h-4 w-4" /> Bật toàn màn hình
            </Button>
          ) : (
            <Button variant="secondary" size="sm" onClick={exitFullscreenManually}>
              <Minimize2 className="h-4 w-4" /> Thoát toàn màn hình
            </Button>
          )}
        </div>
      </div>

      {/* Exit Fullscreen / Tab-Switch Warning Banner */}
      {showExitWarning && (
        <div className="rounded-[12px] border border-[#F59E0B] bg-[#FFFBEB] p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <ShieldAlert className="h-6 w-6 text-[#D97706] shrink-0 mt-0.5" />
            <div>
              <div className="text-[15px] font-bold text-[#92400E] flex items-center gap-2">
                <AlertTriangle className="h-4 w-4" />
                Nhắc nhở: {exitReason || "Bạn vừa thoát khỏi chế độ toàn màn hình!"}
              </div>
              <p className="text-[13.5px] text-[#B45309] mt-0.5">
                Trong lúc làm bài, vui lòng giữ chế độ toàn màn hình và không chuyển tab. Nếu cần tính toán, hãy mở{" "}
                <strong>Bảng viết tương tác → Máy tính</strong> ngay bên dưới đề bài. (Đã nhắc nhở:{" "}
                <strong>{exitCount}</strong> lần)
              </p>
            </div>
          </div>
          <Button variant="primary" size="sm" onClick={enterFullscreen}>
            <Maximize2 className="h-4 w-4" /> Quay lại toàn màn hình
          </Button>
        </div>
      )}

      {problems.length === 0 ? (
        <EmptyState
          icon={<BookOpen className="h-6 w-6" />}
          title="Kỳ thi chưa có câu hỏi nào"
          description="Giáo viên chưa công bố đề bài cho kỳ thi này."
          action={
            <Button variant="secondary" onClick={handleBackToContestList}>
              <ArrowLeft className="h-4 w-4" /> Chọn kỳ thi khác
            </Button>
          }
        />
      ) : (
        <>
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
                          active
                            ? "bg-[#9B3F26] text-white"
                            : "bg-white text-[#9B3F26] border border-[#DED9CE]"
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
                          ? `${currentProblem.input_filename || `${currentProblem.code}.INP`} / ${
                              currentProblem.output_filename || `${currentProblem.code}.OUT`
                            }`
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
                    <Button variant="soft" size="sm" onClick={() => setPdfPreviewOpen(true)}>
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
                    <h3 className="text-[16px] font-bold text-[#9B3F26] mb-1.5">
                      Ràng buộc & Phân bổ điểm
                    </h3>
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

          {/* Step 3: Inline Direct Code Editor + Custom Run + Export .INP + Test Case Creator + Whiteboard/Calculator */}
          {currentProblem && (
            <InlineProblemCoder
              contestId={activeContest.id}
              problem={currentProblem}
              isContestLocked={activeContest.is_locked}
              onSubmitted={() => setTimeout(loadData, 600)}
            />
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
                  Bạn chưa nộp bài nào cho câu {currentProblem.code}. Hãy gõ code ở trên và bấm{" "}
                  <strong>Nộp bài</strong>.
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
        </>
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
