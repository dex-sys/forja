package forja.protocol;

/**
 * Params of {@code project/open}.
 *
 * @param path absolute path of the APK, DEX, JAR or AAR on this machine
 * @param progressToken token for {@code $/progress}, or {@code null}
 * @param options how jadx decompiles it; {@code null} for {@link JadxOptions#DEFAULTS}
 */
public record OpenProjectParams(String path, String progressToken, JadxOptions options) {

    public OpenProjectParams(String path, String progressToken) {
        this(path, progressToken, null);
    }
}
