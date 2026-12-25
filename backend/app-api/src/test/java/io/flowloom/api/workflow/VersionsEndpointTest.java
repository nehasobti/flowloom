package io.flowloom.api.workflow;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import io.flowloom.api.auth.LoginResponse;
import io.flowloom.api.workspace.InvitationResponse;
import io.flowloom.api.workspace.WorkspaceResponse;
import io.flowloom.persistence.PostgresTestImages;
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
class VersionsEndpointTest {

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
  void listAndGetVersionsCoverOrderingPagingPublishBetweenPagesImmutabilityLimitsAndAuth() {
    String ownerToken = signUpAndLogin("owner-ver@example.com", "Owner Neha");
    UUID wsId = createWorkspace(ownerToken, "Ver WS", "ver-ws");
    WorkflowResponse wf = createWorkflow(ownerToken, wsId, "Versions Flow");

    // 1. Workflow without versions -> empty list, nextBefore null
    WorkflowVersionListResponse emptyList =
        client
            .get()
            .uri("/api/v1/workspaces/{ws}/workflows/{wf}/versions", wsId, wf.id())
            .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken)
            .exchange()
            .expectStatus()
            .isOk()
            .expectBody(WorkflowVersionListResponse.class)
            .returnResult()
            .getResponseBody();
    assertNotNull(emptyList);
    assertTrue(emptyList.versions().isEmpty());
    assertNull(emptyList.nextBefore());

    // 2. Publish 3 versions with distinct graphs & messages
    long rev = saveDraft(ownerToken, wsId, wf.id(), wf.revision(), graphWithValue("v1-val"));
    publish(ownerToken, wsId, wf.id(), rev, "First release\nwith newline");

    rev = saveDraft(ownerToken, wsId, wf.id(), rev, graphWithValue("v2-val"));
    publish(ownerToken, wsId, wf.id(), rev, "Second release");

    rev = saveDraft(ownerToken, wsId, wf.id(), rev, graphWithValue("v3-val"));
    publish(ownerToken, wsId, wf.id(), rev, null);

    // Edit draft after v3 so we can confirm old version graphs stay untouched
    rev = saveDraft(ownerToken, wsId, wf.id(), rev, graphWithValue("draft-only-val"));

