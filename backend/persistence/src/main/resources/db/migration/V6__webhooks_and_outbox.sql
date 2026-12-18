ALTER TABLE workflow_runs
  DROP CONSTRAINT ck_workflow_runs_trigger_type;

ALTER TABLE workflow_runs
  ADD CONSTRAINT ck_workflow_runs_trigger_type CHECK (trigger_type IN ('manual', 'webhook'));

CREATE TABLE webhook_endpoints (
  id uuid NOT NULL DEFAULT uuidv7(),
  workflow_id uuid NOT NULL,
  node_id text NOT NULL,
  token_hash bytea NOT NULL,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pk_webhook_endpoints PRIMARY KEY (id),
  CONSTRAINT fk_webhook_endpoints_workflow FOREIGN KEY (workflow_id) REFERENCES workflows (id) ON DELETE CASCADE,
  CONSTRAINT fk_webhook_endpoints_created_by FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE RESTRICT,
  CONSTRAINT uq_webhook_endpoints_token_hash UNIQUE (token_hash),
  CONSTRAINT uq_webhook_endpoints_workflow_node UNIQUE (workflow_id, node_id),
  CONSTRAINT ck_webhook_endpoints_token_hash_length CHECK (octet_length(token_hash) = 32)
);

CREATE TABLE outbox_events (
  id bigint GENERATED ALWAYS AS IDENTITY,
  aggregate_type text NOT NULL,
  aggregate_id uuid NOT NULL,
  event_type text NOT NULL,
  payload jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz NULL,
  CONSTRAINT pk_outbox_events PRIMARY KEY (id)
);

CREATE INDEX idx_outbox_events_unpublished
  ON outbox_events (id)
  WHERE published_at IS NULL;
