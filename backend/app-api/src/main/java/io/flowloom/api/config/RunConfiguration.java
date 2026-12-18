package io.flowloom.api.config;

import io.flowloom.engine.graph.GraphValidator;
import io.flowloom.persistence.run.JdbcJobQueue;
import io.flowloom.persistence.run.JdbcRunRepository;
import io.flowloom.persistence.run.JsonMapCodec;
import io.flowloom.persistence.workflow.WorkflowGraphJson;
import io.flowloom.security.run.RunRepository;
import io.flowloom.security.run.RunService;
import io.flowloom.security.workflow.WorkflowRepository;
import io.flowloom.security.workspace.WorkspaceRepository;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.PlatformTransactionManager;
import tools.jackson.databind.ObjectMapper;

@Configuration
public class RunConfiguration {

  @Bean
  JsonMapCodec jsonMapCodec(ObjectMapper objectMapper) {
    return new JsonMapCodec(objectMapper);
  }

  @Bean
  RunRepository runRepository(
      JdbcClient jdbcClient,
      PlatformTransactionManager transactionManager,
      WorkflowGraphJson graphJson,
      JsonMapCodec mapCodec) {
    return new JdbcRunRepository(jdbcClient, transactionManager, graphJson, mapCodec);
  }

  @Bean
  JdbcJobQueue jdbcJobQueue(
      JdbcClient jdbcClient,
      PlatformTransactionManager transactionManager,
      WorkflowGraphJson graphJson,
      JsonMapCodec mapCodec) {
    return new JdbcJobQueue(jdbcClient, transactionManager, graphJson, mapCodec);
  }

  @Bean
  RunService runService(
      WorkspaceRepository workspaceRepository,
      WorkflowRepository workflowRepository,
      RunRepository runRepository,
      GraphValidator graphValidator) {
    return new RunService(workspaceRepository, workflowRepository, runRepository, graphValidator);
  }
}
