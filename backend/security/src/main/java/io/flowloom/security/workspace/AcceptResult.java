package io.flowloom.security.workspace;

import java.util.Objects;

public sealed interface AcceptResult
    permits AcceptResult.Accepted,
        AcceptResult.EmailMismatch,
        AcceptResult.AlreadyMember,
        AcceptResult.Invalid {

  record Accepted(Membership membership) implements AcceptResult {
    public Accepted {
      Objects.requireNonNull(membership, "membership must not be null");
    }
  }

  record EmailMismatch() implements AcceptResult {}

  record AlreadyMember() implements AcceptResult {}

  record Invalid() implements AcceptResult {}
}
