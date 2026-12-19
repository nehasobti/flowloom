package io.flowloom.worker;

import io.flowloom.engine.graph.Node;
import io.flowloom.engine.graph.NodeType;
import io.flowloom.node.HttpTransport;
import io.flowloom.node.JsonCodec;
import io.flowloom.node.NodeContext;
import io.flowloom.node.NodeExecutor;
import io.flowloom.node.NodeResult;
import io.flowloom.persistence.run.ClaimedJob;
import io.flowloom.persistence.run.CompletionOutcome;
import io.flowloom.persistence.run.JdbcJobQueue;
import io.flowloom.persistence.run.LoadedJobContext;
import java.time.Duration;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.SmartLifecycle;

public final class WorkerRunner implements SmartLifecycle {

  private static final Logger log = LoggerFactory.getLogger(WorkerRunner.class);
  private static final Duration SHUTDOWN_TIMEOUT = Duration.ofSeconds(20);

  private final JdbcJobQueue jobQueue;
  private final Map<NodeType, NodeExecutor> executors;
  private final WorkerProperties properties;
  private final HttpTransport httpTransport;
  private final JsonCodec jsonCodec;

  private final AtomicBoolean running = new AtomicBoolean(false);
  private final AtomicBoolean killed = new AtomicBoolean(false);
  private ExecutorService workerPool;
  private ScheduledExecutorService heartbeatScheduler;

  public WorkerRunner(
      JdbcJobQueue jobQueue,
      Map<NodeType, NodeExecutor> executors,
      WorkerProperties properties,
      HttpTransport httpTransport,
      JsonCodec jsonCodec) {
    this.jobQueue = Objects.requireNonNull(jobQueue, "jobQueue must not be null");
    this.executors = Map.copyOf(Objects.requireNonNull(executors, "executors must not be null"));
    this.properties = Objects.requireNonNull(properties, "properties must not be null");
    this.httpTransport = Objects.requireNonNull(httpTransport, "httpTransport must not be null");
    this.jsonCodec = Objects.requireNonNull(jsonCodec, "jsonCodec must not be null");
  }

  @Override
  public void start() {
    if (!running.compareAndSet(false, true)) {
      return;
    }
    heartbeatScheduler =
        Executors.newScheduledThreadPool(
            Math.max(1, Math.min(2, properties.threads())),
            r -> {
              Thread t = new Thread(r, "flowloom-heartbeat");
              t.setDaemon(true);
              return t;
            });
    long reaperMs = properties.reaperInterval().toMillis();
    heartbeatScheduler.scheduleAtFixedRate(
        () -> {
          if (!running.get()) {
            return;
          }
          try {
            int reaped = jobQueue.failExhaustedJobs();
            if (reaped > 0) {
              log.warn("Reaped {} exhausted job(s) with expired leases", reaped);
            }
          } catch (RuntimeException ex) {
            log.error("Reaper failed while scanning for exhausted jobs", ex);
          }
        },
        reaperMs,
        reaperMs,
        TimeUnit.MILLISECONDS);
    workerPool = Executors.newFixedThreadPool(properties.threads());
    for (int i = 0; i < properties.threads(); i++) {
      int workerIndex = i + 1;
      workerPool.submit(() -> runLoop(properties.id() + "-" + workerIndex));
    }
    log.info(
        "Started Flowloom worker id={} threads={} lease={} heartbeat={}",
        properties.id(),
        properties.threads(),
        properties.lease(),
        properties.heartbeatInterval());
  }

  @Override
  public void stop() {
    if (!running.compareAndSet(true, false)) {
      return;
    }
    log.info("Stopping Flowloom worker id={}", properties.id());
    if (workerPool != null) {
      workerPool.shutdown();
      try {
        if (!workerPool.awaitTermination(SHUTDOWN_TIMEOUT.toMillis(), TimeUnit.MILLISECONDS)) {
          log.warn(
              "Worker pool did not finish within {}s; forcing shutdown",
              SHUTDOWN_TIMEOUT.toSeconds());
          workerPool.shutdownNow();
        }
      } catch (InterruptedException ex) {
        Thread.currentThread().interrupt();
        workerPool.shutdownNow();
      }
    }
    if (heartbeatScheduler != null) {
      heartbeatScheduler.shutdownNow();
    }
  }

  void killNow() {
    killed.set(true);
    running.set(false);
    if (heartbeatScheduler != null) {
      heartbeatScheduler.shutdownNow();
    }
    if (workerPool != null) {
      workerPool.shutdownNow();
    }
  }

  @Override
  public boolean isRunning() {
    return running.get();
  }

