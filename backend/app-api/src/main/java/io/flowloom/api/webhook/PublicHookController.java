package io.flowloom.api.webhook;

import io.flowloom.api.workflow.GraphMappingError;
import io.flowloom.api.workflow.InvalidGraphPayloadException;
import io.flowloom.api.workflow.PayloadTooLargeException;
import io.flowloom.persistence.run.JsonMapCodec;
import io.flowloom.security.run.StartedRun;
import io.flowloom.security.webhook.WebhookService;
import jakarta.servlet.http.HttpServletRequest;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

@RestController
@RequestMapping("/api/v1/hooks")
public class PublicHookController {

  public static final int MAX_HOOK_BODY_BYTES = 256 * 1024;
  private static final int READ_BUFFER_SIZE = 8192;

  private final WebhookService webhookService;
  private final ObjectMapper objectMapper;

  public PublicHookController(WebhookService webhookService, ObjectMapper objectMapper) {
    this.webhookService = Objects.requireNonNull(webhookService, "webhookService must not be null");
    this.objectMapper = Objects.requireNonNull(objectMapper, "objectMapper must not be null");
  }

  @PostMapping("/{token}")
  @ResponseStatus(HttpStatus.ACCEPTED)
  public WebhookTriggerResponse invoke(
      @PathVariable("token") String token, HttpServletRequest request) throws IOException {
    byte[] bodyBytes = readBoundedBody(request, MAX_HOOK_BODY_BYTES);
    Map<String, Object> bodyMap = parseJsonObjectBody(bodyBytes);

    Map<String, Object> queryMap = new LinkedHashMap<>();
    for (Map.Entry<String, String[]> entry : request.getParameterMap().entrySet()) {
      String[] values = entry.getValue();
      queryMap.put(entry.getKey(), values != null && values.length > 0 ? values[0] : "");
    }

    // Store ONLY content-type and user-agent; never store Authorization or Cookie headers.
    Map<String, Object> headersMap = new LinkedHashMap<>();
    String contentType = request.getHeader("Content-Type");
    if (contentType != null) {
      headersMap.put("content-type", contentType);
    }
    String userAgent = request.getHeader("User-Agent");
    if (userAgent != null) {
      headersMap.put("user-agent", userAgent);
    }

    Map<String, Object> webhookPayload = new LinkedHashMap<>();
    webhookPayload.put("body", bodyMap);
    webhookPayload.put("query", queryMap);
    webhookPayload.put("headers", headersMap);

    StartedRun started = webhookService.trigger(token, webhookPayload);
    return new WebhookTriggerResponse(started.id().value());
  }

  private Map<String, Object> parseJsonObjectBody(byte[] bodyBytes) {
    if (bodyBytes.length == 0) {
      throw new InvalidGraphPayloadException(
          List.of(new GraphMappingError("$", "Request body must be a JSON object")));
    }
    JsonNode root;
    try {
      root = objectMapper.readTree(bodyBytes);
    } catch (JacksonException ex) {
      throw new InvalidGraphPayloadException(
          List.of(new GraphMappingError("$", "Request body must be valid JSON")));
    }
    if (root == null || !root.isObject()) {
      throw new InvalidGraphPayloadException(
          List.of(new GraphMappingError("$", "Request body must be a JSON object")));
    }
    return JsonMapCodec.fromJsonNode(root);
  }

  private static byte[] readBoundedBody(HttpServletRequest request, int maxBytes)
      throws IOException {
    long contentLength = request.getContentLengthLong();
    if (contentLength > maxBytes) {
      throw new PayloadTooLargeException(maxBytes);
    }
    ByteArrayOutputStream out =
        new ByteArrayOutputStream(contentLength > 0 ? (int) contentLength : 1024);
    byte[] buffer = new byte[READ_BUFFER_SIZE];
    int total = 0;
    try (InputStream in = request.getInputStream()) {
      int read;
      while ((read = in.read(buffer)) != -1) {
        total += read;
        if (total > maxBytes) {
          throw new PayloadTooLargeException(maxBytes);
        }
        out.write(buffer, 0, read);
      }
    }
    return out.toByteArray();
  }
}
