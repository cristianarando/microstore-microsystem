import { useEffect, useRef, useState } from "react";
import { api, apiPage } from "./api";
import { useApp } from "./context";

export const fstr = (f: FormData, k: string) => String(f.get(k) ?? "");

export function useAction() {
  const { refresh } = useApp(),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  return {
    error,
    busy,
    run: async (action: () => Promise<any>) => {
      if (busy) return;
      setBusy(true);
      setError("");
      try {
        await action();
        refresh();
      } catch (e) {
        setError((e as Error).message);
      } finally {
        setBusy(false);
      }
    },
  };
}

export function useData<T = any>(path: string | null, revision = 0) {
  const [result, setResult] = useState<{
    path: string;
    revision: number;
    data: T | null;
    error: string;
  } | null>(null);
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    api<T>(path, { signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted)
          setResult({ path, revision, data, error: "" });
      })
      .catch((error: Error) => {
        if (!controller.signal.aborted)
          setResult({ path, revision, data: null, error: error.message });
      });
    return () => controller.abort();
  }, [path, revision]);
  const current =
    result?.path === path && result.revision === revision ? result : null;
  return {
    data: current?.data ?? null,
    error: current?.error ?? "",
    loading: !!path && !current,
  };
}

export function useDebouncedValue<T>(value: T, delay = 180) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    if (!value) {
      setDebounced(value);
      return;
    }
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

export function usePagedData<T = any>(path: string | null, revision = 0) {
  const [state, setState] = useState<{
    path: string;
    revision: number;
    data: T[];
    nextCursor: string | null;
    error: string;
    loadingMore: boolean;
  } | null>(null);
  const moreController = useRef<AbortController | null>(null);
  const currentRef = useRef<{ path: string; revision: number }>({
    path: path ?? "",
    revision,
  });
  currentRef.current = { path: path ?? "", revision };

  useEffect(() => {
    moreController.current?.abort();
    moreController.current = null;
    if (!path) return;
    const controller = new AbortController();
    apiPage<T>(path, { signal: controller.signal })
      .then(({ items, nextCursor }) => {
        if (!controller.signal.aborted)
          setState({
            path,
            revision,
            data: items,
            nextCursor,
            error: "",
            loadingMore: false,
          });
      })
      .catch((error: Error) => {
        if (!controller.signal.aborted)
          setState({
            path,
            revision,
            data: [],
            nextCursor: null,
            error: error.message,
            loadingMore: false,
          });
      });
    return () => controller.abort();
  }, [path, revision]);

  const active =
    state?.path === path && state.revision === revision ? state : null;

  async function loadMore() {
    if (
      !path ||
      !active?.nextCursor ||
      active.loadingMore ||
      moreController.current
    )
      return;
    const controller = new AbortController();
    moreController.current = controller;
    setState((prev) =>
      prev ? { ...prev, loadingMore: true, error: "" } : prev,
    );
    try {
      const url = new URL("/api/v1" + path, location.origin);
      url.searchParams.set("cursor", active.nextCursor);
      const nextPath = url.pathname.slice("/api/v1".length) + url.search;
      const page = await apiPage<T>(nextPath, { signal: controller.signal });
      if (
        controller.signal.aborted ||
        currentRef.current.path !== path ||
        currentRef.current.revision !== revision
      )
        return;
      setState((prev) =>
        prev && prev.path === path && prev.revision === revision
          ? {
              ...prev,
              data: [...prev.data, ...page.items],
              nextCursor: page.nextCursor,
              loadingMore: false,
            }
          : prev,
      );
    } catch (error) {
      if (!controller.signal.aborted) {
        setState((prev) =>
          prev && prev.path === path && prev.revision === revision
            ? {
                ...prev,
                loadingMore: false,
                error: (error as Error).message,
              }
            : prev,
        );
      }
    } finally {
      if (moreController.current === controller) moreController.current = null;
    }
  }

  return {
    data: active?.data ?? null,
    error: active?.error ?? "",
    loading: !!path && !active,
    hasMore: !!active?.nextCursor,
    loadingMore: !!active?.loadingMore,
    loadMore,
  };
}
