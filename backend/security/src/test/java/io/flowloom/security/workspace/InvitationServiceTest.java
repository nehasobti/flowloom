package io.flowloom.security.workspace;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import io.flowloom.security.identity.EmailAddress;
import io.flowloom.security.identity.FieldViolation;
import io.flowloom.security.identity.NewUser;
import io.flowloom.security.identity.StoredCredentials;
import io.flowloom.security.identity.User;
import io.flowloom.security.identity.UserId;
import io.flowloom.security.identity.UserRepository;
import io.flowloom.security.token.TokenHash;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.ArrayList;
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

class InvitationServiceTest {

  private static final Duration INVITATION_TTL = Duration.ofDays(7);

  private MutableClock clock;
  private InMemoryStore store;
  private InvitationService service;

  private User owner;
  private User admin;
  private User editor;
  private User viewer;
  private User outsider;
  private User invitee;
  private Workspace workspace;

  @BeforeEach
  void setUp() {
    clock = new MutableClock(Instant.parse("2026-12-16T10:00:00Z"));
    store = new InMemoryStore();
    service = new InvitationService(store, store, store, clock, INVITATION_TTL, new SecureRandom());

    owner = store.createUser("owner@example.com", "Owner");
    admin = store.createUser("admin@example.com", "Admin");
    editor = store.createUser("editor@example.com", "Editor");
    viewer = store.createUser("viewer@example.com", "Viewer");
    outsider = store.createUser("outsider@example.com", "Outsider");
    invitee = store.createUser("invitee@example.com", "Invitee");

    workspace =
        store
            .createWithOwner(new NewWorkspace("Acme", WorkspaceSlug.parse("acme")), owner.id())
            .workspace();
    store.addMember(workspace.id(), admin.id(), Role.ADMIN);
    store.addMember(workspace.id(), editor.id(), Role.EDITOR);
    store.addMember(workspace.id(), viewer.id(), Role.VIEWER);
  }

  @Test
  void ownerAndAdminCanInviteAndStoreNeverSeesRawToken() {
    CreatedInvitation byOwner =
        service.invite(
            owner.id(),
            workspace.id(),
            new InviteMemberCommand("  Invitee@Example.com ", "editor"));
    assertEquals("invitee@example.com", byOwner.email().value());
    assertEquals(Role.EDITOR, byOwner.role());
    assertEquals(clock.instant().plus(INVITATION_TTL), byOwner.expiresAt());
    assertTrue(store.containsInvitationHash(TokenHash.sha256(byOwner.token())));
    assertFalse(byOwner.toString().contains(byOwner.token().value()));

    CreatedInvitation byAdmin =
        service.invite(
            admin.id(), workspace.id(), new InviteMemberCommand("another@example.com", "viewer"));
    assertEquals(Role.VIEWER, byAdmin.role());
  }

  @Test
  void editorAndViewerGetForbiddenWhenInviting() {
    assertThrows(
        InvitationForbiddenException.class,
        () ->
            service.invite(
                editor.id(),
                workspace.id(),
                new InviteMemberCommand("invitee@example.com", "viewer")));
    assertThrows(
        InvitationForbiddenException.class,
        () ->
            service.invite(
                viewer.id(),
                workspace.id(),
                new InviteMemberCommand("invitee@example.com", "viewer")));
  }

  @Test
  void nonMemberGetsWorkspaceNotFound() {
    assertThrows(
        WorkspaceNotFoundException.class,
        () ->
            service.invite(
                outsider.id(),
                workspace.id(),
                new InviteMemberCommand("invitee@example.com", "viewer")));
  }

  @Test
  void invitingOwnerRoleOrUnknownRoleIsInvalid() {
    for (String badRole : List.of("owner", "superuser", "")) {
      WorkspaceValidationException ex =
          assertThrows(
              WorkspaceValidationException.class,
              () ->
                  service.invite(
                      owner.id(),
                      workspace.id(),
                      new InviteMemberCommand("invitee@example.com", badRole)));
      assertEquals(1, ex.violations().size());
      assertEquals("role", ex.violations().getFirst().field());
      assertEquals("invalid_role", ex.violations().getFirst().code());
    }
  }

