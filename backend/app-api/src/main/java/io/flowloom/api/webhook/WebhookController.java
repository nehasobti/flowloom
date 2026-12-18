package io.flowloom.api.webhook;

import io.flowloom.api.security.AuthenticatedUser;
import io.flowloom.security.identity.UserId;
import io.flowloom.security.webhook.CreatedWebhookEndpoint;
import io.flowloom.security.webhook.WebhookEndpointSummary;
import io.flowloom.security.webhook.WebhookService;
import io.flowloom.security.workflow.WorkflowId;
import io.flowloom.security.workflow.WorkflowNotFoundException;
import io.flowloom.security.workspace.WorkspaceId;
import io.flowloom.security.workspace.WorkspaceNotFoundException;
import java.util.List;
import java.util.Objects;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/workspaces/{workspaceId}/workflows/{workflowId}/webhooks")
public class WebhookController {

  private final WebhookService webhookService;

  public WebhookController(WebhookService webhookService) {
    this.webhookService = Objects.requireNonNull(webhookService, "webhookService must not be null");
  }

  @PostMapping
  @ResponseStatus(HttpStatus.CREATED)
  public CreatedWebhookResponse createOrRotate(
      @AuthenticationPrincipal Jwt jwt,
      @PathVariable("workspaceId") String workspaceIdRaw,
      @PathVariable("workflowId") String workflowIdRaw,
      @RequestBody CreateWebhookRequest request) {
    UserId userId = AuthenticatedUser.userIdFrom(jwt);
    WorkspaceId workspaceId = parseWorkspaceId(workspaceIdRaw);
    WorkflowId workflowId = parseWorkflowId(workflowIdRaw);

    CreatedWebhookEndpoint created =
        webhookService.createOrRotate(userId, workspaceId, workflowId, request.nodeId());
    return new CreatedWebhookResponse(
        created.nodeId().value(), "/api/v1/hooks/" + created.token().value());
  }

  @DeleteMapping("/{nodeId}")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  public void delete(
      @AuthenticationPrincipal Jwt jwt,
      @PathVariable("workspaceId") String workspaceIdRaw,
      @PathVariable("workflowId") String workflowIdRaw,
      @PathVariable("nodeId") String nodeIdRaw) {
    UserId userId = AuthenticatedUser.userIdFrom(jwt);
    WorkspaceId workspaceId = parseWorkspaceId(workspaceIdRaw);
    WorkflowId workflowId = parseWorkflowId(workflowIdRaw);
    webhookService.delete(userId, workspaceId, workflowId, nodeIdRaw);
  }

  @GetMapping
  public List<WebhookSummaryResponse> list(
      @AuthenticationPrincipal Jwt jwt,
      @PathVariable("workspaceId") String workspaceIdRaw,
      @PathVariable("workflowId") String workflowIdRaw) {
    UserId userId = AuthenticatedUser.userIdFrom(jwt);
    WorkspaceId workspaceId = parseWorkspaceId(workspaceIdRaw);
    WorkflowId workflowId = parseWorkflowId(workflowIdRaw);
    return webhookService.list(userId, workspaceId, workflowId).stream()
        .map(WebhookController::toSummary)
        .toList();
  }

  private static WebhookSummaryResponse toSummary(WebhookEndpointSummary summary) {
    return new WebhookSummaryResponse(summary.nodeId().value(), summary.createdAt());
  }

  private static WorkspaceId parseWorkspaceId(String raw) {
    try {
      return new WorkspaceId(UUID.fromString(raw));
    } catch (IllegalArgumentException ex) {
      throw new WorkspaceNotFoundException();
    }
  }

  private static WorkflowId parseWorkflowId(String raw) {
    try {
      return new WorkflowId(UUID.fromString(raw));
    } catch (IllegalArgumentException ex) {
      throw new WorkflowNotFoundException();
    }
  }
}
