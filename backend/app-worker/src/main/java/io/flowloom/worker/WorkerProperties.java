package io.flowloom.worker;

import java.net.InetAddress;
import java.net.UnknownHostException;
import java.time.Duration;
import java.util.List;
import java.util.UUID;
import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties(prefix = "flowloom.worker")
public record WorkerProperties(
    String id,
    int threads,
    Duration pollInterval,
    Duration lease,
    Duration heartbeatInterval,
    Duration reaperInterval,
    HttpProperties http) {

  public record HttpProperties(List<String> allowedCidrs) {
    public HttpProperties {
      allowedCidrs = allowedCidrs == null ? List.of() : List.copyOf(allowedCidrs);
    }
  }

  public WorkerProperties {
    if (id == null || id.isBlank()) {
      id = defaultWorkerId();
    }
    if (threads < 1) {
      throw new IllegalArgumentException("flowloom.worker.threads must be >= 1");
    }
    if (pollInterval == null || pollInterval.isZero() || pollInterval.isNegative()) {
      throw new IllegalArgumentException("flowloom.worker.poll-interval must be positive");
    }
    if (lease == null || lease.isZero() || lease.isNegative()) {
      throw new IllegalArgumentException("flowloom.worker.lease must be positive");
    }
    if (heartbeatInterval == null || heartbeatInterval.isZero() || heartbeatInterval.isNegative()) {
      throw new IllegalArgumentException("flowloom.worker.heartbeat-interval must be positive");
    }
    if (reaperInterval == null || reaperInterval.isZero() || reaperInterval.isNegative()) {
      throw new IllegalArgumentException("flowloom.worker.reaper-interval must be positive");
    }
    if (lease.compareTo(heartbeatInterval.multipliedBy(2)) <= 0) {
      throw new IllegalArgumentException(
          "flowloom.worker.lease ("
              + lease
              + ") must be strictly greater than 2x flowloom.worker.heartbeat-interval ("
              + heartbeatInterval
              + ")");
    }
    if (http == null) {
      http = new HttpProperties(List.of());
    }
  }

  private static String defaultWorkerId() {
    String host = "worker";
    try {
      String localHost = InetAddress.getLocalHost().getHostName();
      if (localHost != null && !localHost.isBlank()) {
        host = localHost;
      }
    } catch (UnknownHostException ignored) {
      // Fall back to default prefix.
    }
    return host + "-" + UUID.randomUUID().toString().substring(0, 8);
  }
}
