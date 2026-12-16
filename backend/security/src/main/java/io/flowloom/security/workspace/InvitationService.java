package io.flowloom.security.workspace;

import io.flowloom.security.identity.EmailAddress;
import io.flowloom.security.identity.FieldViolation;
import io.flowloom.security.identity.User;
import io.flowloom.security.identity.UserId;
import io.flowloom.security.identity.UserRepository;
import io.flowloom.security.token.OpaqueToken;
import io.flowloom.security.token.TokenHash;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Objects;
import java.util.UUID;

public final class InvitationService {

  private final WorkspaceRepository workspaceRepository;
  private final InvitationRepository invitationRepository;
  private final UserRepository userRepository;
  private final Clock clock;
  private final Duration invitationTtl;
  private final SecureRandom secureRandom;

  public InvitationService(
      WorkspaceRepository workspaceRepository,
      InvitationRepository invitationRepository,
      UserRepository userRepository,
      Clock clock,
      Duration invitationTtl,
      SecureRandom secureRandom) {
    this.workspaceRepository =
        Objects.requireNonNull(workspaceRepository, "workspaceRepository must not be null");
    this.invitationRepository =
        Objects.requireNonNull(invitationRepository, "invitationRepository must not be null");
    this.userRepository = Objects.requireNonNull(userRepository, "userRepository must not be null");
    this.clock = Objects.requireNonNull(clock, "clock must not be null");
    this.invitationTtl = Objects.requireNonNull(invitationTtl, "invitationTtl must not be null");
    if (invitationTtl.isZero() || invitationTtl.isNegative()) {
      throw new IllegalArgumentException("invitationTtl must be positive");
    }
    this.secureRandom = Objects.requireNonNull(secureRandom, "secureRandom must not be null");
  }

  public CreatedInvitation invite(
      UserId inviter, WorkspaceId workspaceId, InviteMemberCommand command) {
    Objects.requireNonNull(inviter, "inviter must not be null");
    Objects.requireNonNull(workspaceId, "workspaceId must not be null");
    Objects.requireNonNull(command, "command must not be null");

    Membership inviterMembership =
        workspaceRepository
            .findMembership(workspaceId, inviter)
            .orElseThrow(WorkspaceNotFoundException::new);

    if (!WorkspacePolicy.allows(inviterMembership.role(), Permission.MEMBER_INVITE)) {
      throw new InvitationForbiddenException();
    }

    List<FieldViolation> violations = new ArrayList<>();

    EmailAddress parsedEmail = null;
    try {
      parsedEmail = EmailAddress.parse(command.email());
    } catch (IllegalArgumentException ex) {
      violations.add(
          new FieldViolation(
              "email", "invalid_email", "Must be a valid email address between 3 and 320 chars"));
    }

    Role parsedRole = parseInvitableRole(command.role());
    if (parsedRole == null) {
      violations.add(
          new FieldViolation("role", "invalid_role", "Role must be one of: admin, editor, viewer"));
    }

    if (!violations.isEmpty()) {
      throw new WorkspaceValidationException(violations);
    }

    if (invitationRepository.isMember(workspaceId, parsedEmail)) {
      throw new AlreadyMemberException();
    }

    OpaqueToken token = OpaqueToken.generate(secureRandom);
    Instant expiresAt = clock.instant().plus(invitationTtl);
    UUID id =
        invitationRepository.store(
            new NewInvitation(
                workspaceId, parsedEmail, parsedRole, TokenHash.sha256(token), inviter, expiresAt));

    return new CreatedInvitation(id, parsedEmail, parsedRole, expiresAt, token);
  }

  public Membership accept(UserId userId, String rawToken) {
    Objects.requireNonNull(userId, "userId must not be null");

    OpaqueToken token;
    try {
      token = OpaqueToken.parse(rawToken);
    } catch (IllegalArgumentException ex) {
      throw new InvalidInvitationException();
    }

    User user = userRepository.findById(userId).orElseThrow(UserNotFoundException::new);

    AcceptResult result =
        invitationRepository.accept(
            TokenHash.sha256(token), user.id(), user.email(), clock.instant());

    return switch (result) {
      case AcceptResult.Accepted accepted -> accepted.membership();
      case AcceptResult.EmailMismatch mismatch -> throw new InvitationEmailMismatchException();
      case AcceptResult.AlreadyMember alreadyMember -> throw new AlreadyMemberException();
      case AcceptResult.Invalid invalid -> throw new InvalidInvitationException();
    };
  }

  private static Role parseInvitableRole(String rawRole) {
    if (rawRole == null) {
      return null;
    }
    try {
      Role role = Role.fromDatabase(rawRole);
      return role == Role.OWNER ? null : role;
    } catch (IllegalArgumentException ex) {
      return null;
    }
  }
}
