package io.flowloom.security.session;

import io.flowloom.security.identity.UserId;
import java.util.Objects;
import java.util.UUID;

public sealed interface RotationResult
    permits RotationResult.Consumed,
        RotationResult.ReusedWithinGrace,
        RotationResult.AlreadyUsed,
        RotationResult.Invalid {

  record Consumed(UserId userId, UUID familyId) implements RotationResult {
    public Consumed {
      Objects.requireNonNull(userId, "userId must not be null");
      Objects.requireNonNull(familyId, "familyId must not be null");
    }
  }

  record ReusedWithinGrace(UserId userId, UUID familyId) implements RotationResult {
    public ReusedWithinGrace {
      Objects.requireNonNull(userId, "userId must not be null");
      Objects.requireNonNull(familyId, "familyId must not be null");
    }
  }

  record AlreadyUsed(UUID familyId) implements RotationResult {
    public AlreadyUsed {
      Objects.requireNonNull(familyId, "familyId must not be null");
    }
  }

  record Invalid() implements RotationResult {}
}
