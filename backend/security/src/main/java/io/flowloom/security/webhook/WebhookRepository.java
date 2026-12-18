package io.flowloom.security.webhook;

import io.flowloom.engine.graph.NodeId;
import io.flowloom.security.identity.UserId;
import io.flowloom.security.token.TokenHash;
import io.flowloom.security.workflow.WorkflowId;
import java.util.List;
import java.util.Optional;

public interface WebhookRepository {

  void upsert(WorkflowId workflowId, NodeId nodeId, TokenHash tokenHash, UserId createdBy);

  void delete(WorkflowId workflowId, NodeId nodeId);

  List<WebhookEndpointSummary> listByWorkflow(WorkflowId workflowId);

  Optional<WebhookTarget> findByTokenHash(TokenHash tokenHash);
}
