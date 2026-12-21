package io.flowloom.api.expression;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import io.flowloom.api.auth.LoginResponse;
import io.flowloom.api.workflow.WorkflowResponse;
import io.flowloom.api.workspace.WorkspaceResponse;
import io.flowloom.expression.functions.StandardFunctions;
import io.flowloom.persistence.PostgresTestImages;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.UUID;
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

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@Testcontainers
class ExpressionEndpointTest {

  @Container @ServiceConnection
  static final PostgreSQLContainer postgres =
      new PostgreSQLContainer(PostgresTestImages.POSTGRES_IMAGE);

  @LocalServerPort private int port;

  @Autowired private JdbcTemplate jdbcTemplate;

  private RestTestClient client;

  @BeforeEach
  void setUp() {
    jdbcTemplate.execute(
        "TRUNCATE TABLE outbox_events, webhook_endpoints, jobs, node_executions, workflow_runs, workflows, invitations, refresh_tokens, members, workspaces, users");
    client = RestTestClient.bindToServer().baseUrl("http://localhost:" + port).build();
  }

  @Test
  void unauthenticatedRequestReturns401() {
    client
        .post()
        .uri("/api/v1/expressions/validate")
        .contentType(MediaType.APPLICATION_JSON)
        .body(Map.of("texts", List.of("{{ $json.x }}")))
        .exchange()
        .expectStatus()
        .isUnauthorized();

    client.get().uri("/api/v1/expressions/functions").exchange().expectStatus().isUnauthorized();
  }

  @Test
  void listsAllStandardFunctionsSortedWithCacheControl() {
    String token = signUpAndLogin("fn-user@example.com", "Fn User").accessToken();

    ExpressionFunctionsResponse response =
        client
            .get()
            .uri("/api/v1/expressions/functions")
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
            .expectBody(ExpressionFunctionsResponse.class)
            .returnResult()
            .getResponseBody();

    assertNotNull(response);
    assertEquals(StandardFunctions.registry().asMap().size(), response.functions().size());

    List<String> names =
        response.functions().stream().map(ExpressionFunctionResponse::name).toList();
    assertEquals(names.stream().sorted().toList(), names);

    ExpressionFunctionResponse upper =
        response.functions().stream()
            .filter(f -> "upper".equals(f.name()))
            .findFirst()
            .orElseThrow();
    assertEquals("upper(text: string) -> string", upper.signature());
    assertFalse(upper.description().isBlank());
    assertFalse(upper.example().isBlank());
  }

  @Test
  void validatesTemplatesInOrderWithExactUtf16Offsets() {
    String token = signUpAndLogin("expr-user@example.com", "Expr User").accessToken();
    String badInput = "Hi {{ $json. }}";

    ValidateExpressionsResponse response =
        client
            .post()
            .uri("/api/v1/expressions/validate")
            .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
            .contentType(MediaType.APPLICATION_JSON)
            .body(
                Map.of(
                    "texts",
                    List.of("plain text", "Hi {{ $json.name }}", badInput, "Prefix {{ 1 + }}")))
            .exchange()
            .expectStatus()
            .isOk()
            .expectBody(ValidateExpressionsResponse.class)
            .returnResult()
            .getResponseBody();

    assertNotNull(response);
    assertEquals(4, response.results().size());
    assertTrue(response.results().get(0).errors().isEmpty());
    assertTrue(response.results().get(1).errors().isEmpty());

    List<ExpressionValidationErrorResponse> badErrors = response.results().get(2).errors();
    assertFalse(badErrors.isEmpty());
    ExpressionValidationErrorResponse first = badErrors.getFirst();
    assertTrue(first.start() >= 3 && first.start() <= badInput.length(), "start=" + first.start());
    assertTrue(first.end() >= first.start() && first.end() <= badInput.length());
    assertFalse(first.message().isBlank());

    List<ExpressionValidationErrorResponse> plusErrors = response.results().get(3).errors();
    assertFalse(plusErrors.isEmpty());
    assertTrue(plusErrors.getFirst().start() >= 7);
  }

  @Test
  void enforcesRequestLimitsWith400ProblemJson() {
    String token = signUpAndLogin("limits-user@example.com", "Limits User").accessToken();

    // Missing texts
    client
        .post()
        .uri("/api/v1/expressions/validate")
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
        .contentType(MediaType.APPLICATION_JSON)
        .body("{}")
        .exchange()
        .expectStatus()
        .isBadRequest()
        .expectHeader()
        .contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON)
        .expectBody()
        .jsonPath("$.errors[0].field")
        .isEqualTo("texts");

