"use client";

import React, { useRef } from "react";
import { inputClass } from "@/components/ui/Primitives";

interface MathSnippet {
  label: string;
  title: string;
  insert: string;
  wrap?: [string, string];
  cursorBack?: number;
}

const MATH_SNIPPETS: MathSnippet[] = [
  { label: "$x$", title: "Chèn công thức toán nội dòng ($...$)", insert: "$$", wrap: ["$", "$"], cursorBack: 1 },
  { label: "$$", title: "Chèn công thức toán khối ($$...$$)", insert: "\n$$\n\n$$\n", wrap: ["\n$$\n", "\n$$\n"], cursorBack: 4 },
  { label: "≤", title: "Bé hơn hoặc bằng (\\le)", insert: "\\le " },
  { label: "≥", title: "Lớn hơn hoặc bằng (\\ge)", insert: "\\ge " },
  { label: "≠", title: "Khác (\\ne)", insert: "\\ne " },
  { label: "xⁿ", title: "Số mũ (^{})", insert: "^{}", cursorBack: 1 },
  { label: "xᵢ", title: "Chỉ số dưới (_{})", insert: "_{}", cursorBack: 1 },
  { label: "10⁹", title: "Lũy thừa 10^9", insert: "10^{9}" },
  { label: "a/b", title: "Phân số (\\frac{a}{b})", insert: "\\frac{}{}", cursorBack: 3 },
  { label: "√", title: "Căn bậc hai (\\sqrt{})", insert: "\\sqrt{}", cursorBack: 1 },
  { label: "∑", title: "Tổng Sigma (\\sum_{i=1}^{N})", insert: "\\sum_{i=1}^{N} " },
  { label: "|x|", title: "Giá trị tuyệt đối", insert: "|x|", wrap: ["|", "|"], cursorBack: 1 },
  { label: "×", title: "Dấu nhân (\\times)", insert: "\\times " },
  { label: "÷", title: "Dấu chia (\\div)", insert: "\\div " },
  { label: "±", title: "Cộng trừ (\\pm)", insert: "\\pm " },
  { label: "…", title: "Dấu ba chấm (\\dots)", insert: "\\dots " },
  { label: "∈", title: "Thuộc tập hợp (\\in)", insert: "\\in " },
  { label: "∞", title: "Vô cực (\\infty)", insert: "\\infty" },
  { label: "B", title: "In đậm (**chữ**)", insert: "****", wrap: ["**", "**"], cursorBack: 2 },
  { label: "I", title: "In nghiêng (*chữ*)", insert: "**", wrap: ["*", "*"], cursorBack: 1 },
  { label: "</>", title: "Mã / Tên biến (`code`)", insert: "``", wrap: ["`", "`"], cursorBack: 1 },
];

export function MathMarkdownEditor({
  value,
  onChange,
  rows = 4,
  placeholder = "",
  compact = false,
}: {
  value: string;
  onChange: (val: string) => void;
  rows?: number;
  placeholder?: string;
  compact?: boolean;
}) {
  const taRef = useRef<HTMLTextAreaElement>(null);

  const handleInsert = (item: MathSnippet) => {
    const ta = taRef.current;
    if (!ta) {
      onChange(value + item.insert);
      return;
    }

    const start = ta.selectionStart ?? value.length;
    const end = ta.selectionEnd ?? value.length;
    const selected = value.slice(start, end);

    let inserted = item.insert;
    let nextCursor = start + inserted.length - (item.cursorBack || 0);

    if (selected && item.wrap) {
      inserted = `${item.wrap[0]}${selected}${item.wrap[1]}`;
      nextCursor = start + inserted.length;
    } else if (
      !item.wrap &&
      item.insert.startsWith("\\") &&
      !isInsideMath(value, start)
    ) {
      // Automatically wrap standalone LaTeX command in $...$ if cursor is outside math mode
      inserted = `$${item.insert.trim()}$`;
      nextCursor = start + inserted.length - (item.cursorBack ? item.cursorBack + 1 : 0);
    }

    const nextVal = value.slice(0, start) + inserted + value.slice(end);
    onChange(nextVal);

    requestAnimationFrame(() => {
      ta.focus();
      ta.setSelectionRange(nextCursor, nextCursor);
    });
  };

  const visibleSnippets = compact ? MATH_SNIPPETS.slice(0, 12) : MATH_SNIPPETS;

  return (
    <div className="rounded-[8px] border border-[#DED9CE] bg-white overflow-hidden focus-within:border-[#9B3F26] focus-within:ring-2 focus-within:ring-[#9B3F26]/15">
      <div className="flex flex-wrap items-center gap-1 px-2 py-1.5 bg-[#F8F7F2] border-b border-[#DED9CE]">
        {visibleSnippets.map((item) => (
          <button
            key={item.label}
            type="button"
            title={item.title}
            onClick={() => handleInsert(item)}
            className="px-2 py-0.5 rounded-[6px] border border-[#DED9CE] bg-white hover:bg-[#F3E5DD] hover:border-[#9B3F26]/40 hover:text-[#9B3F26] text-[12.5px] font-semibold text-[#292524] transition-colors cursor-pointer"
          >
            {item.label}
          </button>
        ))}
      </div>
      <textarea
        ref={taRef}
        rows={rows}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className={`${inputClass} border-0 rounded-none focus:ring-0`}
      />
    </div>
  );
}

function isInsideMath(text: string, pos: number): boolean {
  const before = text.slice(0, pos);
  const dollars = (before.match(/(?<!\\)\$/g) || []).length;
  return dollars % 2 === 1;
}
