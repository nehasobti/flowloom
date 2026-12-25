CREATE TABLE workflow_versions (
  id uuid NOT NULL DEFAULT uuidv7(),
  workflow_id uuid NOT NULL,
  version_number int NOT NULL,
  graph jsonb NOT NULL,
  message text NULL,
  source_revision bigint NOT NULL,
  published_by uuid NOT NULL,
  published_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pk_workflow_versions PRIMARY KEY (id),
  CONSTRAINT fk_workflow_versions_workflow FOREIGN KEY (workflow_id) REFERENCES workflows (id) ON DELETE CASCADE,
  CONSTRAINT fk_workflow_versions_published_by FOREIGN KEY (published_by) REFERENCES users (id) ON DELETE RESTRICT,
  CONSTRAINT uq_workflow_versions_workflow_number UNIQUE (workflow_id, version_number),
  CONSTRAINT uq_workflow_versions_workflow_id_id UNIQUE (workflow_id, id),
  CONSTRAINT ck_workflow_versions_number_positive CHECK (version_number > 0),
  CONSTRAINT ck_workflow_versions_source_revision_positive CHECK (source_revision > 0),
  CONSTRAINT ck_workflow_versions_message_length CHECK (message IS NULL OR length(message) BETWEEN 1 AND 500)
);

CREATE FUNCTION prevent_workflow_version_update() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'workflow_versions rows are immutable and cannot be updated'
    USING ERRCODE = 'check_violation';
END;
$$;

CREATE TRIGGER trg_workflow_versions_immutable
  BEFORE UPDATE ON workflow_versions
  FOR EACH ROW
  EXECUTE FUNCTION prevent_workflow_version_update();

ALTER TABLE workflows
  ADD COLUMN published_version_id uuid NULL;

ALTER TABLE workflows
  ADD CONSTRAINT fk_workflows_published_version
  FOREIGN KEY (id, published_version_id)
  REFERENCES workflow_versions (workflow_id, id)
  ON DELETE NO ACTION
  DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE workflow_runs
  ADD COLUMN workflow_version_id uuid NULL;

ALTER TABLE workflow_runs
  ADD CONSTRAINT fk_workflow_runs_version
  FOREIGN KEY (workflow_id, workflow_version_id)
  REFERENCES workflow_versions (workflow_id, id)
  ON DELETE NO ACTION
  DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE workflow_runs
  ADD CONSTRAINT ck_workflow_runs_version_only_webhook
  CHECK (workflow_version_id IS NULL OR trigger_type = 'webhook');
