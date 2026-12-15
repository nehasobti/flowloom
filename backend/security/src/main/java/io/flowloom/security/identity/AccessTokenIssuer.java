package io.flowloom.security.identity;

public interface AccessTokenIssuer {

  AccessToken issue(User user);
}
