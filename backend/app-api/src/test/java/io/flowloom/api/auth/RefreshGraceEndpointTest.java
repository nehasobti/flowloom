package io.flowloom.api.auth;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;

import io.flowloom.persistence.PostgresTestImages;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.client.RestTestClient;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;

@SpringBootTest(
    webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
    properties = "flowloom.security.refresh-token-reuse-grace=30s")
@Testcontainers
class RefreshGraceEndpointTest {

  @Container @ServiceConnection
  static final PostgreSQLContainer postgres =
      new PostgreSQLContainer(PostgresTestImages.POSTGRES_IMAGE);

  @LocalServerPort private int port;

  @Autowired private JdbcTemplate jdbcTemplate;

  private RestTestClient client;

  @BeforeEach
  void setUp() {
    jdbcTemplate.execute(
        "TRUNCATE TABLE outbox_events, webhook_endpoints, jobs, node_executions, workflow_runs, workflow_versions, workflows, invitations, refresh_tokens, members, workspaces, users");
    client = RestTestClient.bindToServer().baseUrl("http://localhost:" + port).build();
  }

  @Test
  void parallelRefreshesWithSameTokenBothSucceedWithinGraceWindow() throws Exception {
    client
        .post()
        .uri("/api/v1/auth/signup")
        .contentType(MediaType.APPLICATION_JSON)
        .body(
            """
            {
              "email": "grace@example.com",
              "password": "correct-horse-battery",
              "displayName": "Grace User"
            }
            """)
        .exchange()
        .expectStatus()
        .isCreated();

    LoginResponse initial =
        client
            .post()
            .uri("/api/v1/auth/login")
            .contentType(MediaType.APPLICATION_JSON)
            .body(
                """
                {
                  "email": "grace@example.com",
                  "password": "correct-horse-battery"
                }
                """)
            .exchange()
            .expectStatus()
            .isOk()
            .expectBody(LoginResponse.class)
            .returnResult()
            .getResponseBody();
    assertNotNull(initial);

    String refreshPayload = "{\"refreshToken\":\"%s\"}".formatted(initial.refreshToken());
    CountDownLatch ready = new CountDownLatch(2);
    CountDownLatch start = new CountDownLatch(1);

    LoginResponse first;
    LoginResponse second;
    try (ExecutorService executor = Executors.newFixedThreadPool(2)) {
      Future<LoginResponse> f1 = executor.submit(() -> postRefresh(ready, start, refreshPayload));
      Future<LoginResponse> f2 = executor.submit(() -> postRefresh(ready, start, refreshPayload));
      ready.await();
      start.countDown();
      first = f1.get();
      second = f2.get();
    }

    assertNotNull(first);
    assertNotNull(second);
    assertNotEquals(first.refreshToken(), second.refreshToken());

    // Both returned access tokens work on /api/v1/me
    for (LoginResponse pair : new LoginResponse[] {first, second}) {
      client
          .get()
          .uri("/api/v1/me")
          .header(HttpHeaders.AUTHORIZATION, "Bearer " + pair.accessToken())
          .exchange()
          .expectStatus()
          .isOk()
          .expectBody()
          .jsonPath("$.email")
          .isEqualTo("grace@example.com");
    }

    // Both returned refresh tokens work afterwards
    for (LoginResponse pair : new LoginResponse[] {first, second}) {
      LoginResponse next =
          client
              .post()
              .uri("/api/v1/auth/refresh")
              .contentType(MediaType.APPLICATION_JSON)
              .body("{\"refreshToken\":\"%s\"}".formatted(pair.refreshToken()))
              .exchange()
              .expectStatus()
              .isOk()
              .expectBody(LoginResponse.class)
              .returnResult()
              .getResponseBody();
      assertNotNull(next);
      assertEquals("Bearer", next.tokenType());
    }
  }

  private LoginResponse postRefresh(
      CountDownLatch ready, CountDownLatch start, String refreshPayload) throws Exception {
    RestTestClient threadClient =
        RestTestClient.bindToServer().baseUrl("http://localhost:" + port).build();
    ready.countDown();
    start.await();
    return threadClient
        .post()
        .uri("/api/v1/auth/refresh")
        .contentType(MediaType.APPLICATION_JSON)
        .body(refreshPayload)
        .exchange()
        .expectStatus()
        .isOk()
        .expectBody(LoginResponse.class)
        .returnResult()
        .getResponseBody();
  }
}