    // Too many texts (> 50)
    List<String> tooMany = Collections.nCopies(51, "ok");
    client
        .post()
        .uri("/api/v1/expressions/validate")
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
        .contentType(MediaType.APPLICATION_JSON)
        .body(Map.of("texts", tooMany))
        .exchange()
        .expectStatus()
        .isBadRequest()
        .expectHeader()
        .contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON)
        .expectBody()
        .jsonPath("$.errors[0].code")
        .isEqualTo("too_many_texts");

    // Text too long (> 10,000)
    String tooLong = "a".repeat(10_001);
    client
        .post()
        .uri("/api/v1/expressions/validate")
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
        .contentType(MediaType.APPLICATION_JSON)
        .body(Map.of("texts", List.of(tooLong)))
        .exchange()
        .expectStatus()
        .isBadRequest()
        .expectHeader()
        .contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON)
        .expectBody()
        .jsonPath("$.errors[0].code")
        .isEqualTo("text_too_long");
  }

  @Test
  void saveDraftReportsExpressionInvalidAndManualRunReturns422() {
    String token = signUpAndLogin("save-expr@example.com", "Save User").accessToken();
    UUID wsId = createWorkspace(token, "Acme", "acme-expr");

    WorkflowResponse created =
        client
            .post()
            .uri("/api/v1/workspaces/" + wsId + "/workflows")
            .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
            .contentType(MediaType.APPLICATION_JSON)
            .body(Map.of("name", "Bad Expr Flow"))
            .exchange()
            .expectStatus()
            .isCreated()
            .expectBody(WorkflowResponse.class)
            .returnResult()
            .getResponseBody();
    assertNotNull(created);

    WorkflowResponse saved =
        client
            .put()
            .uri("/api/v1/workspaces/" + wsId + "/workflows/" + created.id())
            .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
            .contentType(MediaType.APPLICATION_JSON)
            .body(
                """
                {
                  "name": "Bad Expr Flow",
                  "revision": 1,
                  "graph": {
                    "nodes": [
                      {
                        "id": "m1",
                        "type": "manualTrigger",
                        "name": "Start",
                        "parameters": {},
                        "position": {"x": 0, "y": 0}
                      },
                      {
                        "id": "s1",
                        "type": "set",
                        "name": "Set",
                        "parameters": {"values": {"greeting": "{{ 1 + }}"}, "keepInput": true},
                        "position": {"x": 200, "y": 0}
                      }
                    ],
                    "edges": [
                      {"source": "m1", "sourceOutput": "main", "target": "s1"}
                    ]
                  }
                }
                """)
            .exchange()
            .expectStatus()
            .isOk()
            .expectBody(WorkflowResponse.class)
            .returnResult()
            .getResponseBody();

    assertNotNull(saved);
    assertEquals(1, saved.errors().size());
    assertEquals("EXPRESSION_INVALID", saved.errors().getFirst().code());
    assertEquals("s1", saved.errors().getFirst().nodeId());

    client
        .post()
        .uri("/api/v1/workspaces/" + wsId + "/workflows/" + created.id() + "/runs")
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
        .contentType(MediaType.APPLICATION_JSON)
        .body(Map.of("payload", Map.of()))
        .exchange()
        .expectStatus()
        .isEqualTo(422)
        .expectHeader()
        .contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON)
        .expectBody()
        .jsonPath("$.code")
        .isEqualTo("invalid_workflow");
  }

  @Test
  void workflowExpressionCheckReturnsTypeErrorsWithExactSpansAndEnforcesAuthAndLimits() {
    String ownerToken = signUpAndLogin("tc-owner@example.com", "Owner").accessToken();
    String outsiderToken = signUpAndLogin("tc-outsider@example.com", "Outsider").accessToken();
    UUID wsId = createWorkspace(ownerToken, "TypeCheck WS", "tc-ws");

    WorkflowResponse created =
        client
            .post()
            .uri("/api/v1/workspaces/" + wsId + "/workflows")
            .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken)
            .contentType(MediaType.APPLICATION_JSON)
            .body(Map.of("name", "TC Flow"))
            .exchange()
            .expectStatus()
            .isCreated()
            .expectBody(WorkflowResponse.class)
            .returnResult()
            .getResponseBody();
    assertNotNull(created);

    String checkUri =
        "/api/v1/workspaces/" + wsId + "/workflows/" + created.id() + "/expressions/check";

    Map<String, Object> graph =
        Map.of(
            "nodes",
            List.of(
                Map.of(
                    "id", "m1",
                    "type", "manualTrigger",
                    "name", "Manual trigger",
                    "parameters", Map.of(),
                    "position", Map.of("x", 0, "y", 0)),
                Map.of(
                    "id", "order",
                    "type", "set",
                    "name", "Order",
                    "parameters", Map.of("keepInput", false, "values", Map.of("total", 5)),
                    "position", Map.of("x", 200, "y", 0)),
                Map.of(
                    "id", "reply",
                    "type", "set",
                    "name", "Reply",
                    "parameters", Map.of("keepInput", true, "values", Map.of("out", "ok")),
                    "position", Map.of("x", 400, "y", 0))),
            "edges",
            List.of(
                Map.of("source", "m1", "sourceOutput", "main", "target", "order"),
                Map.of("source", "order", "sourceOutput", "main", "target", "reply")));

    String badFieldText = "{{ $json.totl }}";
    ValidateExpressionsResponse resp =
        client
            .post()
            .uri(checkUri)
            .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken)
            .contentType(MediaType.APPLICATION_JSON)
            .body(
                Map.of(
                    "graph",
                    graph,
                    "nodeId",
                    "reply",
                    "texts",
                    List.of("{{ $json.total * 2 }}", badFieldText, "{{ $node[\"Nope\"].json.x }}")))
            .exchange()
            .expectStatus()
            .isOk()
            .expectBody(ValidateExpressionsResponse.class)
            .returnResult()
            .getResponseBody();

    assertNotNull(resp);
    assertEquals(3, resp.results().size());
    assertTrue(resp.results().get(0).errors().isEmpty());

    ExpressionValidationErrorResponse fieldErr = resp.results().get(1).errors().getFirst();
    assertEquals("totl", badFieldText.substring(fieldErr.start(), fieldErr.end()));
    assertTrue(fieldErr.message().contains("Field 'totl' does not exist"), fieldErr.message());

    ExpressionValidationErrorResponse stepErr = resp.results().get(2).errors().getFirst();
    assertTrue(stepErr.message().contains("No step named 'Nope'"), stepErr.message());

    // Unknown nodeId -> 400
    client
        .post()
        .uri(checkUri)
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken)
        .contentType(MediaType.APPLICATION_JSON)
        .body(Map.of("graph", graph, "nodeId", "missing-node", "texts", List.of("ok")))
        .exchange()
        .expectStatus()
        .isBadRequest();

    // Limits -> 400
    client
        .post()
        .uri(checkUri)
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken)
        .contentType(MediaType.APPLICATION_JSON)
        .body(Map.of("graph", graph, "nodeId", "reply", "texts", Collections.nCopies(51, "ok")))
        .exchange()
        .expectStatus()
        .isBadRequest();

    // Non-member -> 404 (matching existing workflow endpoints)
    client
        .post()
        .uri(checkUri)
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + outsiderToken)
        .contentType(MediaType.APPLICATION_JSON)
        .body(Map.of("graph", graph, "nodeId", "reply", "texts", List.of("ok")))
        .exchange()
        .expectStatus()
        .isNotFound();

    // Unauthenticated -> 401
    client
        .post()
        .uri(checkUri)
        .contentType(MediaType.APPLICATION_JSON)
        .body(Map.of("graph", graph, "nodeId", "reply", "texts", List.of("ok")))
        .exchange()
        .expectStatus()
        .isUnauthorized();
  }

  private LoginResponse signUpAndLogin(String email, String displayName) {
    client
        .post()
        .uri("/api/v1/auth/signup")
        .contentType(MediaType.APPLICATION_JSON)
        .body(
            Map.of(
                "email",
                email,
                "password",
                "correct horse battery staple",
                "displayName",
                displayName))
        .exchange()
        .expectStatus()
        .isCreated();

    LoginResponse login =
        client
            .post()
            .uri("/api/v1/auth/login")
            .contentType(MediaType.APPLICATION_JSON)
            .body(Map.of("email", email, "password", "correct horse battery staple"))
            .exchange()
            .expectStatus()
            .isOk()
            .expectBody(LoginResponse.class)
            .returnResult()
            .getResponseBody();
    assertNotNull(login);
    return login;
  }

  private UUID createWorkspace(String accessToken, String name, String slug) {
    WorkspaceResponse ws =
        client
            .post()
            .uri("/api/v1/workspaces")
            .header(HttpHeaders.AUTHORIZATION, "Bearer " + accessToken)
            .contentType(MediaType.APPLICATION_JSON)
            .body(Map.of("name", name, "slug", slug))
            .exchange()
            .expectStatus()
            .isCreated()
            .expectBody(WorkspaceResponse.class)
            .returnResult()
            .getResponseBody();
    assertNotNull(ws);
    return ws.id();
  }
}
