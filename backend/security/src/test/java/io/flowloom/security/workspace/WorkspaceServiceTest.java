package io.flowloom.security.workspace;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import io.flowloom.security.identity.FieldViolation;
import io.flowloom.security.identity.UserId;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.stream.Stream;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;

class WorkspaceServiceTest {

  private InMemoryWorkspaceRepository repository;
  private WorkspaceService service;
  private UserId alice;
  private UserId bob;

  @BeforeEach
  void setUp() {
    repository = new InMemoryWorkspaceRepository();
    service = new WorkspaceService(repository);
    alice = new UserId(UUID.randomUUID());
    bob = new UserId(UUID.randomUUID());
  }

  @Test
  void validCreateReturnsOwnerMembershipWithNormalizedSlug() {
    Membership created =
        service.create(alice, new CreateWorkspaceCommand("  My Team  ", "  My-Team  "));

    assertEquals(Role.OWNER, created.role());
    assertEquals("My Team", created.workspace().name());
    assertEquals("my-team", created.workspace().slug().value());
    assertEquals(1, service.list(alice).size());
    assertEquals(Optional.of(created), service.get(alice, created.workspace().id()));
  }

  @ParameterizedTest
  @MethodSource("invalidNames")
  void invalidNameIsRejectedWithInvalidNameCode(String invalidName) {
    WorkspaceValidationException ex =
        assertThrows(
            WorkspaceValidationException.class,
            () -> service.create(alice, new CreateWorkspaceCommand(invalidName, "valid-slug")));

    assertEquals(1, ex.violations().size());
    assertEquals("name", ex.violations().getFirst().field());
    assertEquals("invalid_name", ex.violations().getFirst().code());
    assertEquals(0, repository.workspaceCount());
  }

  private static Stream<String> invalidNames() {
    return Stream.of(null, "", "   ", "a".repeat(201), "bad\u0000name", "bad\u0007name");
  }

  @ParameterizedTest
  @MethodSource("invalidSlugs")
  void invalidSlugIsRejectedWithInvalidSlugCode(String invalidSlug) {
    WorkspaceValidationException ex =
        assertThrows(
            WorkspaceValidationException.class,
            () -> service.create(alice, new CreateWorkspaceCommand("Valid Name", invalidSlug)));

    assertEquals(1, ex.violations().size());
    assertEquals("slug", ex.violations().getFirst().field());
    assertEquals("invalid_slug", ex.violations().getFirst().code());
    assertEquals(0, repository.workspaceCount());
  }

  private static Stream<String> invalidSlugs() {
    return Stream.of(null, "", "-a", "a-", "a--b", "a_b", "\u00fc", "a".repeat(64));
  }

  @Test
  void nameLengthCountsNonBmpUnicodeCodePoints() {
    String emoji = "\uD83D\uDE00";
    String twoHundred = emoji.repeat(200);
    String twoHundredOne = emoji.repeat(201);

    Membership created = service.create(alice, new CreateWorkspaceCommand(twoHundred, "emoji-ws"));
    assertEquals(twoHundred, created.workspace().name());

    WorkspaceValidationException ex =
        assertThrows(
            WorkspaceValidationException.class,
            () -> service.create(alice, new CreateWorkspaceCommand(twoHundredOne, "emoji-ws-2")));
    assertEquals(1, ex.violations().size());
    assertEquals("name", ex.violations().getFirst().field());
    assertEquals("invalid_name", ex.violations().getFirst().code());
  }

  @Test
  void bothFieldsInvalidProducesTwoViolations() {
    WorkspaceValidationException ex =
        assertThrows(
            WorkspaceValidationException.class,
            () -> service.create(alice, new CreateWorkspaceCommand("   ", "a--b")));

    List<FieldViolation> violations = ex.violations();
    assertEquals(2, violations.size());
    assertEquals("name", violations.get(0).field());
    assertEquals("invalid_name", violations.get(0).code());
    assertEquals("slug", violations.get(1).field());
    assertEquals("invalid_slug", violations.get(1).code());
    assertEquals(0, repository.workspaceCount());
  }

  @Test
  void getForNonMemberReturnsEmpty() {
    Membership created = service.create(alice, new CreateWorkspaceCommand("Alice WS", "alice-ws"));

    assertTrue(service.get(bob, created.workspace().id()).isEmpty());
  }

  @Test
  void workspacePolicyAllowsWorkspaceViewForEveryRole() {
    for (Role role : Role.values()) {
      assertTrue(WorkspacePolicy.allows(role, Permission.WORKSPACE_VIEW));
    }
  }

  @Test
  void workspacePolicyChecksWorkflowPermissionsForEveryRole() {
    for (Role role : Role.values()) {
      assertTrue(WorkspacePolicy.allows(role, Permission.WORKFLOW_VIEW));
    }
    assertTrue(WorkspacePolicy.allows(Role.OWNER, Permission.WORKFLOW_EDIT));
    assertTrue(WorkspacePolicy.allows(Role.ADMIN, Permission.WORKFLOW_EDIT));
    assertTrue(WorkspacePolicy.allows(Role.EDITOR, Permission.WORKFLOW_EDIT));
    assertEquals(false, WorkspacePolicy.allows(Role.VIEWER, Permission.WORKFLOW_EDIT));
  }

  @Test
  void roleFromDatabaseRejectsUnknownRole() {
    assertEquals(Role.OWNER, Role.fromDatabase("owner"));
    assertEquals(Role.ADMIN, Role.fromDatabase("admin"));
    assertEquals(Role.EDITOR, Role.fromDatabase("editor"));
    assertEquals(Role.VIEWER, Role.fromDatabase("viewer"));
    assertThrows(IllegalArgumentException.class, () -> Role.fromDatabase("superuser"));
  }

  private static final class InMemoryWorkspaceRepository implements WorkspaceRepository {

    private final Map<WorkspaceId, Workspace> workspaces = new LinkedHashMap<>();
    private final Map<WorkspaceSlug, WorkspaceId> slugIndex = new LinkedHashMap<>();
    private final List<MemberRow> members = new ArrayList<>();

    @Override
    public Membership createWithOwner(NewWorkspace newWorkspace, UserId owner) {
      if (slugIndex.containsKey(newWorkspace.slug())) {
        throw new SlugAlreadyTakenException();
      }
      Workspace workspace =
          new Workspace(
              new WorkspaceId(UUID.randomUUID()),
              newWorkspace.name(),
              newWorkspace.slug(),
              Instant.now());
      workspaces.put(workspace.id(), workspace);
      slugIndex.put(workspace.slug(), workspace.id());
      members.add(new MemberRow(workspace.id(), owner, Role.OWNER));
      return new Membership(workspace, Role.OWNER);
    }

    @Override
    public List<Membership> findMembershipsOf(UserId user) {
      return members.stream()
          .filter(m -> m.userId().equals(user))
          .map(m -> new Membership(workspaces.get(m.workspaceId()), m.role()))
          .sorted(
              Comparator.comparing((Membership m) -> m.workspace().createdAt())
                  .thenComparing(m -> m.workspace().id().value()))
          .toList();
    }

    @Override
    public Optional<Membership> findMembership(WorkspaceId id, UserId user) {
      return members.stream()
          .filter(m -> m.workspaceId().equals(id) && m.userId().equals(user))
          .findFirst()
          .map(m -> new Membership(workspaces.get(m.workspaceId()), m.role()));
    }

    int workspaceCount() {
      return workspaces.size();
    }

    private record MemberRow(WorkspaceId workspaceId, UserId userId, Role role) {}
  }
}
