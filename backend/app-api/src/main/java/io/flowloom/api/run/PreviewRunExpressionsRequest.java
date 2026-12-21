package io.flowloom.api.run;

import java.util.List;

public record PreviewRunExpressionsRequest(String nodeId, List<String> texts) {}
