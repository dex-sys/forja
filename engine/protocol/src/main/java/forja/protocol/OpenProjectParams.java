package forja.protocol;

/**
 * Params of {@code project/open}.
 *
 * @param path absolute path of the APK, DEX, JAR or AAR on this machine
 * @param progressToken token for {@code $/progress}, or {@code null}
 */
public record OpenProjectParams(String path, String progressToken) {}
