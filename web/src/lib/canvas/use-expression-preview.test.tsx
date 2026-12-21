import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PreviewExpressionsActionResult } from "@/app/w/workflow-actions";
import {
  EXPRESSION_PREVIEW_DEBOUNCE_MS,
  useExpressionPreview,
  type PreviewEntry,
} from "@/lib/canvas/use-expression-preview";

const BASE_OPTS = {
  workspaceSlug: "acme",
  workflowId: "00000000-0000-4000-8000-000000000001",
  runId: "00000000-0000-4000-8000-000000000002",
  nodeId: "s1",
  hasSampleRunForNode: true,
};

describe("useExpressionPreview", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("returns no_run when no run is open and skips blocked or plain entries", async () => {
    const preview = vi.fn(async (): Promise<PreviewExpressionsActionResult> => ({
      ok: true,
      results: [],
    }));

    const entries: PreviewEntry[] = [
      { id: "a", text: "Hi {{ $json.name }}" },
      { id: "b", text: "Hi {{ $json. }}", blocked: true },
      { id: "c", text: "plain text" },
    ];

    const { result } = renderHook(() =>
      useExpressionPreview(entries, {
        ...BASE_OPTS,
        runId: null,
        hasSampleRunForNode: false,
        preview,
      }),
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(EXPRESSION_PREVIEW_DEBOUNCE_MS * 2);
    });
    expect(preview).not.toHaveBeenCalled();
    expect(result.current.get("a")).toEqual({ kind: "no_run" });
    expect(result.current.get("b")).toBeUndefined();
    expect(result.current.get("c")).toBeUndefined();
  });

  it("batches eligible fields in one debounced request and returns ok and error states", async () => {
    const preview = vi.fn(async (): Promise<PreviewExpressionsActionResult> => ({
      ok: true,
      results: [
        { ok: true, value: "Hi Dana" },
        { ok: false, message: "Operator '*' requires numbers" },
      ],
    }));

    const entries: PreviewEntry[] = [
      { id: "1", text: "Hi {{ $json.name }}" },
      { id: "2", text: "{{ $json.name * 2 }}" },
    ];

    const { result } = renderHook(() => useExpressionPreview(entries, { ...BASE_OPTS, preview }));

    await act(async () => {
      await vi.advanceTimersByTimeAsync(EXPRESSION_PREVIEW_DEBOUNCE_MS - 1);
    });
    expect(preview).not.toHaveBeenCalled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(preview).toHaveBeenCalledTimes(1);
    expect(preview).toHaveBeenCalledWith(
      BASE_OPTS.workspaceSlug,
      BASE_OPTS.workflowId,
      BASE_OPTS.runId,
      BASE_OPTS.nodeId,
      ["Hi {{ $json.name }}", "{{ $json.name * 2 }}"],
    );
    expect(result.current.get("1")).toEqual({ kind: "ok", value: "Hi Dana" });
    expect(result.current.get("2")).toEqual({
      kind: "error",
      message: "Operator '*' requires numbers",
    });
  });

  it("ignores stale responses and degrades silently on network failure", async () => {
    let resolveFirst: ((v: PreviewExpressionsActionResult) => void) | null = null;
    const preview = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<PreviewExpressionsActionResult>((resolve) => {
            resolveFirst = resolve;
          }),
      )
      .mockResolvedValueOnce({
        ok: true,
        results: [{ ok: true, value: 500 }],
      });

    const { rerender, result } = renderHook(
      ({ text }) => useExpressionPreview([{ id: "1", text }], { ...BASE_OPTS, preview }),
      { initialProps: { text: "{{ $json.amount }}" } },
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(EXPRESSION_PREVIEW_DEBOUNCE_MS);
    });

    rerender({ text: "{{ $json.amount * 2 }}" });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(EXPRESSION_PREVIEW_DEBOUNCE_MS);
    });
    expect(result.current.get("1")).toEqual({ kind: "ok", value: 500 });

    await act(async () => {
      resolveFirst?.({ ok: true, results: [{ ok: true, value: 250 }] });
      await Promise.resolve();
    });
    expect(result.current.get("1")).toEqual({ kind: "ok", value: 500 });

    // Network failure -> shows nothing
    const failPreview = vi.fn(async (): Promise<PreviewExpressionsActionResult> => ({
      ok: false,
      kind: "unavailable",
    }));
    const { result: failResult } = renderHook(() =>
      useExpressionPreview([{ id: "1", text: "{{ $json.name }}" }], {
        ...BASE_OPTS,
        preview: failPreview,
      }),
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(EXPRESSION_PREVIEW_DEBOUNCE_MS);
    });
    expect(failResult.current.get("1")).toEqual({ kind: "none" });
  });
});
