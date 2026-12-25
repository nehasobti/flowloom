package io.flowloom.api.config;

import io.flowloom.engine.graph.GraphValidator;
import io.flowloom.persistence.webhook.JdbcWebhookRepository;
import io.flowloom.persistence.workflow.WorkflowGraphJson;
import io.flowloom.security.run.RunRepository;
import io.flowloom.security.webhook.WebhookRepository;
import io.flowloom.security.webhook.WebhookService;
import io.flowloom.security.workflow.WorkflowRepository;
import io.flowloom.security.workspace.WorkspaceRepository;
import java.security.SecureRandom;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.jdbc.core.simple.JdbcClient;

@Configuration
public class WebhookConfiguration {

  @Bean
  WebhookRepository webhookRepository(JdbcClient jdbcClient, WorkflowGraphJson graphJson) {
    return new JdbcWebhookRepository(jdbcClient, graphJson);
  }

  @Bean
  WebhookService webhookService(
      WorkspaceRepository workspaceRepository,
      WorkflowRepository workflowRepository,
      WebhookRepository webhookRepository,
      RunRepository runRepository,
      GraphValidator graphValidator,
      SecureRandom secureRandom) {
    return new WebhookService(
        workspaceRepository,
        workflowRepository,
        webhookRepository,
        runRepository,
        graphValidator,
        secureRandom);
  }
}
