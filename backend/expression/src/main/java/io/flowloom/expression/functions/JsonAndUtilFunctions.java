package io.flowloom.expression.functions;

import static io.flowloom.expression.FunctionCategory.JSON;
import static io.flowloom.expression.FunctionCategory.UTIL;
import static io.flowloom.expression.ParamSpec.optional;
import static io.flowloom.expression.ParamSpec.required;
import static io.flowloom.expression.ValueType.ANY;
import static io.flowloom.expression.ValueType.ARRAY;
import static io.flowloom.expression.ValueType.BOOLEAN;
import static io.flowloom.expression.ValueType.NULL;
import static io.flowloom.expression.ValueType.NUMBER;
import static io.flowloom.expression.ValueType.OBJECT;
import static io.flowloom.expression.ValueType.STRING;
import static io.flowloom.expression.functions.FnSupport.chargeChars;
import static io.flowloom.expression.functions.FnSupport.deepEquals;
import static io.flowloom.expression.functions.FnSupport.fn;
import static io.flowloom.expression.functions.FnSupport.normalize;
import static io.flowloom.expression.functions.FnSupport.optionalBoolean;
import static io.flowloom.expression.functions.FnSupport.requireString;
import static io.flowloom.expression.functions.FnSupport.toText;
import static io.flowloom.expression.functions.FnSupport.typeName;
import static io.flowloom.expression.functions.FnSupport.wrongType;

import io.flowloom.expression.ExpressionFunction;
import io.flowloom.expression.FunctionException;
import io.flowloom.expression.FunctionSignature;
import java.math.BigDecimal;
import java.net.URLDecoder;
import java.net.URLEncoder;
import java.nio.ByteBuffer;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.CharsetDecoder;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Base64;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.Set;

final class JsonAndUtilFunctions {

  private JsonAndUtilFunctions() {}

  static List<ExpressionFunction> all() {
    return List.of(
        toJson(),
        parseJson(),
        base64Encode(),
        base64Decode(),
        urlEncode(),
        urlDecode(),
        hash(),
        length(),
        contains(),
        type(),
        isEmpty(),
        toStringFn());
  }

  private static ExpressionFunction toJson() {
    FunctionSignature sig =
        new FunctionSignature(
            "toJson",
            JSON,
            List.of(required("value", ANY), optional("pretty", BOOLEAN)),
            Set.of(STRING),
            "Serializes a value to compact or 2-space indented JSON.",
            "toJson({a: 1})",
            "\"{\\\"a\\\":1}\"");
    return fn(
        sig,
        (args, ctx) -> {
          Object val = args.get(0);
          boolean pretty = optionalBoolean(sig, args, 1, false);
          return JsonCodecSupport.write(val, pretty, ctx);
        });
  }

  private static ExpressionFunction parseJson() {
    FunctionSignature sig =
        new FunctionSignature(
            "parseJson",
            JSON,
            List.of(required("text", STRING)),
            Set.of(ANY),
            "Parses a JSON string into a value (max depth 64, duplicate keys rejected).",
            "parseJson('{\"a\":1}')",
            "{\"a\":1}");
    return fn(
        sig,
        (args, ctx) -> {
          String s = requireString(sig, args, 0);
          return JsonCodecSupport.parse(s, ctx);
        });
  }

  private static ExpressionFunction base64Encode() {
    FunctionSignature sig =
        new FunctionSignature(
            "base64Encode",
            UTIL,
            List.of(required("text", STRING)),
            Set.of(STRING),
            "Encodes UTF-8 text as standard Base64.",
            "base64Encode('hello')",
            "\"aGVsbG8=\"");
    return fn(
        sig,
        (args, ctx) -> {
          String s = requireString(sig, args, 0);
          chargeChars(ctx, s.length());
          byte[] bytes = s.getBytes(StandardCharsets.UTF_8);
          long encodedLen = ((bytes.length + 2L) / 3L) * 4L;
          if (encodedLen > Integer.MAX_VALUE) {
            ctx.checkStringLength(Integer.MAX_VALUE);
          }
          ctx.checkStringLength((int) encodedLen);
          return Base64.getEncoder().encodeToString(bytes);
        });
  }

  private static ExpressionFunction base64Decode() {
    FunctionSignature sig =
        new FunctionSignature(
            "base64Decode",
            UTIL,
            List.of(required("text", STRING)),
            Set.of(STRING),
            "Decodes standard Base64 into a valid UTF-8 string.",
            "base64Decode('aGVsbG8=')",
            "\"hello\"");
    return fn(
        sig,
        (args, ctx) -> {
          String s = requireString(sig, args, 0);
          chargeChars(ctx, s.length());
          byte[] decoded;
          try {
            decoded = Base64.getDecoder().decode(s);
          } catch (IllegalArgumentException e) {
            throw new FunctionException("base64Decode: invalid Base64 input");
          }
          CharsetDecoder decoder =
              StandardCharsets.UTF_8
                  .newDecoder()
                  .onMalformedInput(CodingErrorAction.REPORT)
                  .onUnmappableCharacter(CodingErrorAction.REPORT);
          try {
            String result = decoder.decode(ByteBuffer.wrap(decoded)).toString();
            ctx.checkStringLength(result.length());
            return result;
          } catch (CharacterCodingException e) {
            throw new FunctionException("base64Decode: decoded bytes are not valid UTF-8");
          }
        });
  }

  private static ExpressionFunction urlEncode() {
    FunctionSignature sig =
        new FunctionSignature(
            "urlEncode",
            UTIL,
            List.of(required("text", STRING)),
            Set.of(STRING),
            "Percent-encodes UTF-8 text for use in URLs.",
            "urlEncode('a b&c=1')",
            "\"a%20b%26c%3D1\"");
    return fn(
        sig,
        (args, ctx) -> {
          String s = requireString(sig, args, 0);
          chargeChars(ctx, s.length());
          String encoded = URLEncoder.encode(s, StandardCharsets.UTF_8).replace("+", "%20");
          ctx.checkStringLength(encoded.length());
          return encoded;
        });
  }

