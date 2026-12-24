import { describe, expect, it } from "vitest";
import type { DataFieldPayload } from "./data-fields";
import {
  FIELD_PATH_REJECT_MESSAGE,
  insertDataField,
  isCursorInsideExpression,
  isCursorInsideJsonString,
} from "./data-insert";

const CITY_PAYLOAD: DataFieldPayload = {
  expressionPath: "$json.customer.city",
  source: "input",
  fieldPath: "customer.city",
};

const NODE_PAYLOAD: DataFieldPayload = {
  expressionPath: '$node["Step"].json.id',
  source: "node",
  fieldPath: null,
};

const TAG_FIRST_NAME_PAYLOAD: DataFieldPayload = {
  expressionPath: '$node["Tag"].json["first name"]',
  source: "node",
  fieldPath: null,
};

const LIST_PAYLOAD: DataFieldPayload = {
  expressionPath: "$json.items[0].name",
  source: "input",
  fieldPath: null,
};

const DOT_KEY_PAYLOAD: DataFieldPayload = {
  expressionPath: '$json["a.b"]',
  source: "input",
  fieldPath: null,
};

describe("data-insert", () => {
  it("inserts into text-expression at start, middle, end, and inside closed {{ }}", () => {
    // At start
    expect(insertDataField(" world", "text-expression", CITY_PAYLOAD, 0, 0)).toEqual({
      ok: true,
      text: "{{ $json.customer.city }} world",
      cursor: "{{ $json.customer.city }}".length,
      replaceStart: 0,
      replaceEnd: 0,
      insertedText: "{{ $json.customer.city }}",
    });

    // In middle
    expect(insertDataField("Hi !", "text-expression", CITY_PAYLOAD, 3, 3)).toEqual({
      ok: true,
      text: "Hi {{ $json.customer.city }}!",
      cursor: 3 + "{{ $json.customer.city }}".length,
      replaceStart: 3,
      replaceEnd: 3,
      insertedText: "{{ $json.customer.city }}",
    });

    // At end (default when cursor omitted)
    expect(insertDataField("City: ", "text-expression", CITY_PAYLOAD)).toEqual({
      ok: true,
      text: "City: {{ $json.customer.city }}",
      cursor: "City: {{ $json.customer.city }}".length,
      replaceStart: 6,
      replaceEnd: 6,
      insertedText: "{{ $json.customer.city }}",
    });

    // Inside closed {{ }} inserts only the path
    const inside = "Hi {{ upper() }}";
    const pos = inside.indexOf(")");
    expect(isCursorInsideExpression(inside, pos)).toBe(true);
    expect(insertDataField(inside, "text-expression", CITY_PAYLOAD, pos, pos)).toEqual({
      ok: true,
      text: "Hi {{ upper($json.customer.city) }}",
      cursor: pos + "$json.customer.city".length,
      replaceStart: pos,
      replaceEnd: pos,
      insertedText: "$json.customer.city",
    });

    // After closing }} is outside expression
    expect(isCursorInsideExpression("{{ $json.a }} end", 15)).toBe(false);
  });

  it("auto-closes half-typed {{ expressions, ignores }} in quotes, and treats another {{ before }} as unclosed", () => {
    // Point 2 main example: "Hi {{ " -> "Hi {{ $json.customer.city }}" with cursor before " }}"
    const half = "Hi {{ ";
    const halfRes = insertDataField(
      half,
      "text-expression",
      CITY_PAYLOAD,
      half.length,
      half.length,
    );
    expect(halfRes).toEqual({
      ok: true,
      text: "Hi {{ $json.customer.city }}",
      cursor: half.length + "$json.customer.city".length,
      replaceStart: half.length,
      replaceEnd: half.length,
      insertedText: "$json.customer.city }}",
    });

    // "}}" inside quotes in an expression does NOT count as closing
    const quotedClose = 'Hi {{  + "}}"';
    const quotedPos = 6;
    const quotedRes = insertDataField(
      quotedClose,
      "text-expression",
      CITY_PAYLOAD,
      quotedPos,
      quotedPos,
    );
    expect(quotedRes.ok).toBe(true);
    if (quotedRes.ok) {
      expect(quotedRes.text).toBe('Hi {{ $json.customer.city }} + "}}"');
      expect(quotedRes.cursor).toBe(quotedPos + "$json.customer.city".length);
    }

    // Two expressions where only the first is not closed
    const twoExprs = "A {{  B {{ $json.other }}";
    const firstPos = 5;
    const twoRes = insertDataField(twoExprs, "text-expression", CITY_PAYLOAD, firstPos, firstPos);
    expect(twoRes.ok).toBe(true);
    if (twoRes.ok) {
      expect(twoRes.text).toBe("A {{ $json.customer.city }} B {{ $json.other }}");
      expect(twoRes.cursor).toBe(firstPos + "$json.customer.city".length);
    }
  });

  it("replaces the whole value for number-expression", () => {
    expect(insertDataField("42", "number-expression", CITY_PAYLOAD, 1, 1)).toEqual({
      ok: true,
      text: "{{ $json.customer.city }}",
      cursor: "{{ $json.customer.city }}".length,
      replaceStart: 0,
      replaceEnd: 2,
      insertedText: "{{ $json.customer.city }}",
    });
  });

  it("handles json-expression in empty body, outside string, inside string, and inside {{ }} within a JSON string", () => {
    // Empty body -> valid JSON string
    const emptyRes = insertDataField("", "json-expression", NODE_PAYLOAD, 0, 0);
    expect(emptyRes.ok).toBe(true);
    if (emptyRes.ok) {
      expect(JSON.parse(emptyRes.text)).toBe('{{ $node["Step"].json.id }}');
      expect(emptyRes.cursor).toBe(emptyRes.text.length);
    }

    // Outside a string in JSON object -> adds quotes
    const outside = '{"id": }';
    const outsidePos = outside.indexOf("}");
    expect(isCursorInsideJsonString(outside, outsidePos)).toBe(false);
    const outsideRes = insertDataField(
      outside,
      "json-expression",
      NODE_PAYLOAD,
      outsidePos,
      outsidePos,
    );
    expect(outsideRes.ok).toBe(true);
    if (outsideRes.ok) {
      expect(JSON.parse(outsideRes.text)).toEqual({ id: '{{ $node["Step"].json.id }}' });
    }

    // Inside a JSON string, outside {{ }} -> escapes quotes without adding outer quotes
    const insideStr = '{"msg": "ID: "}';
    const insidePos = insideStr.indexOf('"}');
    expect(isCursorInsideJsonString(insideStr, insidePos)).toBe(true);
    const insideRes = insertDataField(
      insideStr,
      "json-expression",
      NODE_PAYLOAD,
      insidePos,
      insidePos,
    );
    expect(insideRes.ok).toBe(true);
    if (insideRes.ok) {
      expect(JSON.parse(insideRes.text)).toEqual({ msg: 'ID: {{ $node["Step"].json.id }}' });
    }

    // Point 1 exact example: inside JSON string AND inside {{ upper() }}
    const upperBody = '{"a":"{{ upper() }}"}';
    const upperPos = upperBody.indexOf(")");
    const upperRes = insertDataField(
      upperBody,
      "json-expression",
      TAG_FIRST_NAME_PAYLOAD,
      upperPos,
      upperPos,
    );
    expect(upperRes.ok).toBe(true);
    if (upperRes.ok) {
      expect(upperRes.text).toBe('{"a":"{{ upper($node[\\"Tag\\"].json[\\"first name\\"]) }}"}');
      expect(JSON.parse(upperRes.text)).toEqual({
        a: '{{ upper($node["Tag"].json["first name"]) }}',
      });
    }

    // Body where expression already contains \"text\" before the cursor
    const escapedQuotesBody = '{"a":"{{ concat(\\"text\\", ) }}"}';
    const eqPos = escapedQuotesBody.indexOf(")");
    const eqRes = insertDataField(escapedQuotesBody, "json-expression", CITY_PAYLOAD, eqPos, eqPos);
    expect(eqRes.ok).toBe(true);
    if (eqRes.ok) {
      expect(eqRes.text).toBe('{"a":"{{ concat(\\"text\\", $json.customer.city) }}"}');
      expect(JSON.parse(eqRes.text)).toEqual({
        a: '{{ concat("text", $json.customer.city) }}',
      });
    }

    // Body with an open {{ in a DIFFERENT string must NOT count for the second string
    const otherOpenBody = '{"a":"{{ unclosed","b":"Hi "}';
    const bPos = otherOpenBody.lastIndexOf('"');
    const otherOpenRes = insertDataField(
      otherOpenBody,
      "json-expression",
      CITY_PAYLOAD,
      bPos,
      bPos,
    );
    expect(otherOpenRes.ok).toBe(true);
    if (otherOpenRes.ok) {
      expect(otherOpenRes.text).toBe('{"a":"{{ unclosed","b":"Hi {{ $json.customer.city }}"}');
      expect(JSON.parse(otherOpenRes.text)).toEqual({
        a: "{{ unclosed",
        b: "Hi {{ $json.customer.city }}",
      });
    }

    // Half-typed {{ inside a JSON string auto-closes with " }}" before the closing quote
    const halfJsonBody = '{"a":"Hi {{ "}';
    const halfJsonPos = halfJsonBody.lastIndexOf('"');
    const halfJsonRes = insertDataField(
      halfJsonBody,
      "json-expression",
      TAG_FIRST_NAME_PAYLOAD,
      halfJsonPos,
      halfJsonPos,
    );
    expect(halfJsonRes.ok).toBe(true);
    if (halfJsonRes.ok) {
      expect(halfJsonRes.text).toBe('{"a":"Hi {{ $node[\\"Tag\\"].json[\\"first name\\"] }}"}');
      expect(JSON.parse(halfJsonRes.text)).toEqual({
        a: 'Hi {{ $node["Tag"].json["first name"] }}',
      });
      expect(halfJsonRes.cursor).toBe(
        halfJsonPos + '$node[\\"Tag\\"].json[\\"first name\\"]'.length,
      );
    }
  });

  it("handles field-path by replacing with plain path and rejecting non-input, list, or dotted names", () => {
    expect(insertDataField("old.path", "field-path", CITY_PAYLOAD, 2, 2)).toEqual({
      ok: true,
      text: "customer.city",
      cursor: "customer.city".length,
      replaceStart: 0,
      replaceEnd: 8,
      insertedText: "customer.city",
    });

    expect(insertDataField("old", "field-path", NODE_PAYLOAD)).toEqual({
      ok: false,
      reason: FIELD_PATH_REJECT_MESSAGE,
    });
    expect(insertDataField("old", "field-path", LIST_PAYLOAD)).toEqual({
      ok: false,
      reason: FIELD_PATH_REJECT_MESSAGE,
    });
    expect(insertDataField("old", "field-path", DOT_KEY_PAYLOAD)).toEqual({
      ok: false,
      reason: FIELD_PATH_REJECT_MESSAGE,
    });
  });
});
