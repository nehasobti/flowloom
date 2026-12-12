# ADR 0001: Monorepo Layout and Gradle Multi-Module Backend

- Status: Accepted
- Date: 2026-12-12

## Context

Flowloom combines a Java 21 backend (API and worker processes, graph execution engine, expression language, integration nodes, persistence, and security) with a Next.js frontend, a real-time co-editing service, a sandboxed code runner, and deployment assets. To keep boundaries clear and enforce strict separation between domain logic and infrastructure frameworks from day one, the backend needs a well-defined multi-module Gradle structure with shared build conventions.

## Decision

1. **Monorepo layout:** Top-level directories are reserved for `backend/`, `web/`, `collab/`, `sandbox/`, and `deploy/`, created only as each phase introduces them.
2. **Backend Gradle modules (12 modules under `backend/`):**
   - Domain modules: `engine-core`, `expression`, `node-sdk`
   - Node implementation modules: `nodes-core`, `nodes-google`, `nodes-slack`, `nodes-hubspot`, `nodes-ai`
   - Infrastructure modules: `persistence`, `security`
   - Application entrypoints: `app-api`, `app-worker`
3. **Shared convention plugin (`backend/build-logic/`):** An included Kotlin DSL build provides the `flowloom.java-conventions` plugin, configuring `java-library`, Java 21 toolchain, UTF-8 encoding, `-Xlint:all` and `-Werror`, JUnit Platform test execution, Spotless formatting (`google-java-format` for Java and `ktlint` for `*.gradle.kts`), and coordinates (`io.flowloom`, `0.1.0-SNAPSHOT`). All tool and library versions live in `backend/gradle/libs.versions.toml`.
4. **Hexagonal boundary rule:** `engine-core`, `expression`, and `node-sdk` must never import Spring, database, or HTTP framework code.

## Consequences

- Every backend module compiles and formats under identical rules without duplicating Gradle configuration.
- Domain modules remain fast to test in isolation and decoupled from Spring Boot or database libraries.
- Adding a new integration or application entrypoint only requires applying `flowloom.java-conventions` and declaring explicit module dependencies.
