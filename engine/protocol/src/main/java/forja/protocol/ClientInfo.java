package forja.protocol;

/** Who is connecting to the engine (for diagnostics in the logs only). */
public record ClientInfo(String name, String version) {}
