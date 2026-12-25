import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "katex/dist/katex.min.css";
import "./globals.css";
import { ToastProvider } from "@/contexts/ToastContext";
import { AuthProvider } from "@/contexts/AuthContext";
import { ContestProvider } from "@/contexts/ContestContext";
import { AppShell } from "@/components/layout/AppShell";

const inter = Inter({
  subsets: ["latin", "vietnamese"],
  variable: "--font-inter",
  display: "swap",
});

export const metadata: Metadata = {
  title: "TouchTechJudge – Hệ thống chấm bài lập trình tự động",
  description: "Chính xác – Công bằng – Hiệu quả. Hệ sinh thái TouchTechVN & TouchTechLab.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="vi" className={inter.variable}>
      <body className="antialiased bg-[#F8F7F2] text-[#292524]">
        <ToastProvider>
          <AuthProvider>
            <ContestProvider>
              <AppShell>{children}</AppShell>
            </ContestProvider>
          </AuthProvider>
        </ToastProvider>
      </body>
    </html>
  );
}
