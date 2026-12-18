package io.flowloom.node;

public interface HttpTransport {

  HttpResponseData execute(HttpRequestData req) throws HttpTransportException;
}