  private static ExpressionFunction urlDecode() {
    FunctionSignature sig =
        new FunctionSignature(
            "urlDecode",
            UTIL,
            List.of(required("text", STRING)),
            Set.of(STRING),
            "Decodes percent-encoded UTF-8 URL text.",
            "urlDecode('a%20b%26c%3D1')",
            "\"a b&c=1\"");
    return fn(
        sig,
        (args, ctx) -> {
          String s = requireString(sig, args, 0);
          chargeChars(ctx, s.length());
          try {
            String decoded = URLDecoder.decode(s, StandardCharsets.UTF_8);
            ctx.checkStringLength(decoded.length());
            return decoded;
          } catch (IllegalArgumentException e) {
            throw new FunctionException("urlDecode: invalid URL encoding");
          }
        });
  }

  private static ExpressionFunction hash() {
    FunctionSignature sig =
        new FunctionSignature(
            "hash",
            UTIL,
            List.of(required("text", STRING), required("algorithm", STRING)),
            Set.of(STRING),
            "Computes lowercase hex digest using md5, sha1, sha256, or sha512.",
            "hash('hello', 'sha256')",
            "\"2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824\"");
    return fn(
        sig,
        (args, ctx) -> {
          String s = requireString(sig, args, 0);
          String algo = requireString(sig, args, 1);
          chargeChars(ctx, s.length());
          String jca =
              switch (algo) {
                case "md5" -> "MD5";
                case "sha1" -> "SHA-1";
                case "sha256" -> "SHA-256";
                case "sha512" -> "SHA-512";
                default ->
                    throw new FunctionException(
                        "hash: unsupported algorithm '"
                            + algo
                            + "' (allowed: md5, sha1, sha256, sha512)");
              };
          try {
            MessageDigest md = MessageDigest.getInstance(jca);
            byte[] digest = md.digest(s.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(digest);
          } catch (NoSuchAlgorithmException e) {
            throw new FunctionException("hash: unavailable algorithm '" + algo + "'");
          }
        });
  }

  private static ExpressionFunction length() {
    FunctionSignature sig =
        new FunctionSignature(
            "length",
            UTIL,
            List.of(required("value", STRING, ARRAY, OBJECT)),
            Set.of(NUMBER),
            "Returns code-point length of a string, element count of an array, or key count of an object.",
            "length('hello')",
            "5");
    return fn(
        sig,
        (args, ctx) -> {
          Object v = args.get(0);
          if (v instanceof String s) {
            return BigDecimal.valueOf(s.codePointCount(0, s.length()));
          }
          if (v instanceof List<?> l) {
            return BigDecimal.valueOf(l.size());
          }
          if (v instanceof Map<?, ?> m) {
            return BigDecimal.valueOf(m.size());
          }
          throw wrongType(sig, 0, "a string, array, or object", v);
        });
  }

  private static ExpressionFunction contains() {
    FunctionSignature sig =
        new FunctionSignature(
            "contains",
            UTIL,
            List.of(required("container", STRING, ARRAY), required("item", ANY)),
            Set.of(BOOLEAN),
            "Checks if a string contains a substring or an array contains an element (deep equality).",
            "contains([1, 2, 3], 2)",
            "true");
    return fn(
        sig,
        (args, ctx) -> {
          Object container = args.get(0);
          Object item = normalize(args.get(1));
          if (container instanceof String s) {
            if (!(item instanceof String sub)) {
              throw wrongType(sig, 1, "a string", item);
            }
            chargeChars(ctx, s.length());
            return s.contains(sub);
          }
          if (container instanceof List<?> list) {
            for (Object elem : list) {
              ctx.chargeSteps(1);
              if (deepEquals(elem, item, ctx)) {
                return Boolean.TRUE;
              }
            }
            return Boolean.FALSE;
          }
          throw wrongType(sig, 0, "a string or array", container);
        });
  }

  private static ExpressionFunction type() {
    FunctionSignature sig =
        new FunctionSignature(
            "type",
            UTIL,
            List.of(required("value", ANY, NULL)),
            Set.of(STRING),
            "Returns the runtime type name: null, boolean, number, string, array, or object.",
            "type(null)",
            "\"null\"");
    return fn(sig, (args, ctx) -> typeName(normalize(args.get(0))));
  }

  private static ExpressionFunction isEmpty() {
    FunctionSignature sig =
        new FunctionSignature(
            "isEmpty",
            UTIL,
            List.of(required("value", ANY, NULL)),
            Set.of(BOOLEAN),
            "Returns true for null, empty string, empty array, or empty object; false otherwise.",
            "isEmpty([])",
            "true");
    return fn(
        sig,
        (args, ctx) -> {
          Object v = normalize(args.get(0));
          if (v == null) {
            return Boolean.TRUE;
          }
          if (v instanceof String s) {
            return s.isEmpty();
          }
          if (v instanceof List<?> l) {
            return l.isEmpty();
          }
          if (v instanceof Map<?, ?> m) {
            return m.isEmpty();
          }
          return Boolean.FALSE;
        });
  }

  private static ExpressionFunction toStringFn() {
    FunctionSignature sig =
        new FunctionSignature(
            "toString",
            UTIL,
            List.of(required("value", ANY, NULL)),
            Set.of(STRING),
            "Converts any value to its template text form (null becomes empty string).",
            "toString(42)",
            "\"42\"");
    return fn(sig, (args, ctx) -> toText(args.get(0), ctx));
  }
}
