package io.flowloom.api.config;

import io.flowloom.api.workflow.StrictWorkflowDraftParser;
import io.flowloom.engine.graph.GraphValidator;
import io.flowloom.persistence.workflow.JdbcWorkflowRepository;
import io.flowloom.persistence.workflow.WorkflowGraphJson;
import io.flowloom.security.workflow.WorkflowRepository;
import io.flowloom.security.workflow.WorkflowService;
import io.flowloom.security.workspace.WorkspaceRepository;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.PlatformTransactionManager;
import tools.jackson.databind.ObjectMapper;

@Configuration
public class WorkflowConfiguration {

  @Bean
  WorkflowGraphJson workflowGraphJson(ObjectMapper objectMapper) {
    return new WorkflowGraphJson(objectMapper);
  }

  @Bean
  GraphValidator graphValidator() {
    return new GraphValidator();
  }

  @Bean
  StrictWorkflowDraftParser strictWorkflowDraftParser(ObjectMapper objectMapper) {
    return new StrictWorkflowDraftParser(objectMapper);
  }

  @Bean
  WorkflowRepository workflowRepository(
      JdbcClient jdbcClient,
      PlatformTransactionManager transactionManager,
      WorkflowGraphJson graphJson) {
    return new JdbcWorkflowRepository(jdbcClient, transactionManager, graphJson);
  }

  @Bean
  WorkflowService workflowService(
      WorkspaceRepository workspaceRepository,
      WorkflowRepository workflowRepository,
      GraphValidator graphValidator) {
    return new WorkflowService(workspaceRepository, workflowRepository, graphValidator);
  }
}
