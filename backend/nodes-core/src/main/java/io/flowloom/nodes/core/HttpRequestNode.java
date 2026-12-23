package io.flowloom.nodes.core;

import io.flowloom.engine.graph.NodeType;
import io.flowloom.node.HttpRequestData;
import io.flowloom.node.HttpResponseData;
import io.flowloom.node.HttpTransportException;
import io.flowloom.node.NodeContext;
import io.flowloom.node.NodeDescriptor;
import io.flowloom.node.NodeExecutor;
import io.flowloom.node.NodeGroup;
import io.flowloom.node.NodeResult;
import io.flowloom.node.ParameterField;
import io.flowloom.node.ParameterSchema;
import java.net.URI;
import java.net.URISyntaxException;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

public final class HttpRequestNode implements NodeExecutor {

  private static final String INVALID_PARAMETERS = "invalid_parameters";
  private static final List<String> ALLOWED_METHODS =
      List.of("GET", "POST", "PUT", "PATCH", "DELETE");
  private static final List<String> BODY_METHODS = List.of("POST", "PUT", "PATCH");
  private static final int DEFAULT_TIMEOUT_MS = 10_000;
  private static final int MIN_TIMEOUT_MS = 1;
  private static final int MAX_TIMEOUT_MS = 30_000;

  public static final ParameterSchema PARAMETERS =
      new ParameterSchema(
          null,
          List.of(
              new ParameterField.SelectField(
                  "method",
                  "Method",
                  false,
                  null,
                  "GET",
                  ALLOWED_METHODS.stream().map(m -> new ParameterField.SelectOption(m, m)).toList(),
                  true,
                  "Choose a valid HTTP method"),
              new ParameterField.TextField(
                  "url",
                  "URL",
                  true,
                  null,
                  "",
                  "https://api.example.com/items",
                  ParameterField.TextFormat.URL,
                  true,
                  "Enter a URL",
                  "Enter a valid http or https URL",
                  "URL cannot include a username or password"),
              new ParameterField.KeyValueField(
                  "headers",
                  "Headers",
                  false,
                  null,
                  Set.of(ParameterField.KeyValueType.STRING),
                  true,
                  "header",
                  "+ Add header",
                  "Headers must be key-value pairs",
                  "Every header needs a name",
                  "Duplicate header name",
                  "Header values must be text"),
              new ParameterField.KeyValueField(
                  "query",
                  "Query parameters",
                  false,
                  null,
                  Set.of(
                      ParameterField.KeyValueType.STRING,
                      ParameterField.KeyValueType.NUMBER,
                      ParameterField.KeyValueType.BOOLEAN),
                  true,
                  "query",
                  "+ Add query",
                  "Query parameters must be key-value pairs",
                  "Every query parameter needs a name",
                  "Duplicate query parameter name",
                  "Query values must be text, number, or true/false"),
              new ParameterField.JsonField(
                  "body",
                  "Body (JSON)",
                  false,
                  new ParameterField.VisibleWhen("method", BODY_METHODS),
                  "{\"key\": \"value\"}",
                  true,
                  "Enter valid JSON",
                  "Body is only allowed for POST, PUT, or PATCH"),
              new ParameterField.DurationField(
                  "timeoutMs",
                  "Timeout (seconds)",
                  false,
                  null,
                  DEFAULT_TIMEOUT_MS,
                  MIN_TIMEOUT_MS,
                  MAX_TIMEOUT_MS,
                  1,
                  MAX_TIMEOUT_MS / 1000,
                  "Timeout must be between 1 and 30 seconds",
                  "Enter a whole number from 1 to 30"),
              new ParameterField.BooleanField(
                  "followRedirects",
                  "Follow redirects",
                  false,
                  null,
                  true,
                  "Must be true or false")));

  public static final NodeDescriptor DESCRIPTOR =
      new NodeDescriptor(
          NodeType.HTTP_REQUEST,
          1,
          "HTTP request",
          "HTTP request",
          "Call an external HTTP endpoint",
          NodeGroup.ACTIONS,
          "httpRequest",
          PARAMETERS);

  @Override
  public NodeType type() {
    return NodeType.HTTP_REQUEST;
  }

