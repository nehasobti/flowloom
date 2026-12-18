package io.flowloom.worker.http;

import io.flowloom.node.HttpRequestData;
import io.flowloom.node.HttpResponseData;
import io.flowloom.node.HttpTransport;
import io.flowloom.node.HttpTransportException;
import io.flowloom.node.HttpTransportException.Kind;
import java.io.ByteArrayOutputStream;
import java.io.Closeable;
import java.io.IOException;
import java.io.InputStream;
import java.net.SocketTimeoutException;
import java.net.URI;
import java.net.UnknownHostException;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import org.apache.hc.client5.http.DnsResolver;
import org.apache.hc.client5.http.classic.methods.HttpUriRequestBase;
import org.apache.hc.client5.http.config.ConnectionConfig;
import org.apache.hc.client5.http.config.RequestConfig;
import org.apache.hc.client5.http.impl.classic.CloseableHttpClient;
import org.apache.hc.client5.http.impl.classic.HttpClients;
import org.apache.hc.client5.http.impl.io.PoolingHttpClientConnectionManager;
import org.apache.hc.client5.http.impl.io.PoolingHttpClientConnectionManagerBuilder;
import org.apache.hc.core5.http.Header;
import org.apache.hc.core5.http.HttpEntity;
import org.apache.hc.core5.http.io.entity.ByteArrayEntity;
import org.apache.hc.core5.util.Timeout;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

public final class ApacheHttpTransport implements HttpTransport, Closeable {

  public static final int MAX_REQUEST_BYTES = 1024 * 1024;
  public static final int MAX_RESPONSE_BYTES = 1024 * 1024;
  public static final int MAX_REDIRECTS = 5;
  private static final int READ_BUFFER_SIZE = 8192;

  private static final Logger log = LoggerFactory.getLogger(ApacheHttpTransport.class);

  private final SsrfGuard ssrfGuard;
  private final CloseableHttpClient httpClient;

  public ApacheHttpTransport(List<String> allowedCidrs) {
    Objects.requireNonNull(allowedCidrs, "allowedCidrs must not be null");
    if (!allowedCidrs.isEmpty()) {
      log.warn(
          "HTTP SSRF allow-list is configured: flowloom.worker.http.allowed-cidrs={}",
          allowedCidrs);
    }
    this.ssrfGuard = new SsrfGuard(allowedCidrs);

    DnsResolver validatingResolver =
        new DnsResolver() {
          @Override
          public java.net.InetAddress[] resolve(String host) throws UnknownHostException {
            return ssrfGuard.resolveAndValidate(host);
          }

          @Override
          public String resolveCanonicalHostname(String host) throws UnknownHostException {
            java.net.InetAddress[] resolved = ssrfGuard.resolveAndValidate(host);
            return resolved[0].getCanonicalHostName();
          }
        };

    PoolingHttpClientConnectionManager connManager =
        PoolingHttpClientConnectionManagerBuilder.create()
            .setDnsResolver(validatingResolver)
            .setDefaultConnectionConfig(
                ConnectionConfig.custom().setConnectTimeout(Timeout.ofSeconds(5)).build())
            .build();

    this.httpClient =
        HttpClients.custom()
            .setConnectionManager(connManager)
            .disableRedirectHandling()
            .disableAutomaticRetries()
            .disableCookieManagement()
            .build();
  }

  @Override
  public HttpResponseData execute(HttpRequestData req) throws HttpTransportException {
    Objects.requireNonNull(req, "req must not be null");
    byte[] currentBody = req.body();
    if (currentBody != null && currentBody.length > MAX_REQUEST_BYTES) {
      throw new HttpTransportException(
          Kind.INVALID_URL, "Request body exceeds maximum size of 1 MiB");
    }

    URI currentUri = req.uri();
    String currentMethod = req.method();
    Map<String, String> currentHeaders = req.headers();
    int redirectCount = 0;

    while (true) {
      validateUriAndHost(currentUri);

      HttpUriRequestBase httpRequest = new HttpUriRequestBase(currentMethod, currentUri);
      httpRequest.setConfig(
          RequestConfig.custom()
              .setResponseTimeout(Timeout.ofMilliseconds(req.timeout().toMillis()))
              .build());
      for (Map.Entry<String, String> entry : currentHeaders.entrySet()) {
        httpRequest.addHeader(entry.getKey(), entry.getValue());
      }
      if (currentBody != null) {
        httpRequest.setEntity(new ByteArrayEntity(currentBody, null));
      }

      HttpResponseData response = sendOneHop(httpRequest, currentUri.getHost());

      if (req.followRedirects() && isRedirect(response.status())) {
        String location = response.headers().get("location");
        if (location != null && !location.isBlank()) {
          redirectCount++;
          if (redirectCount > MAX_REDIRECTS) {
            throw new HttpTransportException(
                Kind.TOO_MANY_REDIRECTS, "Exceeded maximum of " + MAX_REDIRECTS + " redirects");
          }
          URI nextUri;
          try {
            nextUri = currentUri.resolve(location.trim());
          } catch (IllegalArgumentException ex) {
            throw new HttpTransportException(Kind.INVALID_URL, "Invalid redirect Location header");
          }
          if (response.status() == 303
              || ((response.status() == 301 || response.status() == 302)
                  && "POST".equals(currentMethod))) {
            currentMethod = "GET";
            currentBody = null;
          }
          currentUri = nextUri;
          continue;
        }
      }

      return response;
    }
  }

