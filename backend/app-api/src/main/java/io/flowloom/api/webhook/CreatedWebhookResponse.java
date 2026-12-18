package io.flowloom.api.webhook;

public record CreatedWebhookResponse(String nodeId, String url) {
  @Override
  public String toString() {
    return "CreatedWebhookResponse[nodeId=" + nodeId + ", url=<redacted>]";
  }
}
