"use client";

import React from "react";
import { Clock, Cpu, FileText } from "lucide-react";
import { CHECKER_LABELS } from "@/lib/verdicts";
import { MathMarkdown } from "@/components/ui/MathMarkdown";

export interface ProblemPreviewData {
  code: string;
  title: string;
  statement_md: string;
  input_desc: string;
  output_desc: string;
  constraints_md: string;
  sample_in?: string;
  sample_out?: string;
  sample_io?: Array<{ input: string; output: string }>;
  max_score: number;
  time_limit_ms: number;
  memory_limit_mb: number;
  io_mode: "file" | "stdio";
  input_filename: string;
  output_filename: string;
  checker_type: string;
  pdf_name?: string;
}

export function ProblemStatementPreview({ data }: { data: ProblemPreviewData }) {
  const samples =
    data.sample_io && data.sample_io.length > 0
      ? data.sample_io
      : data.sample_in || data.sample_out
      ? [{ input: data.sample_in || "", output: data.sample_out || "" }]
      : [];

  return (
    <div className="rounded-[12px] border border-[#DED9CE] bg-white p-5 space-y-4">
      <div className="border-b border-[#DED9CE] pb-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="font-mono text-[13px] font-bold rounded-[6px] bg-[#F3E5DD] text-[#9B3F26] px-2.5 py-0.5">
              {data.code || "BAI?"}
            </span>
            <h3 className="text-[20px] font-bold text-[#292524]">
              {data.title || "(Chưa nhập tên bài)"}
            </h3>
          </div>
          <span className="text-[16px] font-bold text-[#9B3F26] tabular-nums">
            {data.max_score} điểm
          </span>
        </div>

        <div className="mt-2 flex flex-wrap gap-3 text-[13px] text-[#78716C]">
          <span className="inline-flex items-center gap-1 tabular-nums">
            <Clock className="h-3.5 w-3.5 text-[#9B3F26]" /> {data.time_limit_ms} ms
          </span>
          <span className="inline-flex items-center gap-1 tabular-nums">
            <Cpu className="h-3.5 w-3.5 text-[#9B3F26]" /> {data.memory_limit_mb} MB
          </span>
          <span>
            I/O:{" "}
            <strong className="text-[#292524] font-mono">
              {data.io_mode === "file"
                ? `${data.input_filename || `${data.code || "BAI"}.INP`} / ${data.output_filename || `${data.code || "BAI"}.OUT`}`
                : "Standard I/O"}
            </strong>
          </span>
          <span>
            Checker: <strong className="text-[#292524]">{CHECKER_LABELS[data.checker_type] || data.checker_type}</strong>
          </span>
          {data.pdf_name && (
            <span className="inline-flex items-center gap-1 text-[#9B3F26] font-medium">
              <FileText className="h-3.5 w-3.5" /> Đính kèm PDF: {data.pdf_name}
            </span>
          )}
        </div>
      </div>

      {data.statement_md ? (
        <div>
          <h4 className="text-[15.5px] font-bold text-[#9B3F26] mb-1">Đề bài</h4>
          <MathMarkdown content={data.statement_md} />
        </div>
      ) : (
        <p className="text-[14px] text-[#78716C] italic">Chưa nhập nội dung đề bài...</p>
      )}

      {data.input_desc && (
        <div>
          <h4 className="text-[15.5px] font-bold text-[#9B3F26] mb-1">Dữ liệu vào</h4>
          <MathMarkdown content={data.input_desc} />
        </div>
      )}

      {data.output_desc && (
        <div>
          <h4 className="text-[15.5px] font-bold text-[#9B3F26] mb-1">Dữ liệu ra</h4>
          <MathMarkdown content={data.output_desc} />
        </div>
      )}

      {data.constraints_md && (
        <div>
          <h4 className="text-[15.5px] font-bold text-[#9B3F26] mb-1">Ràng buộc</h4>
          <MathMarkdown content={data.constraints_md} />
        </div>
      )}

      {samples.length > 0 && (
        <div>
          <h4 className="text-[15.5px] font-bold text-[#9B3F26] mb-2">Ví dụ minh họa</h4>
          {samples.map((s, idx) => (
            <div key={idx} className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-2">
              <div>
                <div className="text-[12.5px] font-semibold text-[#78716C] mb-1">Input #{idx + 1}</div>
                <pre className="rounded-[8px] border border-[#DED9CE] bg-[#F8F7F2] p-2.5 font-mono text-[13px] whitespace-pre-wrap">
                  {s.input || "(trống)"}
                </pre>
              </div>
              <div>
                <div className="text-[12.5px] font-semibold text-[#78716C] mb-1">Output #{idx + 1}</div>
                <pre className="rounded-[8px] border border-[#DED9CE] bg-[#F8F7F2] p-2.5 font-mono text-[13px] whitespace-pre-wrap">
                  {s.output || "(trống)"}
                </pre>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
