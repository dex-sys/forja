package forja.protocol;

/** Result of {@code initialize}: the engine's protocol version and details. */
public record InitializeResult(String protocolVersion, EngineInfo engine) {}
