package io.flowloom.api;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import io.flowloom.persistence.PostgresTestImages;
import io.flowloom.security.identity.AccessTokenIssuer;
import io.flowloom.security.identity.EmailAddress;
import io.flowloom.security.identity.User;
import io.flowloom.security.identity.UserId;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.http.HttpHeaders;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.client.RestTestClient;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@Testcontainers
class HealthEndpointTest {

  @Container @ServiceConnection
  static final PostgreSQLContainer postgres =
      new PostgreSQLContainer(PostgresTestImages.POSTGRES_IMAGE);

  @LocalServerPort private int port;

  @Autowired private JdbcTemplate jdbcTemplate;
  @Autowired private AccessTokenIssuer accessTokenIssuer;

  private RestTestClient client;

  @BeforeEach
  void setUp() {
    client = RestTestClient.bindToServer().baseUrl("http://localhost:" + port).build();
  }

  @Test
  void healthEndpointReturnsUp() {
    client
        .get()
        .uri("/actuator/health")
        .exchange()
        .expectStatus()
        .isOk()
        .expectBody()
        .jsonPath("$.status")
        .isEqualTo("UP");
  }

  @Test
  void healthEndpointOmitsComponentsAndDetails() {
    client
        .get()
        .uri("/actuator/health")
        .exchange()
        .expectStatus()
        .isOk()
        .expectBody()
        .jsonPath("$.components")
        .doesNotExist()
        .jsonPath("$.details")
        .doesNotExist();
  }

  @Test
  void envEndpointIsNotExposed() {
    client
        .get()
        .uri("/actuator/env")
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + validToken())
        .exchange()
        .expectStatus()
        .isNotFound();
  }

  @Test
  void infoEndpointIsNotExposed() {
    client
        .get()
        .uri("/actuator/info")
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + validToken())
        .exchange()
        .expectStatus()
        .isNotFound();
  }

  private String validToken() {
    User user =
        new User(
            new UserId(UUID.randomUUID()),
            EmailAddress.parse("health-check@example.com"),
            "Health Check",
            Instant.now());
    return accessTokenIssuer.issue(user).value();
  }

  @Test
  void startupAppliesFlywayMigrationAndCreatesCoreTables() {
    List<String> tables =
        jdbcTemplate.queryForList(
            "SELECT table_name FROM information_schema.tables "
                + "WHERE table_schema = 'public' AND table_type = 'BASE TABLE' "
                + "ORDER BY table_name",
            String.class);
    assertTrue(
        tables.containsAll(
            List.of(
                "invitations",
                "jobs",
                "members",
                "node_executions",
                "outbox_events",
                "refresh_tokens",
                "users",
                "webhook_endpoints",
                "workflow_runs",
                "workflow_versions",
                "workflows",
                "workspaces")));

    List<String> appliedVersions =
        jdbcTemplate.queryForList(
            "SELECT version FROM flyway_schema_history WHERE success = true ORDER BY installed_rank",
            String.class);
    assertEquals(List.of("1", "2", "3", "4", "5", "6", "7", "8"), appliedVersions);
  }
}
