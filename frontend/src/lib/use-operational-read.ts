"use client";

import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "./api";

export function useOperationalRead<T>(path: string | null, revision = 0) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ path: string; revision: number; attempt: number; data?: T; error?: string }>();
  const retry = useCallback(() => setAttempt(value => value + 1), []);
  useEffect(() => {
    if (!path) return;
    let active = true;
    const controller = revision || attempt ? new AbortController() : undefined;
    apiFetch<T>(path, controller ? { signal: controller.signal } : {}).then(data => {
      if (active) setResult({ path, revision, attempt, data });
    }).catch(reason => {
      if (active) setResult({ path, revision, attempt, error: reason instanceof Error ? reason.message : "Consulta indisponível." });
    });
    return () => { active = false; controller?.abort(); };
  }, [path, revision, attempt]);
  const current = result?.path === path && result?.revision === revision && result?.attempt === attempt ? result : undefined;
  return { data: current?.data, error: current?.error, loading: Boolean(path && !current), retry };
}
