package io.flowloom.nodes.core;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import io.flowloom.engine.graph.Node;
import io.flowloom.engine.graph.NodeId;
import io.flowloom.engine.graph.NodeType;
import io.flowloom.engine.graph.Position;
import io.flowloom.node.HttpRequestData;
import io.flowloom.node.HttpResponseData;
import io.flowloom.node.HttpTransport;
import io.flowloom.node.HttpTransportException;
import io.flowloom.node.HttpTransportException.Kind;
import io.flowloom.node.JsonCodec;
import io.flowloom.node.NodeContext;
import io.flowloom.node.NodeResult;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.Test;

class HttpRequestNodeTest {

  private final HttpRequestNode httpNode = new HttpRequestNode();
  private final WebhookTriggerNode webhookNode = new WebhookTriggerNode();

  private static final JsonCodec FAKE_JSON =
      new JsonCodec() {
        @Override
        public Object parse(byte[] bytes) {
          String s = new String(bytes, StandardCharsets.UTF_8).trim();
          if ("{\"ok\":true}".equals(s)) {
            return Map.of("ok", true);
          }
          throw new IllegalArgumentException("bad json");
        }

        @Override
        public byte[] write(Object value) {
          return String.valueOf(value).getBytes(StandardCharsets.UTF_8);
        }
      };

  private static NodeContext ctx(Map<String, Object> params, HttpTransport transport) {
    Node node =
        new Node(new NodeId("h1"), NodeType.HTTP_REQUEST, "HTTP", params, new Position(0, 0));
    return new NodeContext(node, Map.of(), UUID.randomUUID(), 1, transport, FAKE_JSON);
  }

  @Test
  void webhookTriggerOutputsInputOnMainPort() {
    Map<String, Object> payload = Map.of("body", Map.of("amount", 250));
    Node node =
        new Node(new NodeId("w1"), NodeType.WEBHOOK_TRIGGER, "Hook", Map.of(), new Position(0, 0));
    NodeResult res = webhookNode.execute(new NodeContext(node, payload, UUID.randomUUID(), 1));
    assertEquals(new NodeResult.Success("main", payload), res);
  }

  @Test
  void happyPathEncodesQueryParsesJsonAndFallsBackToTextOnInvalidJson() {
    AtomicReference<HttpRequestData> captured = new AtomicReference<>();
    HttpTransport jsonTransport =
        req -> {
          captured.set(req);
          return new HttpResponseData(
              200,
              Map.of("Content-Type", "application/json; charset=utf-8", "X-Custom", "val"),
              "{\"ok\":true}".getBytes(StandardCharsets.UTF_8));
        };

    Map<String, Object> query = new LinkedHashMap<>();
    query.put("q", "hello world");
    query.put("limit", 10);
    query.put("active", true);

    NodeResult res =
        httpNode.execute(
            ctx(
                Map.of(
                    "method",
                    "POST",
                    "url",
                    "https://api.example.com/items?existing=1",
                    "query",
                    query,
                    "headers",
                    Map.of("X-Req", "1"),
                    "body",
                    Map.of("a", 1)),
                jsonTransport));

    assertTrue(res instanceof NodeResult.Success);
    NodeResult.Success ok = (NodeResult.Success) res;
    assertEquals("main", ok.outputPort());
    assertEquals(200, ok.output().get("statusCode"));
    assertEquals(Map.of("ok", true), ok.output().get("body"));
    @SuppressWarnings("unchecked")
    Map<String, String> respHeaders = (Map<String, String>) ok.output().get("headers");
    assertEquals("val", respHeaders.get("x-custom"));
    assertEquals(
        "https://api.example.com/items?existing=1&q=hello%20world&limit=10&active=true",
        captured.get().uri().toASCIIString());
    assertEquals("application/json", captured.get().headers().get("Content-Type"));

    // Invalid JSON with application/json content-type falls back to UTF-8 text
    HttpTransport badJsonTransport =
        req ->
            new HttpResponseData(
                200,
                Map.of("Content-Type", "application/json"),
                "not-json".getBytes(StandardCharsets.UTF_8));
    NodeResult fallback =
        httpNode.execute(ctx(Map.of("url", "https://api.example.com/raw"), badJsonTransport));
    assertEquals("not-json", ((NodeResult.Success) fallback).output().get("body"));

    // Plain text response
    HttpTransport textTransport =
        req ->
            new HttpResponseData(
                200,
                Map.of("Content-Type", "text/plain"),
                "hello".getBytes(StandardCharsets.UTF_8));
    NodeResult textRes =
        httpNode.execute(ctx(Map.of("url", "https://api.example.com/txt"), textTransport));
    assertEquals("hello", ((NodeResult.Success) textRes).output().get("body"));
  }

