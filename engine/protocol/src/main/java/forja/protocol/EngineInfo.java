package forja.protocol;

/**
 * Engine details for the About screen and for diagnostics.
 *
 * @param version engine version
 * @param javaVersion version of the JVM running the engine
 * @param pid process id
 */
public record EngineInfo(String version, String javaVersion, long pid) {}
