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

The Gradle distribution checksum is pinned in `backend/gradle/wrapper/gradle-wrapper.properties` (`distributionSha256Sum`) and must be updated together with the Gradle version.
