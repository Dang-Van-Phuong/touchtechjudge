"use client";

import React from "react";
import { PageHeader } from "@/components/ui/Primitives";
import { InteractiveWhiteboard } from "@/components/features/InteractiveWhiteboard";

export default function WhiteboardPage() {
  return (
    <div className="space-y-5">
      <PageHeader
        title="Bảng viết tương tác"
        subtitle="Vẽ sơ đồ thuật toán, cây, đồ thị, phân tích công thức toán học bằng chuột hoặc màn hình cảm ứng và lưu ảnh PNG."
      />
      <InteractiveWhiteboard height={580} title="Bảng nháp & Giảng dạy thuật toán" />
    </div>
  );
}
