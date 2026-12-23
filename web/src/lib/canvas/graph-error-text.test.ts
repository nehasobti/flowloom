import { describe, expect, it } from "vitest";
import { formatGraphError, graphErrorText } from "@/lib/canvas/graph-error-text";

const UUID_PATTERN = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

describe("graph-error-text", () => {
  it("maps every GraphErrorCode to a plain user-facing message without internal IDs", () => {
    const cases: Array<[string, string]> = [
      ["UNREACHABLE_NODE", "Not connected to the trigger"],
      ["NO_TRIGGER", "Add a trigger to start"],
      ["EMPTY_GRAPH", "Add a trigger to start"],
      ["TOO_MANY_INPUTS", "Only one connection can come into a step"],
      ["CYCLE", "Connections form a loop"],
      ["EDGE_INTO_TRIGGER", "A trigger can't have incoming connections"],
      ["DUPLICATE_NODE_NAME", "Two steps have the same name"],
      ["INVALID_NODE_NAME", "Step name is invalid"],
      ["TOO_LARGE", "Workflow exceeds the maximum size"],
      ["SELF_LOOP", "A step can't connect to itself"],
      ["DUPLICATE_EDGE", "These steps are already connected"],
      ["PARAMETER_INVALID", "Step settings have a problem"],
      ["EXPRESSION_INVALID", "Expression problem"],
      ["EDGE_UNKNOWN_SOURCE", "This step has a problem"],
      ["EDGE_UNKNOWN_TARGET", "This step has a problem"],
      ["EDGE_UNKNOWN_OUTPUT", "This step has a problem"],
      ["DUPLICATE_NODE_ID", "This step has a problem"],
      ["SOME_FUTURE_CODE", "This step has a problem"],
    ];

    for (const [code, expected] of cases) {
      const text = graphErrorText(code);
      expect(text).toBe(expected);
      expect(text).not.toMatch(UUID_PATTERN);
    }

    expect(formatGraphError({ code: "UNREACHABLE_NODE" })).toBe("Not connected to the trigger");

    const nodeNames = new Map([["11111111-1111-4111-8111-111111111111", "Format Greeting"]]);
    const exprText = formatGraphError(
      {
        code: "EXPRESSION_INVALID",
        nodeId: "11111111-1111-4111-8111-111111111111",
        message: "values.greeting: Unexpected end of expression",
      },
      nodeNames,
    );
    expect(exprText).toBe(
      "Format Greeting: expression problem — values.greeting: Unexpected end of expression",
    );
    expect(exprText).not.toMatch(UUID_PATTERN);

    const typeErrText = formatGraphError(
      {
        code: "EXPRESSION_TYPE_ERROR",
        nodeId: "11111111-1111-4111-8111-111111111111",
        message: "values.out: Field 'totl' does not exist. Known fields: total",
      },
      nodeNames,
    );
    expect(typeErrText).toBe(
      "Format Greeting: expression problem — values.out: Field 'totl' does not exist. Known fields: total",
    );
    expect(typeErrText).not.toMatch(UUID_PATTERN);

    const paramErrText = formatGraphError(
      {
        code: "PARAMETER_INVALID",
        nodeId: "11111111-1111-4111-8111-111111111111",
        message: "Enter a valid http or https URL",
      },
      nodeNames,
    );
    expect(paramErrText).toBe("Format Greeting: Enter a valid http or https URL");
    expect(paramErrText).not.toMatch(UUID_PATTERN);
  });
});
