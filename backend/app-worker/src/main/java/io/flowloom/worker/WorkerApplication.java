package io.flowloom.worker;

import java.util.TimeZone;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.context.ConfigurableApplicationContext;

@SpringBootApplication
public class WorkerApplication {

  public static ConfigurableApplicationContext start(String... args) {
    TimeZone.setDefault(TimeZone.getTimeZone("UTC"));
    return SpringApplication.run(WorkerApplication.class, args);
  }

  public static void main(String[] args) {
    start(args);
  }
}
