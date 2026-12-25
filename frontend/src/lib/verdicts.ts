export interface VerdictMeta {
  code: string;
  labelVi: string;
  shortLabel: string;
  color: string;
  bg: string;
  border: string;
  isSystem?: boolean;
}

export const VERDICT_MAP: Record<string, VerdictMeta> = {
  AC: {
    code: "AC",
    labelVi: "Chính xác (Accepted)",
    shortLabel: "AC · Đạt",
    color: "#16A34A",
    bg: "#ECFDF3",
    border: "#BBF7D0",
  },
  PC: {
    code: "PC",
    labelVi: "Đúng một phần (Partial Correct)",
    shortLabel: "PC · Một phần",
    color: "#D97706",
    bg: "#FFFBEB",
    border: "#FDE68A",
  },
  WA: {
    code: "WA",
    labelVi: "Sai kết quả (Wrong Answer)",
    shortLabel: "WA · Sai KQ",
    color: "#DC2626",
    bg: "#FEF2F2",
    border: "#FECACA",
  },
  TLE: {
    code: "TLE",
    labelVi: "Quá thời gian (Time Limit Exceeded)",
    shortLabel: "TLE · Quá giờ",
    color: "#D97706",
    bg: "#FFFBEB",
    border: "#FDE68A",
  },
  MLE: {
    code: "MLE",
    labelVi: "Quá bộ nhớ (Memory Limit Exceeded)",
    shortLabel: "MLE · Quá RAM",
    color: "#D97706",
    bg: "#FFFBEB",
    border: "#FDE68A",
  },
  RE: {
    code: "RE",
    labelVi: "Lỗi thực thi (Runtime Error)",
    shortLabel: "RE · Lỗi chạy",
    color: "#DC2626",
    bg: "#FEF2F2",
    border: "#FECACA",
  },
  CE: {
    code: "CE",
    labelVi: "Lỗi biên dịch (Compilation Error)",
    shortLabel: "CE · Lỗi dịch",
    color: "#DC2626",
    bg: "#FEF2F2",
    border: "#FECACA",
  },
  PE: {
    code: "PE",
    labelVi: "Sai định dạng (Presentation Error)",
    shortLabel: "PE · Định dạng",
    color: "#D97706",
    bg: "#FFFBEB",
    border: "#FDE68A",
  },
  OLE: {
    code: "OLE",
    labelVi: "Quá dung lượng xuất (Output Limit)",
    shortLabel: "OLE · Quá xuất",
    color: "#DC2626",
    bg: "#FEF2F2",
    border: "#FECACA",
  },
  IE: {
    code: "IE",
    labelVi: "Lỗi hệ thống chấm (Internal Error)",
    shortLabel: "IE · Lỗi hệ thống",
    color: "#9B3F26",
    bg: "#F3E5DD",
    border: "#E6C7B8",
    isSystem: true,
  },
  NS: {
    code: "NS",
    labelVi: "Chưa nộp bài (Not Submitted)",
    shortLabel: "NS · Chưa nộp",
    color: "#78716C",
    bg: "#F5F4EF",
    border: "#DED9CE",
  },
  Pending: {
    code: "Pending",
    labelVi: "Đang chờ chấm",
    shortLabel: "Chờ chấm",
    color: "#78716C",
    bg: "#F5F4EF",
    border: "#DED9CE",
  },
  Judging: {
    code: "Judging",
    labelVi: "Đang chấm bài",
    shortLabel: "Đang chấm",
    color: "#2563EB",
    bg: "#EFF6FF",
    border: "#BFDBFE",
  },
  Cancelled: {
    code: "Cancelled",
    labelVi: "Đã hủy chấm",
    shortLabel: "Đã hủy",
    color: "#78716C",
    bg: "#F5F4EF",
    border: "#DED9CE",
  },
};

export function getVerdictMeta(verdict: string): VerdictMeta {
  return (
    VERDICT_MAP[verdict] || {
      code: verdict,
      labelVi: verdict,
      shortLabel: verdict,
      color: "#78716C",
      bg: "#F5F4EF",
      border: "#DED9CE",
    }
  );
}

export const ROLE_LABELS: Record<string, string> = {
  super_admin: "Super Admin",
  contest_admin: "Quản trị kỳ thi",
  teacher: "Giáo viên / Giám khảo",
  contestant: "Thí sinh",
};

export const CHECKER_LABELS: Record<string, string> = {
  token: "So sánh từng từ (Token)",
  exact: "So sánh chính xác tuyệt đối",
  ignore_whitespace: "Bỏ qua mọi khoảng trắng",
  line: "So sánh từng dòng",
  case_insensitive: "Không phân biệt hoa/thường",
  float_abs: "Số thực (sai số tuyệt đối)",
  float_rel: "Số thực (sai số tương đối)",
  binary: "So sánh nhị phân (Binary)",
  custom: "Custom Checker (Sandbox)",
  output_only: "Chỉ nộp Output (Output-only)",
};

export const LANG_LABELS: Record<string, string> = {
  cpp: "C++",
  c: "C",
  python3: "Python 3",
  pascal: "Pascal (FPC)",
  java: "Java",
  output_only: "Output-only",
};
