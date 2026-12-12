package forja.server;

import forja.protocol.ProtocolVersion;

/** Punto de entrada del motor. El servidor JSON-RPC llega con S1-04. */
public final class Main {
    private Main() {}

    public static void main(String[] args) {
        // stdout queda reservado al canal JSON-RPC (ADR-0001): todo diagnóstico va a stderr.
        System.err.println("forja-engine, protocolo " + ProtocolVersion.CURRENT);
    }
}
