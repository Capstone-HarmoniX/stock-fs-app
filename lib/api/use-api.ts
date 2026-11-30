"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "./client";

export interface ApiState<T> {
  data: T | null;
  loading: boolean;
  /** Server's Indonesian message when the fetch failed (not an abort). */
  error: string | null;
  refresh: () => void;
}

/**
 * Fetch data on mount and whenever `deps` change, with a manual `refresh()`.
 * Aborts in-flight requests on unmount / dep change so a stale response can't
 * overwrite a newer one. Aborts are silent; real failures set `error`.
 */
export function useApi<T>(fetcher: (signal: AbortSignal) => Promise<T>, deps: unknown[]): ApiState<T> {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;

  const refresh = useCallback(() => setTick((n) => n + 1), []);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    fetcherRef.current(controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        setData(result);
        setError(null);
        setLoading(false);
      })
      .catch((err) => {
        if (controller.signal.aborted || (err instanceof DOMException && err.name === "AbortError")) return;
        setError(err instanceof ApiError ? err.message : "Gagal memuat data. Coba lagi.");
        setLoading(false);
      });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- deps are the caller's dependency list plus the refresh tick
  }, [tick, ...deps]);

  return { data, loading, error, refresh };
}
