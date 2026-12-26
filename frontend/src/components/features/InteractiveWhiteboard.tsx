"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  PenTool,
  Eraser,
  Undo2,
  Trash2,
  Download,
  Grid,
} from "lucide-react";
import { Button } from "@/components/ui/Primitives";

const COLORS = [
  { hex: "#292524", label: "Đen" },
  { hex: "#9B3F26", label: "Nâu đất" },
  { hex: "#2563EB", label: "Xanh dương" },
  { hex: "#16A34A", label: "Xanh lá" },
  { hex: "#DC2626", label: "Đỏ" },
  { hex: "#D97706", label: "Cam" },
];

export function InteractiveWhiteboard({
  height = 520,
  title = "Bảng viết tương tác",
}: {
  height?: number;
  title?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [tool, setTool] = useState<"pen" | "eraser">("pen");
  const [color, setColor] = useState("#292524");
  const [lineWidth, setLineWidth] = useState(3);
  const [showGrid, setShowGrid] = useState(true);
  const [isDrawing, setIsDrawing] = useState(false);
  const historyRef = useRef<ImageData[]>([]);

  const initCanvas = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const parentW = canvas.parentElement?.clientWidth || 900;
    const existing = canvas.width > 0 && canvas.height > 0 ? ctx.getImageData(0, 0, canvas.width, canvas.height) : null;
    canvas.width = Math.max(600, parentW);
    canvas.height = height;
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    if (existing) {
      ctx.putImageData(existing, 0, 0);
    }
  };

  useEffect(() => {
    initCanvas();
  }, [height]);

  const getPos = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    // Save snapshot for undo (up to 25 steps)
    historyRef.current = [
      ...historyRef.current.slice(-24),
      ctx.getImageData(0, 0, canvas.width, canvas.height),
    ];

    canvas.setPointerCapture(e.pointerId);
    const { x, y } = getPos(e);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = tool === "eraser" ? "#FFFFFF" : color;
    ctx.lineWidth = tool === "eraser" ? lineWidth * 4 : lineWidth;
    setIsDrawing(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawing) return;
    const ctx = canvasRef.current?.getContext("2d");
    if (!ctx) return;
    const { x, y } = getPos(e);
    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const handlePointerUp = () => {
    if (!isDrawing) return;
    setIsDrawing(false);
    canvasRef.current?.getContext("2d")?.closePath();
  };

  const handleUndo = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx || historyRef.current.length === 0) return;
    const prev = historyRef.current.pop()!;
    ctx.putImageData(prev, 0, 0);
  };

  const handleClear = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    historyRef.current.push(ctx.getImageData(0, 0, canvas.width, canvas.height));
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  };

  const handleExportPng = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const url = canvas.toDataURL("image/png");
    const a = document.createElement("a");
    a.href = url;
    a.download = `BangViet_TouchTechJudge_${Date.now()}.png`;
    a.click();
  };

  return (
    <div className="rounded-[12px] border border-[#DED9CE] bg-white overflow-hidden">
      {/* Toolbar */}
      <div className="px-4 py-2.5 bg-[#F8F7F2] border-b border-[#DED9CE] flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[14px] font-bold text-[#292524] mr-1 hidden sm:inline">{title}</span>
          <div className="flex items-center gap-1 bg-white p-1 rounded-[8px] border border-[#DED9CE]">
            <button
              type="button"
              onClick={() => setTool("pen")}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-[6px] text-[13px] font-medium cursor-pointer ${
                tool === "pen" ? "bg-[#F3E5DD] text-[#9B3F26]" : "text-[#78716C]"
              }`}
            >
              <PenTool className="h-3.5 w-3.5" /> Bút
            </button>
            <button
              type="button"
              onClick={() => setTool("eraser")}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-[6px] text-[13px] font-medium cursor-pointer ${
                tool === "eraser" ? "bg-[#F3E5DD] text-[#9B3F26]" : "text-[#78716C]"
              }`}
            >
              <Eraser className="h-3.5 w-3.5" /> Tẩy
            </button>
          </div>

          <div className="flex items-center gap-1.5 px-1">
            {COLORS.map((c) => (
              <button
                key={c.hex}
                type="button"
                title={c.label}
                onClick={() => {
                  setColor(c.hex);
                  setTool("pen");
                }}
                style={{ backgroundColor: c.hex }}
                className={`h-6 w-6 rounded-full cursor-pointer transition-transform ${
                  color === c.hex && tool === "pen"
                    ? "ring-2 ring-offset-2 ring-[#9B3F26] scale-110"
                    : "border border-[#DED9CE]"
                }`}
              />
            ))}
          </div>

          <label className="inline-flex items-center gap-1.5 text-[13px] text-[#78716C]">
            Nét:
            <input
              type="range"
              min={1}
              max={12}
              value={lineWidth}
              onChange={(e) => setLineWidth(Number(e.target.value))}
              className="w-20 accent-[#9B3F26]"
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            type="button"
            variant={showGrid ? "soft" : "secondary"}
            size="sm"
            onClick={() => setShowGrid((g) => !g)}
          >
            <Grid className="h-3.5 w-3.5" /> Ô ly
          </Button>
          <Button type="button" variant="secondary" size="sm" onClick={handleUndo}>
            <Undo2 className="h-3.5 w-3.5" /> Hoàn tác
          </Button>
          <Button type="button" variant="secondary" size="sm" onClick={handleClear}>
            <Trash2 className="h-3.5 w-3.5" /> Xóa bảng
          </Button>
          <Button type="button" size="sm" onClick={handleExportPng}>
            <Download className="h-3.5 w-3.5" /> Lưu ảnh PNG
          </Button>
        </div>
      </div>

      {/* Drawing Canvas */}
      <div
        className="relative w-full overflow-hidden"
        style={{
          height: `${height}px`,
          backgroundImage: showGrid
            ? "linear-gradient(to right, #DED9CE44 1px, transparent 1px), linear-gradient(to bottom, #DED9CE44 1px, transparent 1px)"
            : undefined,
          backgroundSize: showGrid ? "24px 24px" : undefined,
        }}
      >
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className="w-full h-full touch-none cursor-crosshair block"
          style={{ opacity: showGrid ? 0.92 : 1 }}
        />
      </div>
    </div>
  );
}
