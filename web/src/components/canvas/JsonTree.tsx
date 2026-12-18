"use client";

import { useMemo, useState } from "react";
import styles from "./JsonTree.module.css";

export const MAX_JSON_TREE_BYTES = 200 * 1024;
export const MAX_STRING_PREVIEW_CHARS = 180;

export interface JsonTreeProps {
  value: unknown;
  maxBytes?: number;
  maxStringLength?: number;
}

function StringLeaf({ value, maxLength }: { value: string; maxLength: number }) {
  const [expanded, setExpanded] = useState(false);
  const isLong = value.length > maxLength;
  const shown = !isLong || expanded ? value : `${value.slice(0, maxLength)}…`;

  return (
    <span className={styles.string}>
      {JSON.stringify(shown)}
      {isLong ? (
        <button
          type="button"
          className={styles.showMore}
          onClick={() => setExpanded((prev) => !prev)}
        >
          {expanded ? "show less" : "show more"}
        </button>
      ) : null}
    </span>
  );
}

interface JsonNodeProps {
  name?: string;
  value: unknown;
  depth: number;
  maxStringLength: number;
}

function JsonNode({ name, value, depth, maxStringLength }: JsonNodeProps) {
  const [collapsed, setCollapsed] = useState(depth >= 3);

  const keyPrefix =
    name !== undefined ? (
      <>
        <span className={styles.key}>{JSON.stringify(name)}</span>
        <span className={styles.punct}>: </span>
      </>
    ) : null;

  if (value === null || value === undefined) {
    return (
      <div className={styles.row}>
        {keyPrefix}
        <span className={styles.nullValue}>null</span>
      </div>
    );
  }

  if (typeof value === "string") {
    return (
      <div className={styles.row}>
        {keyPrefix}
        <StringLeaf value={value} maxLength={maxStringLength} />
      </div>
    );
  }

  if (typeof value === "number") {
    return (
      <div className={styles.row}>
        {keyPrefix}
        <span className={styles.number}>{String(value)}</span>
      </div>
    );
  }

  if (typeof value === "boolean") {
    return (
      <div className={styles.row}>
        {keyPrefix}
        <span className={styles.boolean}>{value ? "true" : "false"}</span>
      </div>
    );
  }

  if (Array.isArray(value)) {
    if (value.length === 0) {
      return (
        <div className={styles.row}>
          {keyPrefix}
          <span className={styles.punct}>[]</span>
        </div>
      );
    }

    return (
      <div className={styles.row}>
        <button
          type="button"
          className={styles.toggle}
          aria-expanded={!collapsed}
          onClick={() => setCollapsed((prev) => !prev)}
        >
          <span aria-hidden="true">{collapsed ? "▸" : "▾"}</span>
          {keyPrefix}
          <span className={styles.punct}>
            {collapsed ? `[${value.length} ${value.length === 1 ? "item" : "items"}]` : "["}
          </span>
        </button>
        {!collapsed ? (
          <>
            <div className={styles.nested}>
              {value.map((item, idx) => (
                <JsonNode
                  key={idx}
                  value={item}
                  depth={depth + 1}
                  maxStringLength={maxStringLength}
                />
              ))}
            </div>
            <span className={styles.punct}>]</span>
          </>
        ) : null}
      </div>
    );
  }

  if (typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>);
    if (entries.length === 0) {
      return (
        <div className={styles.row}>
          {keyPrefix}
          <span className={styles.punct}>{"{}"}</span>
        </div>
      );
    }

    return (
      <div className={styles.row}>
        <button
          type="button"
          className={styles.toggle}
          aria-expanded={!collapsed}
          onClick={() => setCollapsed((prev) => !prev)}
        >
          <span aria-hidden="true">{collapsed ? "▸" : "▾"}</span>
          {keyPrefix}
          <span className={styles.punct}>
            {collapsed ? `{${entries.length} ${entries.length === 1 ? "key" : "keys"}}` : "{"}
          </span>
        </button>
        {!collapsed ? (
          <>
            <div className={styles.nested}>
              {entries.map(([k, v]) => (
                <JsonNode
                  key={k}
                  name={k}
                  value={v}
                  depth={depth + 1}
                  maxStringLength={maxStringLength}
                />
              ))}
            </div>
            <span className={styles.punct}>{"}"}</span>
          </>
        ) : null}
      </div>
    );
  }

  return (
    <div className={styles.row}>
      {keyPrefix}
      <span className={styles.nullValue}>{String(value)}</span>
    </div>
  );
}

function truncateUtf8(text: string, maxBytes: number): { text: string; truncated: boolean } {
  const encoder = new TextEncoder();
  const bytes = encoder.encode(text);
  if (bytes.length <= maxBytes) {
    return { text, truncated: false };
  }
  const decoder = new TextDecoder("utf-8", { fatal: false });
  return { text: decoder.decode(bytes.subarray(0, maxBytes)), truncated: true };
}

export function JsonTree({
  value,
  maxBytes = MAX_JSON_TREE_BYTES,
  maxStringLength = MAX_STRING_PREVIEW_CHARS,
}: JsonTreeProps) {
  const serializedCheck = useMemo(() => {
    try {
      const pretty = JSON.stringify(value, null, 2) ?? "null";
      return truncateUtf8(pretty, maxBytes);
    } catch {
      return { text: "null", truncated: false };
    }
  }, [maxBytes, value]);

  if (serializedCheck.truncated) {
    return (
      <div className={styles.tree}>
        <pre className={styles.truncatedRaw}>{serializedCheck.text}</pre>
        <span className={styles.truncatedBadge}>truncated</span>
      </div>
    );
  }

  return (
    <div className={styles.tree}>
      <JsonNode value={value} depth={0} maxStringLength={maxStringLength} />
    </div>
  );
}
