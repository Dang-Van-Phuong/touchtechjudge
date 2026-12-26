"use client";

import React, { useEffect, useState } from "react";
import { Download, FileText, ExternalLink } from "lucide-react";
import { API_BASE, apiDownload, getStoredToken } from "@/lib/api";
import { Button, Drawer } from "@/components/ui/Primitives";

export function PdfPreviewDrawer({
  open,
  onClose,
  title,
  contestId,
  problemId,
  problemCode,
  localFile,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  contestId?: string;
  problemId?: string;
  problemCode?: string;
  localFile?: File | null;
}) {
  const [blobUrl, setBlobUrl] = useState<string>("");

  useEffect(() => {
    if (!open || !localFile) {
      setBlobUrl("");
      return;
    }
    const url = URL.createObjectURL(localFile);
    setBlobUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [open, localFile]);

  const token = getStoredToken();
  const remoteUrl =
    contestId && problemId
      ? `${API_BASE}/api/contests/${contestId}/problems/${problemId}/pdf?inline=true${
          token ? `&token=${encodeURIComponent(token)}` : ""
        }`
      : "";
  const iframeSrc = localFile ? blobUrl : remoteUrl;

  return (
    <Drawer
      open={open}
      onClose={onClose}
      widthClass="max-w-5xl"
      title={`Xem đề PDF — ${title}`}
      subtitle="Hiển thị trực tiếp tệp đề thi PDF ngay trên trình duyệt."
    >
      <div className="space-y-3 h-full flex flex-col">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center gap-2 text-[14px] text-[#78716C]">
            <FileText className="h-4 w-4 text-[#9B3F26]" />
            <span>{localFile ? localFile.name : `${problemCode || "de_thi"}.pdf`}</span>
          </div>
          <div className="flex items-center gap-2">
            {iframeSrc && (
              <a
                href={iframeSrc}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-[8px] border border-[#DED9CE] bg-white px-3 py-1.5 text-[13.5px] font-medium text-[#292524] hover:bg-[#F8F7F2]"
              >
                <ExternalLink className="h-3.5 w-3.5" /> Mở tab mới
              </a>
            )}
            {contestId && problemId && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() =>
                  apiDownload(
                    `/api/contests/${contestId}/problems/${problemId}/pdf`,
                    `${problemCode || "de_thi"}.pdf`
                  )
                }
              >
                <Download className="h-4 w-4" /> Tải PDF
              </Button>
            )}
          </div>
        </div>

        {iframeSrc ? (
          <div className="flex-1 min-h-[72vh] rounded-[10px] border border-[#DED9CE] overflow-hidden bg-[#F8F7F2]">
            <iframe
              src={iframeSrc}
              title={`PDF ${title}`}
              className="w-full h-full min-h-[72vh]"
            />
          </div>
        ) : (
          <div className="p-8 text-center text-[#78716C]">Không có tệp PDF để hiển thị.</div>
        )}
      </div>
    </Drawer>
  );
}
