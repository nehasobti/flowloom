package io.flowloom.worker.http;

import io.flowloom.node.HttpTransportException;
import java.net.Inet4Address;
import java.net.Inet6Address;
import java.net.InetAddress;
import java.net.UnknownHostException;
import java.util.ArrayList;
import java.util.List;
import java.util.Objects;

public final class SsrfGuard {

  private static final List<CidrBlock> BLOCKED_V4 =
      List.of(
          CidrBlock.parse("0.0.0.0/8"),
          CidrBlock.parse("10.0.0.0/8"),
          CidrBlock.parse("100.64.0.0/10"),
          CidrBlock.parse("127.0.0.0/8"),
          CidrBlock.parse("169.254.0.0/16"),
          CidrBlock.parse("172.16.0.0/12"),
          CidrBlock.parse("192.0.0.0/24"),
          CidrBlock.parse("192.168.0.0/16"),
          CidrBlock.parse("198.18.0.0/15"),
          CidrBlock.parse("224.0.0.0/4"),
          CidrBlock.parse("240.0.0.0/4"));

  private static final List<CidrBlock> BLOCKED_V6 =
      List.of(
          CidrBlock.parse("::/128"),
          CidrBlock.parse("::1/128"),
          CidrBlock.parse("fe80::/10"),
          CidrBlock.parse("fc00::/7"),
          CidrBlock.parse("ff00::/8"));

  private final List<CidrBlock> allowedBlocks;

  public SsrfGuard(List<String> allowedCidrs) {
    Objects.requireNonNull(allowedCidrs, "allowedCidrs must not be null");
    List<CidrBlock> parsed = new ArrayList<>(allowedCidrs.size());
    for (String cidr : allowedCidrs) {
      if (cidr != null && !cidr.isBlank()) {
        parsed.add(CidrBlock.parse(cidr.trim()));
      }
    }
    this.allowedBlocks = List.copyOf(parsed);
  }

  public InetAddress[] resolveAndValidate(String host) throws UnknownHostException {
    if (host == null || host.isBlank()) {
      throw new HttpTransportException(HttpTransportException.Kind.INVALID_URL, "Host is blank");
    }
    String normalizedHost = stripBrackets(host.trim());
    InetAddress[] addresses = InetAddress.getAllByName(normalizedHost);
    if (addresses.length == 0) {
      throw new UnknownHostException("No addresses resolved for host");
    }
    for (InetAddress address : addresses) {
      if (isBlocked(address)) {
        throw new BlockedAddressException("Address is blocked by SSRF policy");
      }
    }
    return addresses;
  }

  public boolean isBlocked(InetAddress address) {
    Objects.requireNonNull(address, "address must not be null");
    if (isExplicitlyAllowed(address)) {
      return false;
    }
    if (address instanceof Inet4Address) {
      return matchesAny(address.getAddress(), BLOCKED_V4);
    }
    if (address instanceof Inet6Address) {
      byte[] bytes = address.getAddress();
      if (matchesAny(bytes, BLOCKED_V6)) {
        return true;
      }
      byte[] embeddedV4 = extractEmbeddedIpv4(bytes);
      if (embeddedV4 != null) {
        try {
          InetAddress v4 = InetAddress.getByAddress(embeddedV4);
          if (isExplicitlyAllowed(v4)) {
            return false;
          }
        } catch (UnknownHostException ignored) {
          // 4-byte array always succeeds.
        }
        return matchesAny(embeddedV4, BLOCKED_V4);
      }
      return false;
    }
    return true;
  }

  private boolean isExplicitlyAllowed(InetAddress address) {
    byte[] bytes = address.getAddress();
    for (CidrBlock block : allowedBlocks) {
      if (block.matches(bytes)) {
        return true;
      }
    }
    return false;
  }

  private static boolean matchesAny(byte[] addressBytes, List<CidrBlock> blocks) {
    for (CidrBlock block : blocks) {
      if (block.matches(addressBytes)) {
        return true;
      }
    }
    return false;
  }

  private static byte[] extractEmbeddedIpv4(byte[] v6) {
    if (v6.length != 16) {
      return null;
    }
    boolean first10Zero = true;
    for (int i = 0; i < 10; i++) {
      if (v6[i] != 0) {
        first10Zero = false;
        break;
      }
    }
    if (!first10Zero) {
      return null;
    }
    boolean isMapped = (v6[10] == (byte) 0xff && v6[11] == (byte) 0xff);
    boolean isCompatible = (v6[10] == 0 && v6[11] == 0);
    if (!isMapped && !isCompatible) {
      return null;
    }
    return new byte[] {v6[12], v6[13], v6[14], v6[15]};
  }

  private static String stripBrackets(String host) {
    if (host.startsWith("[") && host.endsWith("]") && host.length() > 2) {
      return host.substring(1, host.length() - 1);
    }
    return host;
  }

  static final class BlockedAddressException extends UnknownHostException {
    private static final long serialVersionUID = 1L;

    BlockedAddressException(String message) {
      super(message);
    }
  }

  private record CidrBlock(byte[] networkBytes, int prefixLength) {

    static CidrBlock parse(String cidr) {
      String[] parts = cidr.split("/", -1);
      if (parts.length != 2) {
        throw new IllegalArgumentException("Invalid CIDR: " + cidr);
      }
      try {
        byte[] addr = InetAddress.getByName(parts[0]).getAddress();
        int prefix = Integer.parseInt(parts[1]);
        int maxPrefix = addr.length * 8;
        if (prefix < 0 || prefix > maxPrefix) {
          throw new IllegalArgumentException("Invalid CIDR prefix length: " + cidr);
        }
        return new CidrBlock(addr, prefix);
      } catch (UnknownHostException | NumberFormatException ex) {
        throw new IllegalArgumentException("Invalid CIDR: " + cidr, ex);
      }
    }

    boolean matches(byte[] candidate) {
      if (candidate.length != networkBytes.length) {
        return false;
      }
      int fullBytes = prefixLength / 8;
      int remainingBits = prefixLength % 8;
      for (int i = 0; i < fullBytes; i++) {
        if (candidate[i] != networkBytes[i]) {
          return false;
        }
      }
      if (remainingBits > 0) {
        int mask = (0xFF << (8 - remainingBits)) & 0xFF;
        return (candidate[fullBytes] & mask) == (networkBytes[fullBytes] & mask);
      }
      return true;
    }
  }
}
