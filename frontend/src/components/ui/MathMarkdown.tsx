"use client";

import React, { useMemo } from "react";
import katex from "katex";
import { marked } from "marked";

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function MathMarkdown({ content }: { content: string }) {
  const html = useMemo(() => {
    if (!content.trim()) return "";
    // Extract math blocks before markdown parsing so underscores/backslashes aren't mangled
    const placeholders: string[] = [];
    const safeText = escapeHtml(content);

    let processed = safeText.replace(/\$\$([\s\S]+?)\$\$/g, (_m, expr) => {
      try {
        const rendered = katex.renderToString(expr.trim(), {
          displayMode: true,
          throwOnError: false,
        });
        placeholders.push(rendered);
        return `@@MATH_${placeholders.length - 1}@@`;
      } catch {
        return expr;
      }
    });

    processed = processed.replace(/\$([^\n$]+?)\$/g, (_m, expr) => {
      try {
        const rendered = katex.renderToString(expr.trim(), {
          displayMode: false,
          throwOnError: false,
        });
        placeholders.push(rendered);
        return `@@MATH_${placeholders.length - 1}@@`;
      } catch {
        return expr;
      }
    });

    let renderedMd = marked.parse(processed, { async: false }) as string;
    renderedMd = renderedMd.replace(/@@MATH_(\d+)@@/g, (_m, idx) => placeholders[Number(idx)] || "");
    return renderedMd;
  }, [content]);

  return (
    <div
      className="tt-prose text-[15.5px] text-[#292524]"
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
