import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ValidateExpressionsActionResult } from "@/app/w/workflow-actions";
import {
  EXPRESSION_CHECK_DEBOUNCE_MS,
  useExpressionChecks,
} from "@/lib/canvas/use-expression-check";

describe("useExpressionChecks", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("skips plain text and unclosed expressions without calling the validator", async () => {
    const validate = vi.fn(async (): Promise<ValidateExpressionsActionResult> => ({
      ok: true,
      results: [{ errors: [] }],
    }));

    const { rerender, result } = renderHook(
      ({ text }) => useExpressionChecks([{ id: "f1", text }], { validate }),
      { initialProps: { text: "plain text" } },
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(EXPRESSION_CHECK_DEBOUNCE_MS * 2);
    });
    expect(validate).not.toHaveBeenCalled();
    expect(result.current.size).toBe(0);

    rerender({ text: "Hi {{ $json.x" });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(EXPRESSION_CHECK_DEBOUNCE_MS * 2);
    });
    expect(validate).not.toHaveBeenCalled();
    expect(result.current.size).toBe(0);
  });

  it("debounces by 400ms and returns the syntax error for the latest text", async () => {
    const validate = vi.fn(async (): Promise<ValidateExpressionsActionResult> => ({
      ok: true,
      results: [{ errors: [{ start: 12, end: 13, message: "Expected property name" }] }],
    }));

    const { rerender, result } = renderHook(
      ({ text }) => useExpressionChecks([{ id: "f1", text }], { validate }),
      { initialProps: { text: "Hi {{ $json }}" } },
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    expect(validate).not.toHaveBeenCalled();

    rerender({ text: "Hi {{ $json. }}" });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(399);
    });
    expect(validate).not.toHaveBeenCalled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(validate).toHaveBeenCalledTimes(1);
    expect(validate).toHaveBeenCalledWith(["Hi {{ $json. }}"]);
    expect(result.current.get("f1")).toEqual({
      start: 12,
      end: 13,
      message: "Expected property name",
    });
  });

  it("ignores stale responses when a newer text is checked", async () => {
    let resolveFirst: ((value: ValidateExpressionsActionResult) => void) | null = null;
    const validate = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<ValidateExpressionsActionResult>((resolve) => {
            resolveFirst = resolve;
          }),
      )
      .mockResolvedValueOnce({
        ok: true,
        results: [{ errors: [] }],
      });

    const { rerender, result } = renderHook(
      ({ text }) => useExpressionChecks([{ id: "f1", text }], { validate }),
      { initialProps: { text: "Hi {{ $json. }}" } },
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(EXPRESSION_CHECK_DEBOUNCE_MS);
    });
    expect(validate).toHaveBeenCalledTimes(1);

    rerender({ text: "Hi {{ $json.name }}" });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(EXPRESSION_CHECK_DEBOUNCE_MS);
    });
    expect(validate).toHaveBeenCalledTimes(2);
    expect(result.current.size).toBe(0);

    // Now resolve the stale first request with an error -> must be ignored!
    await act(async () => {
      resolveFirst?.({
        ok: true,
        results: [{ errors: [{ start: 12, end: 13, message: "Stale error" }] }],
      });
      await Promise.resolve();
    });
    expect(result.current.size).toBe(0);
  });

  it("returns empty map on network or server failure without blocking the user", async () => {
    const validate = vi.fn(async (): Promise<ValidateExpressionsActionResult> => ({
      ok: false,
      kind: "unavailable",
    }));

    const { result } = renderHook(() =>
      useExpressionChecks([{ id: "f1", text: "Hi {{ $json. }}" }], { validate }),
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(EXPRESSION_CHECK_DEBOUNCE_MS);
    });
    expect(validate).toHaveBeenCalledTimes(1);
    expect(result.current.size).toBe(0);
  });

  it("uses workflow check action with draft graph when workflow context is provided", async () => {
    const checkWorkflow = vi.fn(async (): Promise<ValidateExpressionsActionResult> => ({
      ok: true,
      results: [
        {
          errors: [
            { start: 9, end: 13, message: "Field 'totl' does not exist. Known fields: total" },
          ],
        },
      ],
    }));
    const graph = { nodes: [], edges: [] };

    const { result } = renderHook(() =>
      useExpressionChecks([{ id: "f1", text: "{{ $json.totl }}" }], {
        workspaceSlug: "acme",
        workflowId: "00000000-0000-4000-8000-000000000001",
        graph,
        nodeId: "reply",
        checkWorkflow,
      }),
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(EXPRESSION_CHECK_DEBOUNCE_MS);
    });
    expect(checkWorkflow).toHaveBeenCalledWith(
      "acme",
      "00000000-0000-4000-8000-000000000001",
      graph,
      "reply",
      ["{{ $json.totl }}"],
    );
    expect(result.current.get("f1")).toEqual({
      start: 9,
      end: 13,
      message: "Field 'totl' does not exist. Known fields: total",
    });
  });
});
