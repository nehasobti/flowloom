import { UNCLOSED_EXPRESSION_ERROR, hasUnclosedExpression } from "@/lib/canvas/step-settings";

export interface VisibleWhen {
  readonly field: string;
  readonly values: readonly string[];
}

export type KeyValueType = "string" | "number" | "boolean";

export interface TextSchemaField {
  readonly kind: "text";
  readonly key: string;
  readonly label: string;
  readonly required: boolean;
  readonly visibleWhen: VisibleWhen | null;
  readonly defaultValue: string | null;
  readonly placeholder: string | null;
  readonly format: "url" | null;
  readonly expressions: boolean;
  readonly requiredMessage: string | null;
  readonly invalidFormatMessage: string | null;
  readonly userInfoMessage: string | null;
}

export interface SelectSchemaField {
  readonly kind: "select";
  readonly key: string;
  readonly label: string;
  readonly required: boolean;
  readonly visibleWhen: VisibleWhen | null;
  readonly defaultValue: string | null;
  readonly options: readonly string[];
  readonly caseInsensitive: boolean;
  readonly expressions: false;
  readonly invalidMessage: string;
}

export interface KeyValueSchemaField {
  readonly kind: "keyValue";
  readonly key: string;
  readonly label: string;
  readonly required: boolean;
  readonly visibleWhen: VisibleWhen | null;
  readonly allowedValueTypes: readonly KeyValueType[];
  readonly expressions: boolean;
  readonly rowLabel: string;
  readonly addButtonLabel: string;
  readonly invalidTypeMessage: string;
  readonly emptyKeyMessage: string;
  readonly duplicateKeyMessage: string;
  readonly invalidValueMessage: string;
}

export interface JsonSchemaField {
  readonly kind: "json";
  readonly key: string;
  readonly label: string;
  readonly required: boolean;
  readonly visibleWhen: VisibleWhen | null;
  readonly placeholder: string | null;
  readonly expressions: boolean;
  readonly invalidJsonMessage: string;
  readonly hiddenValueMessage: string | null;
}

export interface DurationSchemaField {
  readonly kind: "duration";
  readonly key: string;
  readonly label: string;
  readonly required: boolean;
  readonly visibleWhen: VisibleWhen | null;
  readonly defaultMs: number;
  readonly minMs: number;
  readonly maxMs: number;
  readonly displayMinSeconds: number;
  readonly displayMaxSeconds: number;
  readonly expressions: false;
  readonly invalidMessage: string;
  readonly inputErrorMessage: string;
}

export interface BooleanSchemaField {
  readonly kind: "boolean";
  readonly key: string;
  readonly label: string;
  readonly required: boolean;
  readonly visibleWhen: VisibleWhen | null;
  readonly defaultValue: boolean;
  readonly expressions: false;
  readonly invalidMessage: string;
}

export type ParameterField =
  | TextSchemaField
  | SelectSchemaField
  | KeyValueSchemaField
  | JsonSchemaField
  | DurationSchemaField
  | BooleanSchemaField;

