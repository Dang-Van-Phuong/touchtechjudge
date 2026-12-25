"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { Scale, Lock, User as UserIcon, ArrowRight, ShieldCheck } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useToast } from "@/contexts/ToastContext";
import { Button, Card, inputClass, labelClass } from "@/components/ui/Primitives";

const QUICK_ACCOUNTS = [
  { label: "Super Admin", user: "admin", pass: "Admin@2026" },
  { label: "Quản trị kỳ thi", user: "contestadmin", pass: "Contest@2026" },
  { label: "Giáo viên", user: "giaovien", pass: "Teacher@2026" },
  { label: "Thí sinh SBD001", user: "SBD001", pass: "Student@2026" },
];

export default function LoginPage() {
  const router = useRouter();
  const { login } = useAuth();
  const { notify } = useToast();
  const [username, setUsername] = useState("admin");
  const [password, setPassword] = useState("Admin@2026");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      const u = await login(username, password);
      notify("success", `Xin chào ${u.full_name}`, "Đăng nhập thành công vào TouchTechJudge.");
      router.replace("/");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Đăng nhập thất bại.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8F7F2] flex items-center justify-center p-4">
      <div className="w-full max-w-md space-y-5">
        <div className="text-center space-y-2">
          <div className="mx-auto h-14 w-14 rounded-[12px] bg-[#9B3F26] text-white flex items-center justify-center">
            <Scale className="h-7 w-7" />
          </div>
          <h1 className="text-[28px] font-bold text-[#292524] tracking-tight">
            TouchTechJudge
          </h1>
          <p className="text-[15px] text-[#78716C]">
            Hệ thống chấm bài lập trình tự động · Chính xác – Công bằng – Hiệu quả
          </p>
        </div>

        <Card className="p-6 sm:p-7">
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className={labelClass} htmlFor="username">
                Tên đăng nhập / Số báo danh
              </label>
              <div className="relative">
                <UserIcon className="h-4 w-4 text-[#78716C] absolute left-3.5 top-3" />
                <input
                  id="username"
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className={`${inputClass} pl-10`}
                  placeholder="Nhập tên đăng nhập"
                  required
                />
              </div>
            </div>

            <div>
              <label className={labelClass} htmlFor="password">
                Mật khẩu
              </label>
              <div className="relative">
                <Lock className="h-4 w-4 text-[#78716C] absolute left-3.5 top-3" />
                <input
                  id="password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className={`${inputClass} pl-10`}
                  placeholder="Nhập mật khẩu"
                  required
                />
              </div>
            </div>

            {error && (
              <div className="rounded-[8px] border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-2.5 text-[14px] text-[#DC2626]">
                {error}
              </div>
            )}

            <Button type="submit" loading={submitting} className="w-full" size="lg">
              Đăng nhập hệ thống
              <ArrowRight className="h-4 w-4" />
            </Button>
          </form>

          <div className="mt-6 pt-5 border-t border-[#DED9CE]">
            <div className="flex items-center gap-1.5 text-[13px] font-medium text-[#78716C] mb-2.5">
              <ShieldCheck className="h-4 w-4 text-[#9B3F26]" />
              Tài khoản kiểm thử phân quyền (4 vai trò):
            </div>
            <div className="grid grid-cols-2 gap-2">
              {QUICK_ACCOUNTS.map((acc) => (
                <button
                  key={acc.user}
                  type="button"
                  onClick={() => {
                    setUsername(acc.user);
                    setPassword(acc.pass);
                  }}
                  className="text-left rounded-[8px] border border-[#DED9CE] bg-[#F8F7F2] hover:bg-[#F3E5DD] hover:border-[#9B3F26]/40 px-3 py-2 transition-colors cursor-pointer"
                >
                  <div className="text-[13px] font-semibold text-[#292524]">{acc.label}</div>
                  <div className="text-[12px] text-[#78716C] font-mono">{acc.user}</div>
                </button>
              ))}
            </div>
          </div>
        </Card>

        <p className="text-center text-[13px] text-[#78716C]">
          Thuộc hệ sinh thái TouchTechVN & TouchTechLab
        </p>
      </div>
    </div>
  );
}