  @Override
  public NodeResult execute(NodeContext ctx) {
    if (ctx.http() == null || ctx.json() == null) {
      return new NodeResult.Failure(
          "internal_error", "HTTP transport and JSON codec are required", true);
    }

    Map<String, Object> params = ctx.node().parameters();

    // method
    String method = "GET";
    if (params.containsKey("method") && params.get("method") != null) {
      if (!(params.get("method") instanceof String rawMethod)) {
        return invalid("Parameter 'method' must be a string");
      }
      method = rawMethod.trim().toUpperCase(Locale.ROOT);
      if (!ALLOWED_METHODS.contains(method)) {
        return invalid("Parameter 'method' must be one of GET, POST, PUT, PATCH, DELETE");
      }
    }

    // url
    if (!(params.get("url") instanceof String rawUrl) || rawUrl.isBlank()) {
      return invalid("Parameter 'url' is required and must be a non-empty string");
    }
    URI baseUri;
    try {
      baseUri = new URI(rawUrl.trim());
    } catch (URISyntaxException ex) {
      return invalid("Parameter 'url' is not a valid URI");
    }
    String scheme = baseUri.getScheme() == null ? "" : baseUri.getScheme().toLowerCase(Locale.ROOT);
    if (!baseUri.isAbsolute()
        || (!"http".equals(scheme) && !"https".equals(scheme))
        || baseUri.getHost() == null
        || baseUri.getHost().isBlank()) {
      return invalid("Parameter 'url' must be an absolute http or https URL");
    }
    if (baseUri.getRawUserInfo() != null) {
      return invalid("Parameter 'url' must not contain user credentials");
    }

    // headers
    Map<String, String> headers = new LinkedHashMap<>();
    if (params.containsKey("headers") && params.get("headers") != null) {
      if (!(params.get("headers") instanceof Map<?, ?> rawHeaders)) {
        return invalid("Parameter 'headers' must be an object of strings");
      }
      for (Map.Entry<?, ?> entry : rawHeaders.entrySet()) {
        if (!(entry.getKey() instanceof String key) || !(entry.getValue() instanceof String val)) {
          return invalid("Parameter 'headers' must contain only string keys and values");
        }
        headers.put(key, val);
      }
    }

    // query
    URI finalUri = baseUri;
    if (params.containsKey("query") && params.get("query") != null) {
      if (!(params.get("query") instanceof Map<?, ?> rawQuery)) {
        return invalid("Parameter 'query' must be an object");
      }
      StringBuilder queryBuilder = new StringBuilder();
      if (baseUri.getRawQuery() != null && !baseUri.getRawQuery().isEmpty()) {
        queryBuilder.append(baseUri.getRawQuery());
      }
      for (Map.Entry<?, ?> entry : rawQuery.entrySet()) {
        if (!(entry.getKey() instanceof String key)) {
          return invalid("Parameter 'query' keys must be strings");
        }
        Object val = entry.getValue();
        if (!(val instanceof String || val instanceof Number || val instanceof Boolean)) {
          return invalid("Parameter 'query' values must be string, number, or boolean");
        }
        if (!queryBuilder.isEmpty()) {
          queryBuilder.append('&');
        }
        queryBuilder.append(encodeQueryComponent(key));
        queryBuilder.append('=');
        queryBuilder.append(encodeQueryComponent(String.valueOf(val)));
      }
      try {
        String existing = baseUri.toASCIIString();
        int qIdx = existing.indexOf('?');
        int fIdx = existing.indexOf('#');
        String beforeQuery;
        String fragment = "";
        if (fIdx >= 0) {
          fragment = existing.substring(fIdx);
          beforeQuery =
              qIdx >= 0 && qIdx < fIdx ? existing.substring(0, qIdx) : existing.substring(0, fIdx);
        } else {
          beforeQuery = qIdx >= 0 ? existing.substring(0, qIdx) : existing;
        }
        String rebuilt =
            queryBuilder.isEmpty()
                ? beforeQuery + fragment
                : beforeQuery + "?" + queryBuilder + fragment;
        finalUri = new URI(rebuilt);
      } catch (URISyntaxException ex) {
        return invalid("Parameter 'query' produced an invalid URI");
      }
    }

    // body
    byte[] bodyBytes = null;
    if (params.containsKey("body") && params.get("body") != null) {
      if (!BODY_METHODS.contains(method)) {
        return invalid("Parameter 'body' is only allowed for POST, PUT, or PATCH");
      }
      bodyBytes = ctx.json().write(params.get("body"));
      boolean hasContentType =
          headers.keySet().stream().anyMatch(k -> "content-type".equalsIgnoreCase(k));
      if (!hasContentType) {
        headers.put("Content-Type", "application/json");
      }
    }

    // timeoutMs
    int timeoutMs = DEFAULT_TIMEOUT_MS;
    if (params.containsKey("timeoutMs") && params.get("timeoutMs") != null) {
      Object rawTimeout = params.get("timeoutMs");
      if (!(rawTimeout instanceof Number n) || !isIntegral(n)) {
        return invalid("Parameter 'timeoutMs' must be an integer between 1 and 30000");
      }
      long val = n.longValue();
      if (val < MIN_TIMEOUT_MS || val > MAX_TIMEOUT_MS) {
        return invalid("Parameter 'timeoutMs' must be between 1 and 30000");
      }
      timeoutMs = (int) val;
    }

    // followRedirects
    boolean followRedirects = true;
    if (params.containsKey("followRedirects") && params.get("followRedirects") != null) {
      if (!(params.get("followRedirects") instanceof Boolean b)) {
        return invalid("Parameter 'followRedirects' must be a boolean");
      }
      followRedirects = b;
    }

    HttpResponseData response;
    try {
      response =
          ctx.http()
              .execute(
                  new HttpRequestData(
                      method,
                      finalUri,
                      headers,
                      bodyBytes,
                      Duration.ofMillis(timeoutMs),
                      followRedirects));
    } catch (HttpTransportException ex) {
      return mapTransportFailure(ex.kind());
    }

    int status = response.status();
    if (status >= 200 && status < 300) {
      Object parsedBody = parseResponseBody(response, ctx);
      Map<String, Object> output = new LinkedHashMap<>();
      output.put("statusCode", status);
      output.put("headers", response.headers());
      output.put("body", parsedBody);
      return new NodeResult.Success("main", output);
    }

    boolean retryable = status == 408 || status == 429 || (status >= 500 && status < 600);
    return new NodeResult.Failure(
        "http_error", "HTTP request failed with status " + status, retryable);
  }

