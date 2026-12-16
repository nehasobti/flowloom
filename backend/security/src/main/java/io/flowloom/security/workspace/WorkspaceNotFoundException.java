package io.flowloom.security.workspace;

public final class WorkspaceNotFoundException extends RuntimeException {

  private static final long serialVersionUID = 1L;

  public WorkspaceNotFoundException() {
    super("Workspace not found");
  }
}
