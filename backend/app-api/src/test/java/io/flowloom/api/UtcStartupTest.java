package io.flowloom.api;

import static org.junit.jupiter.api.Assertions.assertEquals;

import io.flowloom.persistence.PostgresTestImages;
import java.util.TimeZone;
import org.junit.jupiter.api.Test;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.jdbc.core.JdbcTemplate;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;

@Testcontainers
class UtcStartupTest {

  @Container
  static final PostgreSQLContainer postgres =
      new PostgreSQLContainer(PostgresTestImages.POSTGRES_IMAGE);

  @Test
  void startForcesUtcTimeZoneBeforeConnectingToPostgres() {
    TimeZone previous = TimeZone.getDefault();
    ConfigurableApplicationContext context = null;
    try {
      TimeZone.setDefault(TimeZone.getTimeZone("Asia/Calcutta"));
      context =
          ApiApplication.start(
              "--server.port=0",
              "--spring.datasource.url=" + postgres.getJdbcUrl(),
              "--spring.datasource.username=" + postgres.getUsername(),
              "--spring.datasource.password=" + postgres.getPassword());

      assertEquals("UTC", TimeZone.getDefault().getID());

      JdbcTemplate jdbcTemplate = context.getBean(JdbcTemplate.class);
      String dbTimeZone =
          jdbcTemplate.queryForObject("SELECT current_setting('TimeZone')", String.class);
      assertEquals("UTC", dbTimeZone);
    } finally {
      if (context != null) {
        context.close();
      }
      TimeZone.setDefault(previous);
    }
  }
}
