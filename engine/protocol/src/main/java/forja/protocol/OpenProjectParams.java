package forja.protocol;

/**
 * Params of {@code project/open}.
 *
 * @param path absolute path of the APK, DEX, JAR or AAR on this machine
 * @param progressToken token for {@code $/progress}, or {@code null}
 * @param options how jadx decompiles it; {@code null} for {@link JadxOptions#DEFAULTS}
 * @param cacheDir absolute path of the folder where the code searched is kept between sessions
 *     (S3-08), in one inside named by the APK's SHA-256; {@code null} to keep nothing on disk
 */
public record OpenProjectParams(
        String path, String progressToken, JadxOptions options, String cacheDir) {

    public OpenProjectParams(String path, String progressToken) {
        this(path, progressToken, null);
    }

    public OpenProjectParams(String path, String progressToken, JadxOptions options) {
        this(path, progressToken, options, null);
    }
}
