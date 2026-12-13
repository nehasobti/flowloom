package io.flowloom.security.identity;

import java.util.Optional;

public interface UserRepository {

  User create(NewUser newUser);

  Optional<User> findByEmail(EmailAddress email);
}
