package io.flowloom.security.workspace;

import io.flowloom.security.identity.UserId;
import java.util.List;
import java.util.Optional;

public interface WorkspaceRepository {

  Membership createWithOwner(NewWorkspace newWorkspace, UserId owner);

  List<Membership> findMembershipsOf(UserId user);

  Optional<Membership> findMembership(WorkspaceId id, UserId user);
}
