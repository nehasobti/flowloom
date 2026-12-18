import { describe, expect, it } from "vitest";
import { graphToFlow } from "./graph-to-flow";
import type { GraphErrorResponse, WorkflowGraph } from "@/lib/workflow-types";

describe("graphToFlow", () => {
  it("maps every node type with trigger flags, ports, and edge labels", () => {
    const graph: WorkflowGraph = {
      nodes: [
        {
          id: "m1",
          type: "manualTrigger",
          name: "Start",
          parameters: {},
          position: { x: 0, y: 0 },
        },
        {
          id: "w1",
          type: "webhookTrigger",
          name: "Hook",
          parameters: {},
          position: { x: 0, y: 120 },
        },
        { id: "s1", type: "set", name: "Enrich", parameters: {}, position: { x: 200, y: 0 } },
        { id: "i1", type: "if", name: "Check", parameters: {}, position: { x: 400, y: 0 } },
        {
          id: "h1",
          type: "httpRequest",
          name: "Send",
          parameters: {},
          position: { x: 600, y: 0 },
        },
      ],
      edges: [
        { source: "m1", sourceOutput: "main", target: "s1" },
        { source: "s1", sourceOutput: "main", target: "i1" },
        { source: "i1", sourceOutput: "true", target: "h1" },
        { source: "i1", sourceOutput: "false", target: "s1" },
      ],
    };

    const result = graphToFlow(graph, []);

    expect(result.nodes).toHaveLength(5);
    expect(result.nodes[0]?.data).toMatchObject({
      typeLabel: "Manual trigger",
      isTrigger: true,
      outputs: ["main"],
    });
    expect(result.nodes[1]?.data).toMatchObject({
      typeLabel: "Webhook",
      isTrigger: true,
      outputs: ["main"],
    });
    expect(result.nodes[2]?.data).toMatchObject({
      typeLabel: "Set",
      isTrigger: false,
      outputs: ["main"],
    });
    expect(result.nodes[3]?.data).toMatchObject({
      typeLabel: "If",
      isTrigger: false,
      outputs: ["true", "false"],
    });
    expect(result.nodes[4]?.data).toMatchObject({
      typeLabel: "HTTP request",
      isTrigger: false,
      outputs: ["main"],
    });

    expect(result.nodes.every((n) => n.draggable === false && n.connectable === false)).toBe(true);

    expect(result.edges).toHaveLength(4);
    expect(result.edges[0]).toMatchObject({
      source: "m1",
      sourceHandle: "main",
      target: "s1",
      targetHandle: "in",
      label: undefined,
    });
    expect(result.edges[2]).toMatchObject({
      source: "i1",
      sourceHandle: "true",
      target: "h1",
      label: "true",
    });
    expect(result.edges[3]).toMatchObject({
      source: "i1",
      sourceHandle: "false",
      target: "s1",
      label: "false",
    });
    expect(result.unattachedErrors).toEqual([]);
  });

  it("attaches node errors to matching nodes and puts null or unknown nodeIds in unattachedErrors", () => {
    const graph: WorkflowGraph = {
      nodes: [
        { id: "n1", type: "set", name: "Orphan", parameters: {}, position: { x: 10, y: 20 } },
      ],
      edges: [],
    };
    const errors: GraphErrorResponse[] = [
      { code: "NO_TRIGGER", nodeId: null, message: "Workflow must have at least one trigger" },
      { code: "UNREACHABLE_NODE", nodeId: "n1", message: "Node is not reachable" },
      { code: "EDGE_UNKNOWN_TARGET", nodeId: "missing-id", message: "Target missing" },
    ];

    const result = graphToFlow(graph, errors);

    expect(result.nodes[0]?.data.errors).toEqual([errors[1]]);
    expect(result.unattachedErrors).toEqual([errors[0], errors[2]]);
  });
});
