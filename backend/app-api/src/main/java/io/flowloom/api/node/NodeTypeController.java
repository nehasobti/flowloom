package io.flowloom.api.node;

import io.flowloom.nodes.core.CoreNodes;
import java.time.Duration;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/node-types")
public class NodeTypeController {

  private static final NodeTypeListResponse RESPONSE =
      new NodeTypeListResponse(
          CoreNodes.descriptors().stream().map(NodeTypeResponse::from).toList());

  private static final CacheControl CACHE_CONTROL =
      CacheControl.maxAge(Duration.ofHours(1)).cachePrivate();

  @GetMapping(produces = MediaType.APPLICATION_JSON_VALUE)
  public ResponseEntity<NodeTypeListResponse> listNodeTypes() {
    return ResponseEntity.ok().cacheControl(CACHE_CONTROL).body(RESPONSE);
  }
}