  private HttpResponseData sendOneHop(HttpUriRequestBase httpRequest, String host) {
    try {
      return httpClient.execute(
          httpRequest,
          response -> {
            int status = response.getCode();
            log.debug("HTTP call host={} status={}", host, status);
            Map<String, String> headers = collectHeaders(response.getHeaders());
            byte[] body = readBoundedEntity(response.getEntity());
            return new HttpResponseData(status, headers, body);
          });
    } catch (HttpTransportException ex) {
      throw ex;
    } catch (SsrfGuard.BlockedAddressException ex) {
      throw new HttpTransportException(Kind.BLOCKED_ADDRESS, "Target address is blocked", ex);
    } catch (SocketTimeoutException ex) {
      throw new HttpTransportException(Kind.TIMEOUT, "HTTP request timed out", ex);
    } catch (IOException ex) {
      if (hasBlockedCause(ex)) {
        throw new HttpTransportException(Kind.BLOCKED_ADDRESS, "Target address is blocked", ex);
      }
      if (hasTimeoutCause(ex)) {
        throw new HttpTransportException(Kind.TIMEOUT, "HTTP request timed out", ex);
      }
      throw new HttpTransportException(Kind.CONNECT_FAILED, "HTTP connection failed", ex);
    }
  }

  private void validateUriAndHost(URI uri) {
    if (uri == null || !uri.isAbsolute()) {
      throw new HttpTransportException(Kind.INVALID_URL, "URL must be absolute");
    }
    String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase(Locale.ROOT);
    if (!"http".equals(scheme) && !"https".equals(scheme)) {
      throw new HttpTransportException(Kind.INVALID_URL, "Only http and https schemes are allowed");
    }
    if (uri.getRawUserInfo() != null) {
      throw new HttpTransportException(Kind.INVALID_URL, "User credentials in URL are not allowed");
    }
    String host = uri.getHost();
    if (host == null || host.isBlank()) {
      throw new HttpTransportException(Kind.INVALID_URL, "URL host is missing");
    }
    try {
      // Check IP literals and hostnames up front so IP literals are never bypassed.
      ssrfGuard.resolveAndValidate(host);
    } catch (SsrfGuard.BlockedAddressException ex) {
      throw new HttpTransportException(Kind.BLOCKED_ADDRESS, "Target address is blocked", ex);
    } catch (UnknownHostException ex) {
      throw new HttpTransportException(Kind.CONNECT_FAILED, "Could not resolve host", ex);
    }
  }

  private static Map<String, String> collectHeaders(Header[] rawHeaders) {
    Map<String, String> headers = new LinkedHashMap<>();
    if (rawHeaders == null) {
      return headers;
    }
    for (Header header : rawHeaders) {
      String key = header.getName().toLowerCase(Locale.ROOT);
      String val = header.getValue() == null ? "" : header.getValue();
      headers.merge(key, val, (existing, added) -> existing + ", " + added);
    }
    return headers;
  }

  private static byte[] readBoundedEntity(HttpEntity entity) throws IOException {
    if (entity == null) {
      return new byte[0];
    }
    long contentLength = entity.getContentLength();
    if (contentLength > MAX_RESPONSE_BYTES) {
      throw new HttpTransportException(
          Kind.RESPONSE_TOO_LARGE, "Response exceeds maximum size of 1 MiB");
    }
    ByteArrayOutputStream out =
        new ByteArrayOutputStream(contentLength > 0 ? (int) contentLength : 4096);
    byte[] buffer = new byte[READ_BUFFER_SIZE];
    int total = 0;
    try (InputStream in = entity.getContent()) {
      if (in == null) {
        return new byte[0];
      }
      int read;
      while ((read = in.read(buffer)) != -1) {
        total += read;
        if (total > MAX_RESPONSE_BYTES) {
          throw new HttpTransportException(
              Kind.RESPONSE_TOO_LARGE, "Response exceeds maximum size of 1 MiB");
        }
        out.write(buffer, 0, read);
      }
    }
    return out.toByteArray();
  }

  private static boolean isRedirect(int status) {
    return status == 301 || status == 302 || status == 303 || status == 307 || status == 308;
  }

  private static boolean hasBlockedCause(Throwable ex) {
    Throwable cur = ex;
    while (cur != null) {
      if (cur instanceof SsrfGuard.BlockedAddressException) {
        return true;
      }
      cur = cur.getCause();
    }
    return false;
  }

  private static boolean hasTimeoutCause(Throwable ex) {
    Throwable cur = ex;
    while (cur != null) {
      if (cur instanceof SocketTimeoutException) {
        return true;
      }
      cur = cur.getCause();
    }
    return false;
  }

  @Override
  public void close() throws IOException {
    httpClient.close();
  }
}
