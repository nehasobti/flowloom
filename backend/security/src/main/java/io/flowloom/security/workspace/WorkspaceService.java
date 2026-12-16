package io.flowloom.security.workspace;

import io.flowloom.security.identity.FieldViolation;
import io.flowloom.security.identity.UserId;
import java.util.ArrayList;
import java.util.List;
import java.util.Objects;
import java.util.Optional;

public final class WorkspaceService {

  private static final int MIN_NAME_LENGTH = 1;
  private static final int MAX_NAME_LENGTH = 200;

  private final WorkspaceRepository workspaceRepository;

  public WorkspaceService(WorkspaceRepository workspaceRepository) {
    this.workspaceRepository =
        Objects.requireNonNull(workspaceRepository, "workspaceRepository must not be null");
  }

  public Membership create(UserId owner, CreateWorkspaceCommand command) {
    Objects.requireNonNull(owner, "owner must not be null");
    Objects.requireNonNull(command, "command must not be null");

    List<FieldViolation> violations = new ArrayList<>();

    String trimmedName = command.name() == null ? null : command.name().trim();
    if (trimmedName == null
        || trimmedName.codePointCount(0, trimmedName.length()) < MIN_NAME_LENGTH
        || trimmedName.codePointCount(0, trimmedName.length()) > MAX_NAME_LENGTH
        || trimmedName.codePoints().anyMatch(Character::isISOControl)) {
      violations.add(
          new FieldViolation(
              "name", "invalid_name", "Workspace name must be between 1 and 200 characters long"));
    }

    WorkspaceSlug parsedSlug = null;
    try {
      parsedSlug = WorkspaceSlug.parse(command.slug());
    } catch (IllegalArgumentException ex) {
      violations.add(
          new FieldViolation(
              "slug",
              "invalid_slug",
              "Slug must be 1 to 63 lowercase ASCII letters, digits, or single hyphens"));
    }

    if (!violations.isEmpty()) {
      throw new WorkspaceValidationException(violations);
    }

    return workspaceRepository.createWithOwner(new NewWorkspace(trimmedName, parsedSlug), owner);
  }

  public List<Membership> list(UserId user) {
    Objects.requireNonNull(user, "user must not be null");
    return workspaceRepository.findMembershipsOf(user);
  }

  public Optional<Membership> get(UserId user, WorkspaceId workspaceId) {
    Objects.requireNonNull(user, "user must not be null");
    Objects.requireNonNull(workspaceId, "workspaceId must not be null");
    return workspaceRepository
        .findMembership(workspaceId, user)
        .filter(membership -> WorkspacePolicy.allows(membership.role(), Permission.WORKSPACE_VIEW));
  }
}
