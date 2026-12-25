"use client";

import React, { createContext, useCallback, useContext, useState } from "react";
import { CheckCircle2, AlertCircle, AlertTriangle, Info, X } from "lucide-react";

type ToastType = "success" | "error" | "warning" | "info";

interface ToastItem {
  id: string;
  type: ToastType;
  title: string;
  description?: string;
}

interface ToastContextValue {
  notify: (type: ToastType, title: string, description?: string) => void;
}

const ToastContext = createContext<ToastContextValue>({ notify: () => {} });

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const remove = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const notify = useCallback(
    (type: ToastType, title: string, description?: string) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev.slice(-4), { id, type, title, description }]);
      setTimeout(() => remove(id), 4500);
    },
    [remove]
  );

  const iconFor = (type: ToastType) => {
    if (type === "success") return <CheckCircle2 className="h-5 w-5 text-[#16A34A] shrink-0" />;
    if (type === "error") return <AlertCircle className="h-5 w-5 text-[#DC2626] shrink-0" />;
    if (type === "warning") return <AlertTriangle className="h-5 w-5 text-[#D97706] shrink-0" />;
    return <Info className="h-5 w-5 text-[#2563EB] shrink-0" />;
  };

  return (
    <ToastContext.Provider value={{ notify }}>
      {children}
      <div className="fixed bottom-4 right-4 z-[90] flex flex-col gap-2 max-w-md w-full pointer-events-none no-print">
        {toasts.map((t) => (
          <div
            key={t.id}
            className="pointer-events-auto flex items-start gap-3 rounded-[10px] border border-[#DED9CE] bg-white px-4 py-3 shadow-sm"
          >
            {iconFor(t.type)}
            <div className="flex-1 min-w-0">
              <p className="font-semibold text-[14px] text-[#292524]">{t.title}</p>
              {t.description && (
                <p className="text-[13px] text-[#78716C] mt-0.5 break-words">{t.description}</p>
              )}
            </div>
            <button
              onClick={() => remove(t.id)}
              className="text-[#78716C] hover:text-[#292524] p-0.5 rounded"
              aria-label="Đóng thông báo"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  return useContext(ToastContext);
}
