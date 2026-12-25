ALTER TABLE workflow_runs
  DROP CONSTRAINT ck_workflow_runs_trigger_type;

ALTER TABLE workflow_runs
  ADD CONSTRAINT ck_workflow_runs_trigger_type
  CHECK (trigger_type IN ('manual', 'webhook', 'step_test'));

ALTER TABLE workflow_runs
  ADD COLUMN source_run_id uuid NULL;

ALTER TABLE workflow_runs
  ADD CONSTRAINT fk_workflow_runs_source_run
  FOREIGN KEY (source_run_id) REFERENCES workflow_runs (id) ON DELETE SET NULL;

ALTER TABLE workflow_runs
  ADD CONSTRAINT ck_workflow_runs_source_run_only_step_test
  CHECK (source_run_id IS NULL OR trigger_type = 'step_test');
