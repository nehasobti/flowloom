CREATE TABLE invitations (
  id uuid NOT NULL DEFAULT uuidv7(),
  workspace_id uuid NOT NULL,
  email text NOT NULL,
  role text NOT NULL,
  token_hash bytea NOT NULL,
  invited_by uuid NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  accepted_at timestamptz NULL,
  accepted_by uuid NULL,
  CONSTRAINT pk_invitations PRIMARY KEY (id),
  CONSTRAINT fk_invitations_workspace FOREIGN KEY (workspace_id) REFERENCES workspaces (id) ON DELETE CASCADE,
  CONSTRAINT fk_invitations_invited_by FOREIGN KEY (invited_by) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT fk_invitations_accepted_by FOREIGN KEY (accepted_by) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT uq_invitations_token_hash UNIQUE (token_hash),
  CONSTRAINT ck_invitations_email_lowercase CHECK (email = lower(email)),
  CONSTRAINT ck_invitations_email_length CHECK (length(email) BETWEEN 3 AND 320),
  CONSTRAINT ck_invitations_role CHECK (role IN ('admin', 'editor', 'viewer')),
  CONSTRAINT ck_invitations_token_hash_length CHECK (octet_length(token_hash) = 32),
  CONSTRAINT ck_invitations_expires_after_created CHECK (expires_at > created_at)
);

CREATE INDEX idx_invitations_workspace_id ON invitations (workspace_id);