  @Test
  void badEmailAndBadRoleProduceTwoViolations() {
    WorkspaceValidationException ex =
        assertThrows(
            WorkspaceValidationException.class,
            () ->
                service.invite(
                    owner.id(), workspace.id(), new InviteMemberCommand("bad", "owner")));

    List<FieldViolation> violations = ex.violations();
    assertEquals(2, violations.size());
    assertEquals("email", violations.get(0).field());
    assertEquals("invalid_email", violations.get(0).code());
    assertEquals("role", violations.get(1).field());
    assertEquals("invalid_role", violations.get(1).code());
  }

  @Test
  void invitingExistingMemberThrowsAlreadyMember() {
    assertThrows(
        AlreadyMemberException.class,
        () ->
            service.invite(
                owner.id(),
                workspace.id(),
                new InviteMemberCommand("editor@example.com", "admin")));
  }

  @Test
  void acceptWorksOnceAndSecondAcceptIsInvalid() {
    CreatedInvitation created =
        service.invite(
            owner.id(), workspace.id(), new InviteMemberCommand("invitee@example.com", "editor"));

    Membership membership = service.accept(invitee.id(), created.token().value());
    assertEquals(workspace, membership.workspace());
    assertEquals(Role.EDITOR, membership.role());

    assertThrows(
        InvalidInvitationException.class,
        () -> service.accept(invitee.id(), created.token().value()));
  }

  @Test
  void expiredInvitationIsInvalid() {
    CreatedInvitation created =
        service.invite(
            owner.id(), workspace.id(), new InviteMemberCommand("invitee@example.com", "editor"));

    clock.advance(INVITATION_TTL.plusSeconds(1));

    assertThrows(
        InvalidInvitationException.class,
        () -> service.accept(invitee.id(), created.token().value()));
  }

  @Test
  void wrongEmailThrowsEmailMismatchAndLeavesInvitationUsable() {
    CreatedInvitation created =
        service.invite(
            owner.id(), workspace.id(), new InviteMemberCommand("invitee@example.com", "editor"));

    assertThrows(
        InvitationEmailMismatchException.class,
        () -> service.accept(outsider.id(), created.token().value()));

    Membership accepted = service.accept(invitee.id(), created.token().value());
    assertEquals(Role.EDITOR, accepted.role());
  }

  @ParameterizedTest
  @MethodSource("malformedTokens")
  void malformedTokensFailWithInvalidInvitation(String malformed) {
    assertThrows(InvalidInvitationException.class, () -> service.accept(invitee.id(), malformed));
  }

  private static Stream<String> malformedTokens() {
    return Stream.of(null, "", "a".repeat(42), "a".repeat(44), "a".repeat(42) + "+");
  }

  private static final class MutableClock extends Clock {
    private Instant current;

    MutableClock(Instant initial) {
      this.current = initial;
    }

    void advance(Duration duration) {
      this.current = this.current.plus(duration);
    }

    @Override
    public ZoneId getZone() {
      return ZoneOffset.UTC;
    }

    @Override
    public Clock withZone(ZoneId zone) {
      return this;
    }

    @Override
    public Instant instant() {
      return current;
    }
  }

