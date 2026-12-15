package io.flowloom.security.identity;

import java.util.Optional;

public interface UserRepository {

  User create(NewUser newUser);

  Optional<User> findById(UserId id);

  Optional<User> findByEmail(EmailAddress email);

  Optional<StoredCredentials> findCredentialsByEmail(EmailAddress email);
}
