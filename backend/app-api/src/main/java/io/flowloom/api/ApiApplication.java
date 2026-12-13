package io.flowloom.api;

import java.util.TimeZone;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.context.ConfigurableApplicationContext;

@SpringBootApplication
public class ApiApplication {

  public static void main(String[] args) {
    start(args);
  }

  public static ConfigurableApplicationContext start(String... args) {
    TimeZone.setDefault(TimeZone.getTimeZone("UTC"));
    return SpringApplication.run(ApiApplication.class, args);
  }
}
