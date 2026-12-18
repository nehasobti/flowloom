package io.flowloom.worker.http;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

import com.sun.net.httpserver.HttpServer;
import io.flowloom.node.HttpRequestData;
import io.flowloom.node.HttpResponseData;
import io.flowloom.node.HttpTransportException;
import io.flowloom.node.HttpTransportException.Kind;
import java.io.IOException;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

class ApacheHttpTransportTest {

  private static HttpServer server;
  private static int port;

  @BeforeAll
  static void startServer() throws IOException {
    server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    port = server.getAddress().getPort();

    server.createContext(
        "/ok",
        exchange -> {
          byte[] body = "{\"hello\":\"world\"}".getBytes(StandardCharsets.UTF_8);
          exchange.getResponseHeaders().add("Content-Type", "application/json");
          exchange.getResponseHeaders().add("X-Multi", "a");
          exchange.getResponseHeaders().add("X-Multi", "b");
          exchange.sendResponseHeaders(200, body.length);
          try (OutputStream os = exchange.getResponseBody()) {
            os.write(body);
          }
        });

    server.createContext(
        "/redirect-blocked",
        exchange -> {
          exchange.getResponseHeaders().add("Location", "http://127.0.0.2/secret");
          exchange.sendResponseHeaders(302, -1);
          exchange.close();
        });

    server.createContext(
        "/redirect-loop",
        exchange -> {
          exchange
              .getResponseHeaders()
              .add("Location", "http://127.0.0.1:" + port + "/redirect-loop");
          exchange.sendResponseHeaders(302, -1);
          exchange.close();
        });

    server.createContext(
        "/slow",
        exchange -> {
          try {
            Thread.sleep(1500);
          } catch (InterruptedException ignored) {
            Thread.currentThread().interrupt();
          }
          byte[] body = "slow".getBytes(StandardCharsets.UTF_8);
          exchange.sendResponseHeaders(200, body.length);
          try (OutputStream os = exchange.getResponseBody()) {
            os.write(body);
          }
        });

    server.createContext(
        "/huge",
        exchange -> {
          byte[] chunk = new byte[64 * 1024];
          exchange.sendResponseHeaders(200, 0);
          try (OutputStream os = exchange.getResponseBody()) {
            for (int i = 0; i < 20; i++) {
              os.write(chunk);
            }
          }
        });

    server.start();
  }

  @AfterAll
  static void stopServer() {
    if (server != null) {
      server.stop(0);
    }
  }

  @ParameterizedTest
  @ValueSource(
      strings = {
        "http://127.0.0.1/",
        "http://localhost/",
        "http://[::1]/",
        "http://[::ffff:127.0.0.1]/",
        "http://169.254.169.254/latest/meta-data/",
        "http://10.0.0.1/"
      })
  void blocksPrivateAndLoopbackAddressesWhenAllowListIsEmpty(String url) throws IOException {
    try (ApacheHttpTransport transport = new ApacheHttpTransport(List.of())) {
      HttpTransportException ex =
          assertThrows(
              HttpTransportException.class,
              () ->
                  transport.execute(
                      new HttpRequestData(
                          "GET", URI.create(url), Map.of(), null, Duration.ofSeconds(2), true)));
      assertEquals(Kind.BLOCKED_ADDRESS, ex.kind());
    }
  }

  @Test
  void allowsExplicitLoopbackCidrAndEnforcesRedirectSsrfTimeoutSizeAndRedirectLimits()
      throws IOException {
    try (ApacheHttpTransport transport = new ApacheHttpTransport(List.of("127.0.0.1/32"))) {
      // Happy path
      HttpResponseData ok =
          transport.execute(
              new HttpRequestData(
                  "GET",
                  URI.create("http://127.0.0.1:" + port + "/ok"),
                  Map.of(),
                  null,
                  Duration.ofSeconds(2),
                  true));
      assertEquals(200, ok.status());
      assertEquals("a, b", ok.headers().get("x-multi"));
      assertEquals("{\"hello\":\"world\"}", new String(ok.body(), StandardCharsets.UTF_8));

      // Redirect from allowed 127.0.0.1 to blocked 127.0.0.2
      HttpTransportException redirectBlocked =
          assertThrows(
              HttpTransportException.class,
              () ->
                  transport.execute(
                      new HttpRequestData(
                          "GET",
                          URI.create("http://127.0.0.1:" + port + "/redirect-blocked"),
                          Map.of(),
                          null,
                          Duration.ofSeconds(2),
                          true)));
      assertEquals(Kind.BLOCKED_ADDRESS, redirectBlocked.kind());

      // Too many redirects
      HttpTransportException loop =
          assertThrows(
              HttpTransportException.class,
              () ->
                  transport.execute(
                      new HttpRequestData(
                          "GET",
                          URI.create("http://127.0.0.1:" + port + "/redirect-loop"),
                          Map.of(),
                          null,
                          Duration.ofSeconds(2),
                          true)));
      assertEquals(Kind.TOO_MANY_REDIRECTS, loop.kind());

      // Timeout
      HttpTransportException timeout =
          assertThrows(
              HttpTransportException.class,
              () ->
                  transport.execute(
                      new HttpRequestData(
                          "GET",
                          URI.create("http://127.0.0.1:" + port + "/slow"),
                          Map.of(),
                          null,
                          Duration.ofMillis(250),
                          true)));
      assertEquals(Kind.TIMEOUT, timeout.kind());

      // 1 MiB+ response
      HttpTransportException huge =
          assertThrows(
              HttpTransportException.class,
              () ->
                  transport.execute(
                      new HttpRequestData(
                          "GET",
                          URI.create("http://127.0.0.1:" + port + "/huge"),
                          Map.of(),
                          null,
                          Duration.ofSeconds(5),
                          true)));
      assertEquals(Kind.RESPONSE_TOO_LARGE, huge.kind());
    }
  }
}