    // 3. List newest first, check isLive and absence of graph column in raw JSON
    String rawListJson =
        client
            .get()
            .uri("/api/v1/workspaces/{ws}/workflows/{wf}/versions?limit=2", wsId, wf.id())
            .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken)
            .exchange()
            .expectStatus()
            .isOk()
            .expectBody(String.class)
            .returnResult()
            .getResponseBody();
    assertNotNull(rawListJson);
    assertFalse(rawListJson.contains("\"graph\""), "list endpoint must not return graph");

    WorkflowVersionListResponse page1 =
        client
            .get()
            .uri("/api/v1/workspaces/{ws}/workflows/{wf}/versions?limit=2", wsId, wf.id())
            .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken)
            .exchange()
            .expectStatus()
            .isOk()
            .expectBody(WorkflowVersionListResponse.class)
            .returnResult()
            .getResponseBody();
    assertNotNull(page1);
    assertEquals(2, page1.versions().size());
    assertEquals(3, page1.versions().get(0).versionNumber());
    assertTrue(page1.versions().get(0).isLive());
    assertNull(page1.versions().get(0).message());
    assertEquals("Owner Neha", page1.versions().get(0).publishedBy().displayName());

    assertEquals(2, page1.versions().get(1).versionNumber());
    assertFalse(page1.versions().get(1).isLive());
    assertEquals("Second release", page1.versions().get(1).message());
    assertEquals(2, page1.nextBefore());

    // 4. Publish version 4 BETWEEN page 1 and page 2 -> page 2 still returns only older (< 2)
    publish(ownerToken, wsId, wf.id(), rev, "Fourth release");

    WorkflowVersionListResponse page2 =
        client
            .get()
            .uri(
                "/api/v1/workspaces/{ws}/workflows/{wf}/versions?limit=2&before={before}",
                wsId,
                wf.id(),
                page1.nextBefore())
            .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken)
            .exchange()
            .expectStatus()
            .isOk()
            .expectBody(WorkflowVersionListResponse.class)
            .returnResult()
            .getResponseBody();
    assertNotNull(page2);
    assertEquals(1, page2.versions().size());
    assertEquals(1, page2.versions().getFirst().versionNumber());
    assertFalse(page2.versions().getFirst().isLive());
    assertEquals("First release\nwith newline", page2.versions().getFirst().message());
    assertNull(page2.nextBefore());

    // 5. Get version 1 detail -> graph still has v1-val despite v2, v3, v4 and draft edits
    WorkflowVersionDetailResponse v1Detail =
        client
            .get()
            .uri("/api/v1/workspaces/{ws}/workflows/{wf}/versions/1", wsId, wf.id())
            .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken)
            .exchange()
            .expectStatus()
            .isOk()
            .expectBody(WorkflowVersionDetailResponse.class)
            .returnResult()
            .getResponseBody();
    assertNotNull(v1Detail);
    assertEquals(1, v1Detail.versionNumber());
    assertFalse(v1Detail.isLive());
    assertEquals("First release\nwith newline", v1Detail.message());
    assertEquals(
        "v1-val",
        v1Detail.graph().get("nodes").get(1).get("parameters").get("values").get("tag").asString());

    // Get version 4 detail -> isLive true
    WorkflowVersionDetailResponse v4Detail =
        client
            .get()
            .uri("/api/v1/workspaces/{ws}/workflows/{wf}/versions/4", wsId, wf.id())
            .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken)
            .exchange()
            .expectStatus()
            .isOk()
            .expectBody(WorkflowVersionDetailResponse.class)
            .returnResult()
            .getResponseBody();
    assertNotNull(v4Detail);
    assertTrue(v4Detail.isLive());

    // 6. Invalid limit / before -> 400
    for (String badQuery :
        new String[] {
          "limit=0", "limit=51", "limit=-1", "limit=abc", "before=0", "before=-5", "before=xyz"
        }) {
      client
          .get()
          .uri("/api/v1/workspaces/{ws}/workflows/{wf}/versions?" + badQuery, wsId, wf.id())
          .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken)
          .exchange()
          .expectStatus()
          .isBadRequest();
    }

    // 7. Unknown and invalid version numbers -> 404
    for (String badVer : new String[] {"999", "0", "-1", "abc", "999999999999"}) {
      client
          .get()
          .uri("/api/v1/workspaces/{ws}/workflows/{wf}/versions/" + badVer, wsId, wf.id())
          .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken)
          .exchange()
          .expectStatus()
          .isNotFound();
    }

    // 8. Viewer is allowed to list and get versions
    String viewerToken = inviteAndAccept(ownerToken, wsId, "viewer-ver@example.com", "viewer");
    client
        .get()
        .uri("/api/v1/workspaces/{ws}/workflows/{wf}/versions", wsId, wf.id())
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + viewerToken)
        .exchange()
        .expectStatus()
        .isOk();
    client
        .get()
        .uri("/api/v1/workspaces/{ws}/workflows/{wf}/versions/1", wsId, wf.id())
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + viewerToken)
        .exchange()
        .expectStatus()
        .isOk();

    // 9. No login -> 401
    client
        .get()
        .uri("/api/v1/workspaces/{ws}/workflows/{wf}/versions", wsId, wf.id())
        .exchange()
        .expectStatus()
        .isUnauthorized();
    client
        .get()
        .uri("/api/v1/workspaces/{ws}/workflows/{wf}/versions/1", wsId, wf.id())
        .exchange()
        .expectStatus()
        .isUnauthorized();

    // 10. Another workspace / unknown workflow -> 404
    String outsiderToken = signUpAndLogin("outsider-ver@example.com", "Outsider");
    client
        .get()
        .uri("/api/v1/workspaces/{ws}/workflows/{wf}/versions", wsId, wf.id())
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + outsiderToken)
        .exchange()
        .expectStatus()
        .isNotFound();
    client
        .get()
        .uri("/api/v1/workspaces/{ws}/workflows/{wf}/versions/1", wsId, wf.id())
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + outsiderToken)
        .exchange()
        .expectStatus()
        .isNotFound();
    client
        .get()
        .uri("/api/v1/workspaces/{ws}/workflows/{wf}/versions", wsId, UUID.randomUUID())
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken)
        .exchange()
        .expectStatus()
        .isNotFound();
  }

  private static String graphWithValue(String tagValue) {
    return """
    {
      "nodes": [
        {"id": "t1", "type": "manualTrigger", "name": "Start", "parameters": {}, "position": {"x": 0, "y": 0}},
        {"id": "s1", "type": "set", "name": "Tag", "parameters": {"values": {"tag": "%s"}, "keepInput": true}, "position": {"x": 280, "y": 0}}
      ],
      "edges": [
        {"source": "t1", "sourceOutput": "main", "target": "s1"}
      ]
    }
    """
        .formatted(tagValue);
  }

  private long saveDraft(String token, UUID wsId, UUID wfId, long revision, String graphJson) {
    String body =
        """
        {"name":"Versions Flow","revision":%d,"graph":%s}
        """
            .formatted(revision, graphJson);
    WorkflowResponse saved =
        client
            .put()
            .uri("/api/v1/workspaces/{ws}/workflows/{wf}", wsId, wfId)
            .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
            .contentType(MediaType.APPLICATION_JSON)
            .body(body)
            .exchange()
            .expectStatus()
            .isOk()
            .expectBody(WorkflowResponse.class)
            .returnResult()
            .getResponseBody();
    assertNotNull(saved);
    return saved.revision();
  }

  private void publish(String token, UUID wsId, UUID wfId, long revision, String message) {
    client
        .post()
        .uri("/api/v1/workspaces/{ws}/workflows/{wf}/publish", wsId, wfId)
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
        .contentType(MediaType.APPLICATION_JSON)
        .body(new PublishWorkflowRequest(revision, message))
        .exchange()
        .expectStatus()
        .isCreated();
  }

  private String signUpAndLogin(String email, String displayName) {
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
    return login.accessToken();
  }

  private UUID createWorkspace(String token, String name, String slug) {
    WorkspaceResponse ws =
        client
            .post()
            .uri("/api/v1/workspaces")
            .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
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

  private WorkflowResponse createWorkflow(String token, UUID wsId, String name) {
    WorkflowResponse wf =
        client
            .post()
            .uri("/api/v1/workspaces/{ws}/workflows", wsId)
            .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
            .contentType(MediaType.APPLICATION_JSON)
            .body(Map.of("name", name))
            .exchange()
            .expectStatus()
            .isCreated()
            .expectBody(WorkflowResponse.class)
            .returnResult()
            .getResponseBody();
    assertNotNull(wf);
    return wf;
  }

  private String inviteAndAccept(String ownerToken, UUID wsId, String email, String role) {
    InvitationResponse inv =
        client
            .post()
            .uri("/api/v1/workspaces/{ws}/invitations", wsId)
            .header(HttpHeaders.AUTHORIZATION, "Bearer " + ownerToken)
            .contentType(MediaType.APPLICATION_JSON)
            .body(Map.of("email", email, "role", role))
            .exchange()
            .expectStatus()
            .isCreated()
            .expectBody(InvitationResponse.class)
            .returnResult()
            .getResponseBody();
    assertNotNull(inv);
    String token = signUpAndLogin(email, "Viewer User");
    client
        .post()
        .uri("/api/v1/invitations/accept")
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
        .contentType(MediaType.APPLICATION_JSON)
        .body(Map.of("token", inv.token()))
        .exchange()
        .expectStatus()
        .isOk();
    return token;
  }
}
