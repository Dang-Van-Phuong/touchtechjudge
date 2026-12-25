"use client";

import React, { useState } from "react";
import { Check, Copy } from "lucide-react";

const KEYWORDS = new Set([
  "include", "using", "namespace", "int", "long", "double", "float", "char", "bool",
  "void", "return", "if", "else", "for", "while", "do", "switch", "case", "break",
  "continue", "struct", "class", "public", "private", "static", "final", "new",
  "import", "def", "from", "as", "try", "except", "with", "in", "not", "and", "or",
  "program", "var", "begin", "end", "procedure", "function", "then", "to", "downto",
  "const", "auto", "true", "false", "None", "True", "False",
]);

function highlightLine(line: string): React.ReactNode[] {
  // Simple lightweight tokenizer for readable code inspection without heavy runtime bundles
  const trimmed = line.trim();
  if (trimmed.startsWith("//") || trimmed.startsWith("#") && !trimmed.startsWith("#include")) {
    return [<span key="c" className="text-[#a8a29e] italic">{line}</span>];
  }
  const parts = line.split(/(\s+|"[^"]*"|'[^']*'|\/\/.*$|[(){}[\];,.<>=+\-*/:!]+)/g);
  return parts.map((part, idx) => {
    if (!part) return null;
    if (part.startsWith("//")) {
      return <span key={idx} className="text-[#a8a29e] italic">{part}</span>;
    }
    if ((part.startsWith('"') && part.endsWith('"')) || (part.startsWith("'") && part.endsWith("'"))) {
      return <span key={idx} className="text-[#86efac]">{part}</span>;
    }
    if (KEYWORDS.has(part.toLowerCase()) || part === "#include") {
      return <span key={idx} className="text-[#fdba74] font-medium">{part}</span>;
    }
    if (/^\d+(\.\d+)?$/.test(part)) {
      return <span key={idx} className="text-[#93c5fd]">{part}</span>;
    }
    return <span key={idx}>{part}</span>;
  });
}

export function CodeViewer({
  code,
  filename,
  language,
  maxHeight = "420px",
}: {
  code: string;
  filename?: string;
  language?: string;
  maxHeight?: string;
}) {
  const [copied, setCopied] = useState(false);
  const lines = code.split("\n");

  const handleCopy = () => {
    navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="rounded-[10px] border border-[#DED9CE] overflow-hidden bg-[#1e1b18] text-[#f5f3ef]">
      <div className="flex items-center justify-between px-3.5 py-2 bg-[#292524] border-b border-[#3f3a36] text-[13px]">
        <div className="flex items-center gap-2 text-[#d6d3d1]">
          <span className="font-mono font-medium">{filename || "source"}</span>
          {language && (
            <span className="rounded px-1.5 py-0.5 bg-[#3f3a36] text-[#f5f3ef] text-[11.5px] uppercase">
              {language}
            </span>
          )}
        </div>
        <button
          onClick={handleCopy}
          className="inline-flex items-center gap-1.5 text-[#d6d3d1] hover:text-white cursor-pointer"
        >
          {copied ? <Check className="h-3.5 w-3.5 text-[#16A34A]" /> : <Copy className="h-3.5 w-3.5" />}
          <span>{copied ? "Đã chép" : "Sao chép"}</span>
        </button>
      </div>
      <div className="overflow-auto font-mono text-[13.5px] leading-6 p-3" style={{ maxHeight }}>
        <table className="w-full border-collapse">
          <tbody>
            {lines.map((line, idx) => (
              <tr key={idx}>
                <td className="select-none pr-4 text-right text-[#78716C] w-10 align-top tabular-nums">
                  {idx + 1}
                </td>
                <td className="whitespace-pre text-[#f5f3ef]">{highlightLine(line)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