export interface ParameterSchema {
  readonly note: string | null;
  readonly fields: readonly ParameterField[];
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asNonEmptyString(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value : null;
}

function asOptionalString(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function parseVisibleWhen(raw: unknown): VisibleWhen | null | "invalid" {
  if (raw === undefined || raw === null) {
    return null;
  }
  if (!isPlainObject(raw)) {
    return "invalid";
  }
  const field = asNonEmptyString(raw.field);
  if (
    !field ||
    !Array.isArray(raw.values) ||
    raw.values.length === 0 ||
    !raw.values.every((v) => typeof v === "string" && v.trim().length > 0)
  ) {
    return "invalid";
  }
  return { field, values: raw.values as string[] };
}

function parseAllowedKeyValueTypes(additionalProperties: unknown): KeyValueType[] | null {
  if (!isPlainObject(additionalProperties)) {
    return null;
  }
  const rawType = additionalProperties.type;
  const list = typeof rawType === "string" ? [rawType] : Array.isArray(rawType) ? rawType : null;
  if (!list || list.length === 0) {
    return null;
  }
  const result: KeyValueType[] = [];
  for (const item of list) {
    if (item !== "string" && item !== "number" && item !== "boolean") {
      return null;
    }
    if (!result.includes(item)) {
      result.push(item);
    }
  }
  return result;
}

function parseField(key: string, rawProp: unknown, required: boolean): ParameterField | null {
  if (!isPlainObject(rawProp)) {
    return null;
  }
  const label = asNonEmptyString(rawProp.title);
  const ext = rawProp["x-flowloom"];
  if (!label || !isPlainObject(ext)) {
    return null;
  }
  const widget = ext.widget;
  const visibleWhen = parseVisibleWhen(ext.visibleWhen);
  if (visibleWhen === "invalid") {
    return null;
  }
  const messages = isPlainObject(ext.messages) ? ext.messages : {};

  switch (widget) {
    case "text": {
      if (rawProp.type !== "string") {
        return null;
      }
      const format = ext.format === undefined || ext.format === null ? null : ext.format;
      if (format !== null && format !== "url") {
        return null;
      }
      const expressions = typeof ext.expressions === "boolean" ? ext.expressions : false;
      const requiredMessage = asNonEmptyString(messages.required);
      const invalidFormatMessage = asNonEmptyString(messages.invalidFormat);
      const userInfoMessage = asNonEmptyString(messages.userInfo);
      if (required && !requiredMessage) {
        return null;
      }
      if (format === "url" && (!invalidFormatMessage || !userInfoMessage)) {
        return null;
      }
      return {
        kind: "text",
        key,
        label,
        required,
        visibleWhen,
        defaultValue: asOptionalString(rawProp.default),
        placeholder: asOptionalString(ext.placeholder),
        format,
        expressions,
        requiredMessage,
        invalidFormatMessage,
        userInfoMessage,
      };
    }

    case "select": {
      if (
        rawProp.type !== "string" ||
        !Array.isArray(rawProp.enum) ||
        rawProp.enum.length === 0 ||
        !rawProp.enum.every((opt) => typeof opt === "string" && opt.trim().length > 0)
      ) {
        return null;
      }
      const invalidMessage = asNonEmptyString(messages.invalid);
      if (!invalidMessage) {
        return null;
      }
      const defaultValue = asOptionalString(rawProp.default);
      if (defaultValue !== null && !(rawProp.enum as string[]).includes(defaultValue)) {
        return null;
      }
      return {
        kind: "select",
        key,
        label,
        required,
        visibleWhen,
        defaultValue,
        options: rawProp.enum as string[],
        caseInsensitive: typeof ext.caseInsensitive === "boolean" ? ext.caseInsensitive : false,
        expressions: false,
        invalidMessage,
      };
    }

    case "keyValue": {
      if (rawProp.type !== "object") {
        return null;
      }
      const allowedValueTypes = parseAllowedKeyValueTypes(rawProp.additionalProperties);
      const labels = isPlainObject(ext.labels) ? ext.labels : {};
      const rowLabel = asNonEmptyString(labels.row);
      const addButtonLabel = asNonEmptyString(labels.addButton);
      const invalidTypeMessage = asNonEmptyString(messages.invalidType);
      const emptyKeyMessage = asNonEmptyString(messages.emptyKey);
      const duplicateKeyMessage = asNonEmptyString(messages.duplicateKey);
      const invalidValueMessage = asNonEmptyString(messages.invalidValue);
      if (
        !allowedValueTypes ||
        !rowLabel ||
        !addButtonLabel ||
        !invalidTypeMessage ||
        !emptyKeyMessage ||
        !duplicateKeyMessage ||
        !invalidValueMessage
      ) {
        return null;
      }
      return {
        kind: "keyValue",
        key,
        label,
        required,
        visibleWhen,
        allowedValueTypes,
        expressions: typeof ext.expressions === "boolean" ? ext.expressions : false,
        rowLabel,
        addButtonLabel,
        invalidTypeMessage,
        emptyKeyMessage,
        duplicateKeyMessage,
        invalidValueMessage,
      };
    }

    case "json": {
      const invalidJsonMessage = asNonEmptyString(messages.invalidJson);
      const hiddenValueMessage = asNonEmptyString(messages.hiddenValue);
      if (!invalidJsonMessage || (visibleWhen !== null && !hiddenValueMessage)) {
        return null;
      }
      return {
        kind: "json",
        key,
        label,
        required,
        visibleWhen,
        placeholder: asOptionalString(ext.placeholder),
        expressions: typeof ext.expressions === "boolean" ? ext.expressions : false,
        invalidJsonMessage,
        hiddenValueMessage,
      };
    }

    case "duration": {
      if (
        rawProp.type !== "integer" ||
        typeof rawProp.default !== "number" ||
        !Number.isInteger(rawProp.default) ||
        typeof rawProp.minimum !== "number" ||
        !Number.isInteger(rawProp.minimum) ||
        typeof rawProp.maximum !== "number" ||
        !Number.isInteger(rawProp.maximum) ||
        typeof ext.displayMin !== "number" ||
        !Number.isInteger(ext.displayMin) ||
        typeof ext.displayMax !== "number" ||
        !Number.isInteger(ext.displayMax)
      ) {
        return null;
      }
      if (
        rawProp.minimum < 1 ||
        rawProp.maximum < rawProp.minimum ||
        rawProp.default < rawProp.minimum ||
        rawProp.default > rawProp.maximum ||
        ext.displayMin < 1 ||
        ext.displayMax < ext.displayMin
      ) {
        return null;
      }
      const invalidMessage = asNonEmptyString(messages.invalid);
      const inputErrorMessage = asNonEmptyString(messages.inputError);
      if (!invalidMessage || !inputErrorMessage) {
        return null;
      }
      return {
        kind: "duration",
        key,
        label,
        required,
        visibleWhen,
        defaultMs: rawProp.default,
        minMs: rawProp.minimum,
        maxMs: rawProp.maximum,
        displayMinSeconds: ext.displayMin,
        displayMaxSeconds: ext.displayMax,
        expressions: false,
        invalidMessage,
        inputErrorMessage,
      };
    }

    case "boolean": {
      if (rawProp.type !== "boolean" || typeof rawProp.default !== "boolean") {
        return null;
      }
      const invalidMessage = asNonEmptyString(messages.invalid);
      if (!invalidMessage) {
        return null;
      }
      return {
        kind: "boolean",
        key,
        label,
        required,
        visibleWhen,
        defaultValue: rawProp.default,
        expressions: false,
        invalidMessage,
      };
    }

    default:
      return null;
  }
}

/**
 * Parses a server-supplied JSON Schema (draft 2020-12) parameter definition.
 * Returns null if the input is null/undefined or has an unknown or invalid shape.
 */
export function parseParameterSchema(raw: unknown): ParameterSchema | null {
  if (raw === null || raw === undefined) {
    return null;
  }
  if (!isPlainObject(raw)) {
    return null;
  }
  if (raw.type !== "object" || !isPlainObject(raw.properties)) {
    return null;
  }
  const ext = raw["x-flowloom"];
  if (!isPlainObject(ext) || !Array.isArray(ext.order)) {
    return null;
  }
  if (!ext.order.every((item) => typeof item === "string" && item.trim().length > 0)) {
    return null;
  }
  const note = ext.note === undefined || ext.note === null ? null : asNonEmptyString(ext.note);
  if (ext.note !== undefined && ext.note !== null && note === null) {
    return null;
  }

  const requiredSet = new Set<string>();
  if (raw.required !== undefined) {
    if (!Array.isArray(raw.required) || !raw.required.every((k) => typeof k === "string")) {
      return null;
    }
    for (const k of raw.required) {
      requiredSet.add(k);
    }
  }

  const order = ext.order as string[];
  const propKeys = Object.keys(raw.properties);
  if (order.length !== propKeys.length) {
    return null;
  }

  const seen = new Set<string>();
  const fields: ParameterField[] = [];
  for (const key of order) {
    if (seen.has(key) || !(key in raw.properties)) {
      return null;
    }
    seen.add(key);
    const parsed = parseField(key, raw.properties[key], requiredSet.has(key));
    if (!parsed) {
      return null;
    }
    fields.push(parsed);
  }

  return { note, fields };
}

export function schemaAllowsExpressions(schema: ParameterSchema): boolean {
  return schema.fields.some((field) => field.expressions);
}

export function isFieldVisible(
  field: ParameterField,
  parameters: Record<string, unknown>,
  fieldsByKey: ReadonlyMap<string, ParameterField>,
): boolean {
  const condition = field.visibleWhen;
  if (!condition) {
    return true;
  }
  const controller = fieldsByKey.get(condition.field);
  const raw = parameters[condition.field];
  let effective: string | null = null;
  if (typeof raw === "string") {
    effective = raw;
  } else if (raw === undefined || raw === null) {
    if (controller?.kind === "select" || controller?.kind === "text") {
      effective = controller.defaultValue;
    }
  }
  if (effective === null) {
    return false;
  }
  if (controller?.kind === "select" && controller.caseInsensitive) {
    const normalized = effective.trim().toUpperCase();
    return condition.values.some((allowed) => allowed.toUpperCase() === normalized);
  }
  return condition.values.includes(effective);
}

function hasUserInfoInUrl(rawUrl: string, parsed: URL): boolean {
  if (parsed.username !== "" || parsed.password !== "") {
    return true;
  }
  const schemeEnd = rawUrl.indexOf("://");
  if (schemeEnd < 0) {
    return false;
  }
  const afterScheme = rawUrl.slice(schemeEnd + 3);
  const slashIdx = afterScheme.search(/[/?#]/);
  const authority = slashIdx >= 0 ? afterScheme.slice(0, slashIdx) : afterScheme;
  return authority.includes("@");
}

function containsUnclosedExpressionInJson(value: unknown): boolean {
  if (typeof value === "string") {
    return hasUnclosedExpression(value);
  }
  if (Array.isArray(value)) {
    return value.some((item) => containsUnclosedExpressionInJson(item));
  }
  if (isPlainObject(value)) {
    return Object.values(value).some((v) => containsUnclosedExpressionInJson(v));
  }
  return false;
}

export function durationMsToSeconds(value: unknown, field: DurationSchemaField): string {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    return String(Math.round((value / 1000) * 1000) / 1000);
  }
  return String(Math.round(field.defaultMs / 1000));
}

export type ParseDurationSecondsResult = { ok: true; ms: number } | { ok: false; error: string };

export function parseDurationSeconds(
  raw: string,
  field: DurationSchemaField,
): ParseDurationSecondsResult {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return { ok: false, error: field.inputErrorMessage };
  }
  const seconds = Number(trimmed);
  if (
    !Number.isInteger(seconds) ||
    seconds < field.displayMinSeconds ||
    seconds > field.displayMaxSeconds
  ) {
    return { ok: false, error: field.inputErrorMessage };
  }
  return { ok: true, ms: seconds * 1000 };
}

/**
 * Validates a parameter object against a parsed ParameterSchema using the schema's rules and messages.
 * Returns at most one error message per field key.
 */
export function validateParameters(
  schema: ParameterSchema,
  parameters: Record<string, unknown>,
): Record<string, string> {
  const errors: Record<string, string> = {};
  const fieldsByKey = new Map<string, ParameterField>();
  for (const field of schema.fields) {
    fieldsByKey.set(field.key, field);
  }

  for (const field of schema.fields) {
    const visible = isFieldVisible(field, parameters, fieldsByKey);
    const value = parameters[field.key];

    if (!visible) {
      if (
        value !== undefined &&
        value !== null &&
        field.kind === "json" &&
        field.hiddenValueMessage
      ) {
        errors[field.key] = field.hiddenValueMessage;
      }
      continue;
    }

    switch (field.kind) {
      case "text": {
        if (value === undefined || value === null) {
          if (field.required && field.requiredMessage) {
            errors[field.key] = field.requiredMessage;
          }
          break;
        }
        if (typeof value !== "string") {
          errors[field.key] =
            (field.required ? field.requiredMessage : field.invalidFormatMessage) ??
            "Invalid value";
          break;
        }
        if (value.trim().length === 0) {
          if (field.required && field.requiredMessage) {
            errors[field.key] = field.requiredMessage;
          }
          break;
        }
        if (field.expressions && value.includes("{{")) {
          if (hasUnclosedExpression(value)) {
            errors[field.key] = UNCLOSED_EXPRESSION_ERROR;
          }
          break;
        }
        if (field.format === "url") {
          const trimmedUrl = value.trim();
          try {
            const parsed = new URL(trimmedUrl);
            if (
              (parsed.protocol !== "http:" && parsed.protocol !== "https:") ||
              parsed.hostname.trim().length === 0
            ) {
              errors[field.key] = field.invalidFormatMessage!;
            } else if (hasUserInfoInUrl(trimmedUrl, parsed)) {
              errors[field.key] = field.userInfoMessage!;
            }
          } catch {
            errors[field.key] = field.invalidFormatMessage!;
          }
        }
        break;
      }

      case "select": {
        if (value === undefined || value === null) {
          if (field.required) {
            errors[field.key] = field.invalidMessage;
          }
          break;
        }
        if (typeof value !== "string") {
          errors[field.key] = field.invalidMessage;
          break;
        }
        if (field.caseInsensitive) {
          const normalized = value.trim().toUpperCase();
          if (!field.options.some((opt) => opt.toUpperCase() === normalized)) {
            errors[field.key] = field.invalidMessage;
          }
        } else if (!field.options.includes(value)) {
          errors[field.key] = field.invalidMessage;
        }
        break;
      }

      case "keyValue": {
        if (value === undefined || value === null) {
          if (field.required) {
            errors[field.key] = field.invalidTypeMessage;
          }
          break;
        }
        if (!isPlainObject(value)) {
          errors[field.key] = field.invalidTypeMessage;
          break;
        }
        for (const [entryKey, entryVal] of Object.entries(value)) {
          if (entryKey.trim().length === 0) {
            errors[field.key] = field.emptyKeyMessage;
            break;
          }
          if (typeof entryVal === "string") {
            if (field.expressions && hasUnclosedExpression(entryVal)) {
              errors[field.key] = UNCLOSED_EXPRESSION_ERROR;
              break;
            }
            if (
              !(field.expressions && entryVal.includes("{{")) &&
              !field.allowedValueTypes.includes("string")
            ) {
              errors[field.key] = field.invalidValueMessage;
              break;
            }
          } else if (typeof entryVal === "number") {
            if (!Number.isFinite(entryVal) || !field.allowedValueTypes.includes("number")) {
              errors[field.key] = field.invalidValueMessage;
              break;
            }
          } else if (typeof entryVal === "boolean") {
            if (!field.allowedValueTypes.includes("boolean")) {
              errors[field.key] = field.invalidValueMessage;
              break;
            }
          } else {
            errors[field.key] = field.invalidValueMessage;
            break;
          }
        }
        break;
      }

      case "json": {
        if (value === undefined || value === null) {
          if (field.required) {
            errors[field.key] = field.invalidJsonMessage;
          }
          break;
        }
        if (field.expressions && containsUnclosedExpressionInJson(value)) {
          errors[field.key] = UNCLOSED_EXPRESSION_ERROR;
        }
        break;
      }

      case "duration": {
        if (value === undefined || value === null) {
          if (field.required) {
            errors[field.key] = field.invalidMessage;
          }
          break;
        }
        if (
          typeof value !== "number" ||
          !Number.isInteger(value) ||
          value < field.minMs ||
          value > field.maxMs
        ) {
          errors[field.key] = field.invalidMessage;
        }
        break;
      }

      case "boolean": {
        if (value === undefined || value === null) {
          if (field.required) {
            errors[field.key] = field.invalidMessage;
          }
          break;
        }
        if (typeof value !== "boolean") {
          errors[field.key] = field.invalidMessage;
        }
        break;
      }
    }
  }

  return errors;
}