  private void runLoop(String threadWorkerId) {
    while (running.get()) {
      try {
        Optional<ClaimedJob> claimed = jobQueue.claim(threadWorkerId, properties.lease());
        if (claimed.isEmpty()) {
          sleepQuietly(properties.pollInterval());
          continue;
        }
        processClaimedJob(claimed.get());
      } catch (RuntimeException ex) {
        log.error("Unexpected error in worker poll loop workerId={}", threadWorkerId, ex);
        sleepQuietly(properties.pollInterval());
      }
    }
  }

  private void processClaimedJob(ClaimedJob job) {
    long heartbeatMs = properties.heartbeatInterval().toMillis();
    ScheduledFuture<?> heartbeatTask =
        heartbeatScheduler.scheduleAtFixedRate(
            () -> {
              try {
                boolean renewed =
                    jobQueue.heartbeat(
                        job.jobId(), job.workerId(), job.attempt(), properties.lease());
                if (!renewed) {
                  log.warn(
                      "Heartbeat lost lease jobId={} runId={} nodeId={} attempt={}",
                      job.jobId(),
                      job.runId(),
                      job.nodeId().value(),
                      job.attempt());
                }
              } catch (RuntimeException ex) {
                log.warn("Heartbeat failed jobId={} runId={}", job.jobId(), job.runId(), ex);
              }
            },
            heartbeatMs,
            heartbeatMs,
            TimeUnit.MILLISECONDS);

    try {
      LoadedJobContext loaded = jobQueue.loadContext(job);
      NodeExecutor executor = executors.get(loaded.node().type());
      if (executor == null) {
        CompletionOutcome outcome =
            jobQueue.completeFailure(
                job,
                "internal_error",
                "No executor registered for node type " + loaded.node().type().wireName(),
                true);
        logOutcome(job, outcome);
        return;
      }

      Node originalNode = loaded.node();
      ParameterResolver.Result resolvedParams =
          ParameterResolver.resolve(
              originalNode.parameters(), ParameterResolver.buildContext(loaded));
      if (resolvedParams
          instanceof ParameterResolver.Result.Error(String ignoredPath, String msg)) {
        CompletionOutcome outcome = jobQueue.completeFailure(job, "expression_error", msg, false);
        logOutcome(job, outcome);
        return;
      }

      Node resolvedNode =
          new Node(
              originalNode.id(),
              originalNode.type(),
              originalNode.name(),
              ((ParameterResolver.Result.Ok) resolvedParams).parameters(),
              originalNode.position());

      NodeResult result;
      try {
        result =
            executor.execute(
                new NodeContext(
                    resolvedNode,
                    loaded.input(),
                    job.runId(),
                    job.attempt(),
                    httpTransport,
                    jsonCodec));
      } catch (RuntimeException ex) {
        if (killed.get()) {
          return;
        }
        log.error(
            "Node execution threw exception jobId={} runId={} nodeId={} attempt={}",
            job.jobId(),
            job.runId(),
            job.nodeId().value(),
            job.attempt(),
            ex);
        CompletionOutcome outcome =
            jobQueue.completeFailure(
                job, "internal_error", "Unexpected error during node execution", true);
        logOutcome(job, outcome);
        return;
      }

      if (killed.get()) {
        return;
      }

      CompletionOutcome outcome =
          switch (result) {
            case NodeResult.Success(String port, Map<String, Object> output) ->
                jobQueue.completeSuccess(job, port, output);
            case NodeResult.Failure(String code, String message, boolean retryable) ->
                jobQueue.completeFailure(job, code, message, retryable);
          };
      logOutcome(job, outcome);
    } catch (RuntimeException ex) {
      log.error(
          "Job processing failed jobId={} runId={} nodeId={} attempt={}",
          job.jobId(),
          job.runId(),
          job.nodeId().value(),
          job.attempt(),
          ex);
      try {
        jobQueue.completeFailure(job, "internal_error", "Unexpected worker failure", true);
      } catch (RuntimeException nested) {
        log.error("Failed to record job failure jobId={}", job.jobId(), nested);
      }
    } finally {
      heartbeatTask.cancel(false);
    }
  }

  private static void logOutcome(ClaimedJob job, CompletionOutcome outcome) {
    if (outcome == CompletionOutcome.LOST_LEASE) {
      log.warn(
          "Lost lease when finalizing jobId={} runId={} nodeId={} attempt={}",
          job.jobId(),
          job.runId(),
          job.nodeId().value(),
          job.attempt());
    }
  }

  private static void sleepQuietly(Duration duration) {
    try {
      Thread.sleep(duration.toMillis());
    } catch (InterruptedException ex) {
      Thread.currentThread().interrupt();
    }
  }
}