  private static Object parseResponseBody(HttpResponseData response, NodeContext ctx) {
    byte[] raw = response.body();
    String contentType = response.headers().get("content-type");
    if (isJsonContentType(contentType)) {
      try {
        return ctx.json().parse(raw);
      } catch (RuntimeException ignored) {
        // Invalid JSON despite JSON content-type -> fall back to UTF-8 text.
      }
    }
    return new String(raw, StandardCharsets.UTF_8);
  }

  private static boolean isJsonContentType(String contentType) {
    if (contentType == null) {
      return false;
    }
    String mediaType = contentType.split(";", 2)[0].trim().toLowerCase(Locale.ROOT);
    return "application/json".equals(mediaType) || mediaType.endsWith("+json");
  }

  private static NodeResult.Failure mapTransportFailure(HttpTransportException.Kind kind) {
    return switch (kind) {
      case TIMEOUT -> new NodeResult.Failure("timeout", "HTTP request timed out", true);
      case CONNECT_FAILED ->
          new NodeResult.Failure("connect_failed", "HTTP connection failed", true);
      case BLOCKED_ADDRESS ->
          new NodeResult.Failure("blocked_address", "HTTP target address is blocked", false);
      case RESPONSE_TOO_LARGE ->
          new NodeResult.Failure("response_too_large", "HTTP response exceeded size limit", false);
      case TOO_MANY_REDIRECTS ->
          new NodeResult.Failure(
              "too_many_redirects", "HTTP request exceeded redirect limit", false);
      case INVALID_URL -> new NodeResult.Failure("invalid_url", "HTTP URL is invalid", false);
    };
  }

  private static boolean isIntegral(Number n) {
    if (n instanceof Integer || n instanceof Long || n instanceof Short || n instanceof Byte) {
      return true;
    }
    double d = n.doubleValue();
    return Double.isFinite(d) && d == Math.rint(d);
  }

  private static String encodeQueryComponent(String value) {
    return URLEncoder.encode(value, StandardCharsets.UTF_8).replace("+", "%20");
  }

  private static NodeResult.Failure invalid(String message) {
    return new NodeResult.Failure(INVALID_PARAMETERS, message, false);
  }
}
