package forja.protocol;

/**
 * What was opened.
 *
 * @param name file name, without the directory
 * @param sizeBytes file size
 * @param sha256 hex SHA-256 of the file (identifies the APK in a project file, ADR-0004)
 * @param classCount top-level classes
 * @param loadMillis time spent opening it, for the progress screen and benchmarks
 * @param jadxVersion version of jadx-core that decompiles it
 */
public record ProjectSummary(
        String name,
        long sizeBytes,
        String sha256,
        int classCount,
        long loadMillis,
        String jadxVersion) {}
