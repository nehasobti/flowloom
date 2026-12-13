CREATE TABLE users (
  id uuid NOT NULL DEFAULT uuidv7(),
  email text NOT NULL,
  password_hash text NULL,
  display_name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pk_users PRIMARY KEY (id),
  CONSTRAINT uq_users_email UNIQUE (email),
  CONSTRAINT ck_users_email_lowercase CHECK (email = lower(email)),
  CONSTRAINT ck_users_email_length CHECK (length(email) BETWEEN 3 AND 320),
  CONSTRAINT ck_users_display_name_length CHECK (length(display_name) BETWEEN 1 AND 200)
);

CREATE TABLE workspaces (
  id uuid NOT NULL DEFAULT uuidv7(),
  name text NOT NULL,
  slug text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pk_workspaces PRIMARY KEY (id),
  CONSTRAINT uq_workspaces_slug UNIQUE (slug),
  CONSTRAINT ck_workspaces_name_length CHECK (length(name) BETWEEN 1 AND 200),
  CONSTRAINT ck_workspaces_slug_format CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length(slug) <= 63)
);

CREATE TABLE members (
  workspace_id uuid NOT NULL,
  user_id uuid NOT NULL,
  role text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pk_members PRIMARY KEY (workspace_id, user_id),
  CONSTRAINT fk_members_workspace FOREIGN KEY (workspace_id) REFERENCES workspaces (id) ON DELETE CASCADE,
  CONSTRAINT fk_members_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE RESTRICT,
  CONSTRAINT ck_members_role CHECK (role IN ('owner', 'admin', 'editor', 'viewer'))
);

CREATE INDEX idx_members_user_id ON members (user_id);
