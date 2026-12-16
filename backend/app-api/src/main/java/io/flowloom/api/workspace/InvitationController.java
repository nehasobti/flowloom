package io.flowloom.api.workspace;

import io.flowloom.api.security.AuthenticatedUser;
import io.flowloom.security.identity.UserId;
import io.flowloom.security.workspace.CreatedInvitation;
import io.flowloom.security.workspace.InvitationService;
import io.flowloom.security.workspace.InviteMemberCommand;
import io.flowloom.security.workspace.Membership;
import io.flowloom.security.workspace.WorkspaceId;
import io.flowloom.security.workspace.WorkspaceNotFoundException;
import java.util.Objects;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1")
public class InvitationController {

  private final InvitationService invitationService;

  public InvitationController(InvitationService invitationService) {
    this.invitationService =
        Objects.requireNonNull(invitationService, "invitationService must not be null");
  }

  @PostMapping("/workspaces/{id}/invitations")
  @ResponseStatus(HttpStatus.CREATED)
  public InvitationResponse invite(
      @AuthenticationPrincipal Jwt jwt,
      @PathVariable("id") String id,
      @RequestBody InviteMemberRequest request) {
    UserId inviter = AuthenticatedUser.userIdFrom(jwt);
    UUID workspaceUuid;
    try {
      workspaceUuid = UUID.fromString(id);
    } catch (IllegalArgumentException ex) {
      throw new WorkspaceNotFoundException();
    }

    CreatedInvitation created =
        invitationService.invite(
            inviter,
            new WorkspaceId(workspaceUuid),
            new InviteMemberCommand(request.email(), request.role()));

    return new InvitationResponse(
        created.id(),
        created.email().value(),
        created.role().databaseValue(),
        created.expiresAt(),
        created.token().value());
  }

  @PostMapping("/invitations/accept")
  public WorkspaceResponse accept(
      @AuthenticationPrincipal Jwt jwt, @RequestBody AcceptInvitationRequest request) {
    UserId userId = AuthenticatedUser.userIdFrom(jwt);
    Membership membership = invitationService.accept(userId, request.token());
    return new WorkspaceResponse(
        membership.workspace().id().value(),
        membership.workspace().name(),
        membership.workspace().slug().value(),
        membership.role().databaseValue(),
        membership.workspace().createdAt());
  }
}
