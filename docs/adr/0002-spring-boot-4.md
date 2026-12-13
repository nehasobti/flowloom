# ADR 0002: Spring Boot 4 and Gradle Native BOM Management

- Status: Accepted
- Date: 2026-12-12

## Context

The technical specification mentions Spring Boot 3, while the repository rules require adopting the latest stable version of every library when it is first added. Spring Boot 4.2.0 is the current stable release on Maven Central and requires Java 17+ (Flowloom targets Java 21). In addition, Gradle natively supports importing Maven BOMs via `platform(...)`, making the third-party `io.spring.dependency-management` plugin unnecessary.

## Decision

1. **Spring Boot 4.x:** Adopt Spring Boot `4.2.0` (the latest stable 4.x release) and use the modular Spring Boot 4 starters (such as `spring-boot-starter-webmvc`, `spring-boot-starter-actuator`, and `spring-boot-starter-webmvc-test`).
2. **Gradle `platform(...)` for BOM import:** Import `org.springframework.boot:spring-boot-dependencies` via Gradle's native `platform(...)` dependency rather than applying `io.spring.dependency-management`.
3. **Scope of Spring Boot:** Only application and framework-adapter modules (starting with `app-api`) depend on Spring Boot. Domain modules (`engine-core`, `expression`, `node-sdk`) remain free of Spring dependencies.

## Consequences

- Flowloom starts on the current major generation of Spring Boot without a future 3-to-4 migration.
- Dependency resolution uses standard Gradle conflict resolution and version catalogs without extra plugin indirection.
- Starter artifact names follow Spring Boot 4 conventions and must be verified against the Spring Boot 4 reference documentation when adding new capabilities.