  private static final class InMemoryStore
      implements WorkspaceRepository, InvitationRepository, UserRepository {

    private final Map<UserId, User> usersById = new LinkedHashMap<>();
    private final Map<WorkspaceId, Workspace> workspaces = new LinkedHashMap<>();
    private final List<MemberRow> members = new ArrayList<>();
    private final Map<TokenHash, InvitationRow> invitationsByHash = new LinkedHashMap<>();

    User createUser(String email, String name) {
      User user =
          new User(new UserId(UUID.randomUUID()), EmailAddress.parse(email), name, Instant.now());
      usersById.put(user.id(), user);
      return user;
    }

    void addMember(WorkspaceId workspaceId, UserId userId, Role role) {
      members.add(new MemberRow(workspaceId, userId, role));
    }

    boolean containsInvitationHash(TokenHash hash) {
      return invitationsByHash.containsKey(hash);
    }

    @Override
    public User create(NewUser newUser) {
      return createUser(newUser.email().value(), newUser.displayName());
    }

    @Override
    public Optional<User> findById(UserId id) {
      return Optional.ofNullable(usersById.get(id));
    }

    @Override
    public Optional<User> findByEmail(EmailAddress email) {
      return usersById.values().stream().filter(u -> u.email().equals(email)).findFirst();
    }

    @Override
    public Optional<StoredCredentials> findCredentialsByEmail(EmailAddress email) {
      return Optional.empty();
    }

    @Override
    public Membership createWithOwner(NewWorkspace newWorkspace, UserId owner) {
      Workspace ws =
          new Workspace(
              new WorkspaceId(UUID.randomUUID()),
              newWorkspace.name(),
              newWorkspace.slug(),
              Instant.now());
      workspaces.put(ws.id(), ws);
      members.add(new MemberRow(ws.id(), owner, Role.OWNER));
      return new Membership(ws, Role.OWNER);
    }

    @Override
    public List<Membership> findMembershipsOf(UserId user) {
      return members.stream()
          .filter(m -> m.userId().equals(user))
          .map(m -> new Membership(workspaces.get(m.workspaceId()), m.role()))
          .toList();
    }

    @Override
    public Optional<Membership> findMembership(WorkspaceId id, UserId user) {
      return members.stream()
          .filter(m -> m.workspaceId().equals(id) && m.userId().equals(user))
          .findFirst()
          .map(m -> new Membership(workspaces.get(m.workspaceId()), m.role()));
    }

    @Override
    public UUID store(NewInvitation newInvitation) {
      UUID id = UUID.randomUUID();
      invitationsByHash.put(
          newInvitation.tokenHash(),
          new InvitationRow(
              id,
              newInvitation.workspaceId(),
              newInvitation.email(),
              newInvitation.role(),
              newInvitation.expiresAt(),
              null));
      return id;
    }

    @Override
    public AcceptResult accept(TokenHash hash, UserId user, EmailAddress userEmail, Instant now) {
      InvitationRow row = invitationsByHash.get(hash);
      if (row == null || row.acceptedAt != null || !row.expiresAt.isAfter(now)) {
        return new AcceptResult.Invalid();
      }
      if (!row.email.equals(userEmail)) {
        return new AcceptResult.EmailMismatch();
      }
      boolean exists =
          members.stream()
              .anyMatch(m -> m.workspaceId().equals(row.workspaceId) && m.userId().equals(user));
      if (exists) {
        return new AcceptResult.AlreadyMember();
      }
      row.acceptedAt = now;
      members.add(new MemberRow(row.workspaceId, user, row.role));
      return new AcceptResult.Accepted(new Membership(workspaces.get(row.workspaceId), row.role));
    }

    @Override
    public boolean isMember(WorkspaceId workspaceId, EmailAddress email) {
      return members.stream()
          .filter(m -> m.workspaceId().equals(workspaceId))
          .map(m -> usersById.get(m.userId()))
          .anyMatch(u -> u != null && u.email().equals(email));
    }

    private record MemberRow(WorkspaceId workspaceId, UserId userId, Role role) {}

    private static final class InvitationRow {
      final UUID id;
      final WorkspaceId workspaceId;
      final EmailAddress email;
      final Role role;
      final Instant expiresAt;
      Instant acceptedAt;

      InvitationRow(
          UUID id,
          WorkspaceId workspaceId,
          EmailAddress email,
          Role role,
          Instant expiresAt,
          Instant acceptedAt) {
        this.id = id;
        this.workspaceId = workspaceId;
        this.email = email;
        this.role = role;
        this.expiresAt = expiresAt;
        this.acceptedAt = acceptedAt;
      }
    }
  }
}
