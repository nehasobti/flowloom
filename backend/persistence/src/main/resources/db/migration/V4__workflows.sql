CREATE TABLE workflows (
  id uuid NOT NULL DEFAULT uuidv7(),
  workspace_id uuid NOT NULL,
  name text NOT NULL,
  draft_graph jsonb NOT NULL,
  draft_revision bigint NOT NULL DEFAULT 1,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pk_workflows PRIMARY KEY (id),
  CONSTRAINT fk_workflows_workspace FOREIGN KEY (workspace_id) REFERENCES workspaces (id) ON DELETE CASCADE,
  CONSTRAINT fk_workflows_created_by FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE RESTRICT,
  CONSTRAINT ck_workflows_name_length CHECK (length(name) BETWEEN 1 AND 400),
  CONSTRAINT ck_workflows_draft_revision_positive CHECK (draft_revision > 0)
);

CREATE INDEX idx_workflows_workspace_updated_at ON workflows (workspace_id, updated_at DESC, id);
