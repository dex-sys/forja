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
 * @param reactNative what its JavaScript is, if it is a React Native app (S3-14); else null
 * @param leftOut the code of the APK that is not here, if any (#240); else null
 */
public record ProjectSummary(
        String name,
        long sizeBytes,
        String sha256,
        int classCount,
        long loadMillis,
        String jadxVersion,
        ReactNative reactNative,
        LeftOutCode leftOut) {}
