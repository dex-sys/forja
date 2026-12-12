package forja.protocol;

/**
 * Parameters of {@code initialize}.
 *
 * @param protocolVersion protocol version spoken by the app ({@code MAJOR.MINOR})
 * @param client app name and version, optional
 */
public record InitializeParams(String protocolVersion, ClientInfo client) {}
