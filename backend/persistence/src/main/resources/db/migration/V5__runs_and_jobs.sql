CREATE TABLE workflow_runs (
  id uuid NOT NULL DEFAULT uuidv7(),
  workspace_id uuid NOT NULL,
  workflow_id uuid NOT NULL,
  status text NOT NULL,
  graph jsonb NOT NULL,
  trigger_type text NOT NULL,
  trigger_payload jsonb NOT NULL,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  started_at timestamptz NULL,
  finished_at timestamptz NULL,
  error_code text NULL,
  error_message text NULL,
  CONSTRAINT pk_workflow_runs PRIMARY KEY (id),
  CONSTRAINT fk_workflow_runs_workspace FOREIGN KEY (workspace_id) REFERENCES workspaces (id) ON DELETE CASCADE,
  CONSTRAINT fk_workflow_runs_workflow FOREIGN KEY (workflow_id) REFERENCES workflows (id) ON DELETE CASCADE,
  CONSTRAINT fk_workflow_runs_created_by FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE RESTRICT,
  CONSTRAINT ck_workflow_runs_status CHECK (status IN ('queued', 'running', 'succeeded', 'failed')),
  CONSTRAINT ck_workflow_runs_trigger_type CHECK (trigger_type IN ('manual'))
);

CREATE INDEX idx_workflow_runs_workflow_created_at
  ON workflow_runs (workflow_id, created_at DESC, id DESC);

CREATE TABLE node_executions (
  id uuid NOT NULL DEFAULT uuidv7(),
  run_id uuid NOT NULL,
  node_id text NOT NULL,
  status text NOT NULL,
  attempt int NOT NULL DEFAULT 0,
  input jsonb NULL,
  output jsonb NULL,
  output_port text NULL,
  error_code text NULL,
  error_message text NULL,
  started_at timestamptz NULL,
  finished_at timestamptz NULL,
  CONSTRAINT pk_node_executions PRIMARY KEY (id),
  CONSTRAINT fk_node_executions_run FOREIGN KEY (run_id) REFERENCES workflow_runs (id) ON DELETE CASCADE,
  CONSTRAINT uq_node_executions_run_node UNIQUE (run_id, node_id),
  CONSTRAINT ck_node_executions_status CHECK (status IN ('queued', 'running', 'succeeded', 'failed')),
  CONSTRAINT ck_node_executions_attempt_non_negative CHECK (attempt >= 0)
);

CREATE TABLE jobs (
  id uuid NOT NULL DEFAULT uuidv7(),
  run_id uuid NOT NULL,
  node_execution_id uuid NOT NULL,
  status text NOT NULL,
  attempts int NOT NULL DEFAULT 0,
  max_attempts int NOT NULL DEFAULT 3,
  run_after timestamptz NOT NULL DEFAULT now(),
  locked_by text NULL,
  locked_until timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pk_jobs PRIMARY KEY (id),
  CONSTRAINT fk_jobs_run FOREIGN KEY (run_id) REFERENCES workflow_runs (id) ON DELETE CASCADE,
  CONSTRAINT fk_jobs_node_execution FOREIGN KEY (node_execution_id) REFERENCES node_executions (id) ON DELETE CASCADE,
  CONSTRAINT uq_jobs_node_execution UNIQUE (node_execution_id),
  CONSTRAINT ck_jobs_status CHECK (status IN ('queued', 'running', 'done')),
  CONSTRAINT ck_jobs_attempts_non_negative CHECK (attempts >= 0),
  CONSTRAINT ck_jobs_max_attempts_positive CHECK (max_attempts > 0)
);

CREATE INDEX idx_jobs_claimable
  ON jobs (run_after, id)
  WHERE status IN ('queued', 'running');
