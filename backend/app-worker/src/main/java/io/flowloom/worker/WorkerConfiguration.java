package io.flowloom.worker;

import io.flowloom.engine.graph.NodeType;
import io.flowloom.node.HttpTransport;
import io.flowloom.node.JsonCodec;
import io.flowloom.node.NodeExecutor;
import io.flowloom.nodes.core.CoreNodes;
import io.flowloom.persistence.run.JdbcJobQueue;
import io.flowloom.persistence.run.JsonMapCodec;
import io.flowloom.persistence.workflow.WorkflowGraphJson;
import io.flowloom.worker.http.ApacheHttpTransport;
import io.flowloom.worker.http.JacksonJsonCodec;
import java.util.Map;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.PlatformTransactionManager;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.json.JsonMapper;

@Configuration
@EnableConfigurationProperties(WorkerProperties.class)
public class WorkerConfiguration {

  @Bean
  ObjectMapper objectMapper() {
    return JsonMapper.builder().build();
  }

  @Bean
  WorkflowGraphJson workflowGraphJson(ObjectMapper objectMapper) {
    return new WorkflowGraphJson(objectMapper);
  }

  @Bean
  JsonMapCodec jsonMapCodec(ObjectMapper objectMapper) {
    return new JsonMapCodec(objectMapper);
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
  Map<NodeType, NodeExecutor> nodeExecutors() {
    return CoreNodes.executors();
  }

  @Bean
  ApacheHttpTransport httpTransport(WorkerProperties properties) {
    return new ApacheHttpTransport(properties.http().allowedCidrs());
  }

  @Bean
  JsonCodec jsonCodec(ObjectMapper objectMapper) {
    return new JacksonJsonCodec(objectMapper);
  }

  @Bean
  WorkerRunner workerRunner(
      JdbcJobQueue jobQueue,
      Map<NodeType, NodeExecutor> nodeExecutors,
      WorkerProperties properties,
      HttpTransport httpTransport,
      JsonCodec jsonCodec) {
    return new WorkerRunner(jobQueue, nodeExecutors, properties, httpTransport, jsonCodec);
  }
}
