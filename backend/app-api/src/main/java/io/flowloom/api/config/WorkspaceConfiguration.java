package io.flowloom.api.config;

import io.flowloom.persistence.workspace.JdbcWorkspaceRepository;
import io.flowloom.security.workspace.WorkspaceRepository;
import io.flowloom.security.workspace.WorkspaceService;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.jdbc.core.simple.JdbcClient;

@Configuration
public class WorkspaceConfiguration {

  @Bean
  WorkspaceRepository workspaceRepository(JdbcClient jdbcClient) {
    return new JdbcWorkspaceRepository(jdbcClient);
  }

  @Bean
  WorkspaceService workspaceService(WorkspaceRepository workspaceRepository) {
    return new WorkspaceService(workspaceRepository);
  }
}
