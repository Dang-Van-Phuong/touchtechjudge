"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";
import type { Contest } from "@/lib/types";
import { useAuth } from "@/contexts/AuthContext";

const ACTIVE_CONTEST_KEY = "ttj_active_contest_id";

interface ContestContextValue {
  contests: Contest[];
  activeContest: Contest | null;
  loading: boolean;
  setActiveContestId: (id: string) => void;
  refreshContests: () => Promise<void>;
}

const ContestContext = createContext<ContestContextValue>({
  contests: [],
  activeContest: null,
  loading: true,
  setActiveContestId: () => {},
  refreshContests: async () => {},
});

export function ContestProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const [contests, setContests] = useState<Contest[]>([]);
  const [activeId, setActiveId] = useState<string>("");
  const [loading, setLoading] = useState(true);

  const refreshContests = useCallback(async () => {
    if (!user) {
      setContests([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const list = await apiFetch<Contest[]>("/api/contests");
      setContests(list);
      const saved =
        typeof window !== "undefined" ? localStorage.getItem(ACTIVE_CONTEST_KEY) : null;
      const validSaved = list.find((c) => c.id === saved);
      if (validSaved) {
        setActiveId(validSaved.id);
      } else if (list.length > 0) {
        setActiveId(list[0].id);
        if (typeof window !== "undefined") {
          localStorage.setItem(ACTIVE_CONTEST_KEY, list[0].id);
        }
      } else {
        setActiveId("");
      }
    } catch {
      setContests([]);
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    refreshContests();
  }, [refreshContests]);

  const setActiveContestId = useCallback((id: string) => {
    setActiveId(id);
    if (typeof window !== "undefined") {
      localStorage.setItem(ACTIVE_CONTEST_KEY, id);
    }
  }, []);

  const activeContest = contests.find((c) => c.id === activeId) || contests[0] || null;

  return (
    <ContestContext.Provider
      value={{ contests, activeContest, loading, setActiveContestId, refreshContests }}
    >
      {children}
    </ContestContext.Provider>
  );
}

export function useContest() {
  return useContext(ContestContext);
}