  @Test
  void mapsHttpStatusCodesAndTransportExceptionsToRetryability() {
    for (int retryableStatus : new int[] {408, 429, 500, 503}) {
      NodeResult res =
          httpNode.execute(
              ctx(
                  Map.of("url", "https://api.example.com/secret?token=xyz"),
                  req -> new HttpResponseData(retryableStatus, Map.of(), new byte[0])));
      NodeResult.Failure failure = (NodeResult.Failure) res;
      assertEquals("http_error", failure.code());
      assertTrue(failure.retryable());
      assertFalse(failure.message().contains("token=xyz"));
    }

    NodeResult badReq =
        httpNode.execute(
            ctx(
                Map.of("url", "https://api.example.com/x"),
                req -> new HttpResponseData(400, Map.of(), new byte[0])));
    assertEquals("http_error", ((NodeResult.Failure) badReq).code());
    assertFalse(((NodeResult.Failure) badReq).retryable());

    assertTransportError(Kind.TIMEOUT, "timeout", true);
    assertTransportError(Kind.CONNECT_FAILED, "connect_failed", true);
    assertTransportError(Kind.BLOCKED_ADDRESS, "blocked_address", false);
    assertTransportError(Kind.RESPONSE_TOO_LARGE, "response_too_large", false);
    assertTransportError(Kind.TOO_MANY_REDIRECTS, "too_many_redirects", false);
    assertTransportError(Kind.INVALID_URL, "invalid_url", false);
  }

  @Test
  void rejectsInvalidParametersAndBodyOnGetOrDelete() {
    HttpTransport unused = req -> new HttpResponseData(200, Map.of(), new byte[0]);

    assertInvalid(
        httpNode.execute(ctx(Map.of("url", "https://user:pass@example.com/path"), unused)));
    assertInvalid(
        httpNode.execute(
            ctx(Map.of("method", "GET", "url", "https://example.com", "body", Map.of()), unused)));
    assertInvalid(
        httpNode.execute(
            ctx(
                Map.of("method", "DELETE", "url", "https://example.com", "body", Map.of()),
                unused)));
    assertInvalid(httpNode.execute(ctx(Map.of("url", "ftp://example.com/file"), unused)));
    assertInvalid(
        httpNode.execute(ctx(Map.of("url", "https://example.com", "timeoutMs", 99_999), unused)));
  }

  private void assertTransportError(Kind kind, String expectedCode, boolean expectedRetryable) {
    NodeResult res =
        httpNode.execute(
            ctx(
                Map.of("url", "https://api.example.com/x"),
                req -> {
                  throw new HttpTransportException(kind, "failed");
                }));
    NodeResult.Failure f = (NodeResult.Failure) res;
    assertEquals(expectedCode, f.code());
    assertEquals(expectedRetryable, f.retryable());
  }

  private static void assertInvalid(NodeResult result) {
    assertTrue(result instanceof NodeResult.Failure);
    NodeResult.Failure f = (NodeResult.Failure) result;
    assertEquals("invalid_parameters", f.code());
    assertFalse(f.retryable());
  }
}
