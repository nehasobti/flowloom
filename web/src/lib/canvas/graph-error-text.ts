import type { GraphErrorResponse } from "@/lib/workflow-types";

export function graphErrorText(code: string): string {
  switch (code) {
    case "UNREACHABLE_NODE":
      return "Not connected to the trigger";
    case "NO_TRIGGER":
    case "EMPTY_GRAPH":
      return "Add a trigger to start";
    case "TOO_MANY_INPUTS":
      return "Only one connection can come into a step";
    case "CYCLE":
      return "Connections form a loop";
    case "EDGE_INTO_TRIGGER":
      return "A trigger can't have incoming connections";
    case "DUPLICATE_NODE_NAME":
      return "Two steps have the same name";
    case "INVALID_NODE_NAME":
      return "Step name is invalid";
    case "TOO_LARGE":
      return "Workflow exceeds the maximum size";
    case "SELF_LOOP":
      return "A step can't connect to itself";
    case "DUPLICATE_EDGE":
      return "These steps are already connected";
    default:
      return "This step has a problem";
  }
}

export function formatGraphError(error: Pick<GraphErrorResponse, "code">): string {
  return graphErrorText(error.code);
}
