package io.flowloom.api.config;

import io.flowloom.persistence.workspace.JdbcInvitationRepository;
import io.flowloom.persistence.workspace.JdbcWorkspaceRepository;
import io.flowloom.security.identity.UserRepository;
import io.flowloom.security.workspace.InvitationRepository;
import io.flowloom.security.workspace.InvitationService;
import io.flowloom.security.workspace.WorkspaceRepository;
import io.flowloom.security.workspace.WorkspaceService;
import java.security.SecureRandom;
import java.time.Clock;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.jdbc.core.simple.JdbcClient;

@Configuration
@EnableConfigurationProperties(InvitationProperties.class)
public class WorkspaceConfiguration {

  @Bean
  WorkspaceRepository workspaceRepository(JdbcClient jdbcClient) {
    return new JdbcWorkspaceRepository(jdbcClient);
  }

  @Bean
  WorkspaceService workspaceService(WorkspaceRepository workspaceRepository) {
    return new WorkspaceService(workspaceRepository);
  }

  @Bean
  InvitationRepository invitationRepository(JdbcClient jdbcClient) {
    return new JdbcInvitationRepository(jdbcClient);
  }

  @Bean
  InvitationService invitationService(
      WorkspaceRepository workspaceRepository,
      InvitationRepository invitationRepository,
      UserRepository userRepository,
      Clock clock,
      InvitationProperties invitationProperties,
      SecureRandom secureRandom) {
    return new InvitationService(
        workspaceRepository,
        invitationRepository,
        userRepository,
        clock,
        invitationProperties.invitationTtl(),
        secureRandom);
  }
}
