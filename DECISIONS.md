# Technology and Version Decisions

All backend versions are managed centrally in `backend/gradle/libs.versions.toml` (and the Gradle wrapper version in `backend/gradle/wrapper/gradle-wrapper.properties`).

| Tool / Plugin / Library | Version | Date Checked | Official Source |
| --- | --- | --- | --- |
| Java (Toolchain) | 21 | 2026-12-12 | https://adoptium.net/ / https://openjdk.org/projects/jdk/21/ |
| Gradle Wrapper | 9.9.4 | 2026-12-12 | https://services.gradle.org/distributions/gradle-9.9.4-bin.zip |
| JUnit (`org.junit:junit-bom`) | 6.1.3 | 2026-12-12 | https://github.com/junit-team/junit-framework/releases/tag/r6.1.3 |
| Spotless Gradle Plugin (`com.diffplug.spotless`) | 8.12.0 | 2026-12-12 | https://github.com/diffplug/spotless/releases/tag/gradle/8.12.0 |
| google-java-format | 2.0.0 | 2026-12-12 | https://github.com/google/google-java-format/releases/tag/v2.0.0 |
| ktlint | 1.8.0 | 2026-12-12 | https://github.com/ktlint/ktlint/releases/tag/1.8.0 (latest release under `com.pinterest.ktlint` coordinates supported by Spotless 8.12.0; ktlint 2.0.0 changed Maven coordinates) |
| `actions/checkout` | v7.0.1 (`3d3c42e5aac5ba805825da76410c181273ba90b1`) | 2026-12-12 | https://github.com/actions/checkout/releases/tag/v7.0.1 |
| `actions/setup-java` | v6.3.0 (`d1374f8ac74474200d16ef8ecee22c7ae7a51880`) | 2026-12-12 | https://github.com/actions/setup-java/releases/tag/v6.3.0 |
| `gradle/actions/setup-gradle` | v6.5.0 (`e8fca55a592a1b6a1217db26eec54c8faaf5aceb`) | 2026-12-12 | https://github.com/gradle/actions/releases/tag/v6.5.0 |
| Spring Boot (`org.springframework.boot` plugin & BOM) | 4.2.0 | 2026-12-12 | https://github.com/spring-projects/spring-boot/releases/tag/v4.2.0 |
| PostgreSQL (official Docker image) | `postgres:18.7` | 2026-12-13 | https://www.postgresql.org/docs/release/18.7/ and https://hub.docker.com/_/postgres |
| Flyway (`flyway-core`, `flyway-database-postgresql`) | 12.11.0 (from Spring Boot 4.2.0 BOM) | 2026-12-13 | https://repo1.maven.org/maven2/org/springframework/boot/spring-boot-dependencies/4.2.0/spring-boot-dependencies-4.2.0.pom |
| PostgreSQL JDBC Driver (`org.postgresql:postgresql`) | 42.7.14 (from Spring Boot 4.2.0 BOM) | 2026-12-13 | https://repo1.maven.org/maven2/org/springframework/boot/spring-boot-dependencies/4.2.0/spring-boot-dependencies-4.2.0.pom |
| Testcontainers (`testcontainers-postgresql`, `testcontainers-junit-jupiter`) | 2.0.5 (from Spring Boot 4.2.0 BOM) | 2026-12-13 | https://repo1.maven.org/maven2/org/springframework/boot/spring-boot-dependencies/4.2.0/spring-boot-dependencies-4.2.0.pom |
| Bouncy Castle (`org.bouncycastle:bcprov-jdk18on`) | 1.87 | 2026-12-13 | https://repo1.maven.org/maven2/org/bouncycastle/bcprov-jdk18on/maven-metadata.xml |
| Spring Security Crypto (`org.springframework.security:spring-security-crypto`) | 7.2.0 (from Spring Boot 4.2.0 BOM) | 2026-12-13 | https://repo1.maven.org/maven2/org/springframework/boot/spring-boot-dependencies/4.2.0/spring-boot-dependencies-4.2.0.pom |
| Spring JDBC (`org.springframework:spring-jdbc`) | 7.1.0 (from Spring Boot 4.2.0 BOM) | 2026-12-13 | https://repo1.maven.org/maven2/org/springframework/boot/spring-boot-dependencies/4.2.0/spring-boot-dependencies-4.2.0.pom |
| Spring Boot Security Starter (`spring-boot-starter-security`, `spring-boot-starter-security-test`) | 4.2.0 (Spring Security 7.2.0, from Spring Boot 4.2.0 BOM) | 2026-12-15 | https://repo1.maven.org/maven2/org/springframework/boot/spring-boot-dependencies/4.2.0/spring-boot-dependencies-4.2.0.pom |
| Spring Boot OAuth2 Resource Server Starter (`spring-boot-starter-security-oauth2-resource-server`) | 4.2.0 (Spring Security 7.2.0, from Spring Boot 4.2.0 BOM) | 2026-12-15 | https://repo1.maven.org/maven2/org/springframework/boot/spring-boot-dependencies/4.2.0/spring-boot-dependencies-4.2.0.pom |

The Gradle distribution checksum is pinned in `backend/gradle/wrapper/gradle-wrapper.properties` (`distributionSha256Sum`) and must be updated together with the Gradle version.

The PostgreSQL image tag (`postgres:18.7`) appears in `deploy/compose.yaml` and in `backend/persistence/src/testFixtures/java/io/flowloom/persistence/PostgresTestImages.java` and must be updated together.
