package io.flowloom.security.workspace;

import io.flowloom.security.identity.EmailAddress;
import io.flowloom.security.identity.UserId;
import io.flowloom.security.token.TokenHash;
import java.time.Instant;
import java.util.UUID;

public interface InvitationRepository {

  UUID store(NewInvitation newInvitation);

  AcceptResult accept(TokenHash hash, UserId user, EmailAddress userEmail, Instant now);

  boolean isMember(WorkspaceId workspaceId, EmailAddress email);
}
