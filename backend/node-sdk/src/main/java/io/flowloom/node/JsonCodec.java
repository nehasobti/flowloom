package io.flowloom.node;

public interface JsonCodec {

  Object parse(byte[] bytes);

  byte[] write(Object value);
}
