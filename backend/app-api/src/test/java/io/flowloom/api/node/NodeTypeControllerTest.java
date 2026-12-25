package io.flowloom.api.node;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import io.flowloom.api.auth.LoginResponse;
import io.flowloom.persistence.PostgresTestImages;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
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
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@Testcontainers
class NodeTypeControllerTest {

  @Container @ServiceConnection
  static final PostgreSQLContainer postgres =
      new PostgreSQLContainer(PostgresTestImages.POSTGRES_IMAGE);

  @LocalServerPort private int port;

  @Autowired private JdbcTemplate jdbcTemplate;
  @Autowired private ObjectMapper objectMapper;

  private RestTestClient client;

  @BeforeEach
  void setUp() {
    jdbcTemplate.execute(
        "TRUNCATE TABLE outbox_events, webhook_endpoints, jobs, node_executions, workflow_runs, workflow_versions, workflows, invitations, refresh_tokens, members, workspaces, users");
    client = RestTestClient.bindToServer().baseUrl("http://localhost:" + port).build();
  }

  @Test
  void unauthenticatedRequestReturns401() {
    client.get().uri("/api/v1/node-types").exchange().expectStatus().isUnauthorized();
  }

  @Test
  void returnsAllNodeTypesInOrderWithExactFieldsAndCacheControl() throws IOException {
    String token = signUpAndLogin("nodes-user@example.com", "Nodes User").accessToken();

    byte[] rawBody =
        client
            .get()
            .uri("/api/v1/node-types")
            .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
            .exchange()
            .expectStatus()
            .isOk()
            .expectHeader()
            .value(
                HttpHeaders.CACHE_CONTROL,
                cc -> {
                  assertNotNull(cc);
                  assertTrue(cc.contains("private"), cc);
                  assertTrue(cc.contains("max-age=3600"), cc);
                })
            .expectBody()
            .returnResult()
            .getResponseBody();

    assertNotNull(rawBody);
    JsonNode actualJson = objectMapper.readTree(rawBody);
    try (InputStream in = NodeTypeControllerTest.class.getResourceAsStream("/node-types.json")) {
      assertNotNull(in, "Missing /node-types.json");
      JsonNode expectedJson =
          objectMapper.readTree(new String(in.readAllBytes(), StandardCharsets.UTF_8));
      assertEquals(
          expectedJson,
          actualJson,
          "GET /api/v1/node-types response drifted from src/test/resources/node-types.json");
    }

    NodeTypeListResponse response =
        objectMapper.treeToValue(actualJson, NodeTypeListResponse.class);
    assertNotNull(response);
    assertEquals(
        List.of("manualTrigger", "webhookTrigger", "set", "if", "httpRequest"),
        response.nodeTypes().stream().map(NodeTypeResponse::type).toList());

    for (NodeTypeResponse nodeType : response.nodeTypes()) {
      assertNotNull(nodeType.parameters(), "parameters must never be null for " + nodeType.type());
      assertEquals(ParameterSchemaJson.DRAFT_2020_12, nodeType.parameters().get("$schema"));
    }

    NodeTypeResponse manual = response.nodeTypes().get(0);
    assertEquals(1, manual.version());
    assertEquals("Manual trigger", manual.label());
    assertEquals("Manual trigger", manual.defaultName());
    assertEquals("Run this workflow on demand with test data", manual.description());
    assertEquals("triggers", manual.group());
    assertEquals("manualTrigger", manual.icon());
    assertTrue(manual.trigger());
    assertEquals(0, manual.inputs());
    assertEquals(List.of("main"), manual.outputs());

    NodeTypeResponse webhook = response.nodeTypes().get(1);
    assertEquals("Webhook trigger", webhook.label());
    assertEquals("Webhook", webhook.defaultName());
    assertTrue(webhook.trigger());

    NodeTypeResponse ifNode = response.nodeTypes().get(3);
    assertEquals("if", ifNode.type());
    assertEquals("actions", ifNode.group());
    assertFalse(ifNode.trigger());
    assertEquals(1, ifNode.inputs());
    assertEquals(List.of("true", "false"), ifNode.outputs());
  }

  private LoginResponse signUpAndLogin(String email, String displayName) {
    client
        .post()
        .uri("/api/v1/auth/signup")
        .contentType(MediaType.APPLICATION_JSON)
        .body(
            Map.of("email", email, "password", "correct-horse-battery", "displayName", displayName))
        .exchange()
        .expectStatus()
        .isCreated();

    LoginResponse login =
        client
            .post()
            .uri("/api/v1/auth/login")
            .contentType(MediaType.APPLICATION_JSON)
            .body(Map.of("email", email, "password", "correct-horse-battery"))
            .exchange()
            .expectStatus()
            .isOk()
            .expectBody(LoginResponse.class)
            .returnResult()
            .getResponseBody();
    assertNotNull(login);
    return login;
  }
}
