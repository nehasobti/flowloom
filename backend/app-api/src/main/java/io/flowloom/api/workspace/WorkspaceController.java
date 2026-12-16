package io.flowloom.api.workspace;

import io.flowloom.api.security.AuthenticatedUser;
import io.flowloom.security.identity.UserId;
import io.flowloom.security.workspace.CreateWorkspaceCommand;
import io.flowloom.security.workspace.Membership;
import io.flowloom.security.workspace.WorkspaceId;
import io.flowloom.security.workspace.WorkspaceNotFoundException;
import io.flowloom.security.workspace.WorkspaceService;
import java.net.URI;
import java.util.List;
import java.util.Objects;
import java.util.UUID;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/workspaces")
public class WorkspaceController {

  private final WorkspaceService workspaceService;

  public WorkspaceController(WorkspaceService workspaceService) {
    this.workspaceService =
        Objects.requireNonNull(workspaceService, "workspaceService must not be null");
  }

  @PostMapping
  public ResponseEntity<WorkspaceResponse> create(
      @AuthenticationPrincipal Jwt jwt, @RequestBody CreateWorkspaceRequest request) {
    UserId userId = AuthenticatedUser.userIdFrom(jwt);
    Membership created =
        workspaceService.create(userId, new CreateWorkspaceCommand(request.name(), request.slug()));
    WorkspaceResponse body = toResponse(created);
    return ResponseEntity.created(URI.create("/api/v1/workspaces/" + body.id())).body(body);
  }

  @GetMapping
  public WorkspaceListResponse list(@AuthenticationPrincipal Jwt jwt) {
    UserId userId = AuthenticatedUser.userIdFrom(jwt);
    List<WorkspaceResponse> items =
        workspaceService.list(userId).stream().map(WorkspaceController::toResponse).toList();
    return new WorkspaceListResponse(items);
  }

  @GetMapping("/{id}")
  public WorkspaceResponse get(@AuthenticationPrincipal Jwt jwt, @PathVariable("id") String id) {
    UserId userId = AuthenticatedUser.userIdFrom(jwt);
    UUID workspaceUuid;
    try {
      workspaceUuid = UUID.fromString(id);
    } catch (IllegalArgumentException ex) {
      throw new WorkspaceNotFoundException();
    }
    Membership membership =
        workspaceService
            .get(userId, new WorkspaceId(workspaceUuid))
            .orElseThrow(WorkspaceNotFoundException::new);
    return toResponse(membership);
  }

  private static WorkspaceResponse toResponse(Membership membership) {
    return new WorkspaceResponse(
        membership.workspace().id().value(),
        membership.workspace().name(),
        membership.workspace().slug().value(),
        membership.role().databaseValue(),
        membership.workspace().createdAt());
  }
}
