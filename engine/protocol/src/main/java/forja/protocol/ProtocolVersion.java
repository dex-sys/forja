package forja.protocol;

import java.util.Objects;
import java.util.regex.Pattern;

/**
 * Versión del protocolo entre la app y el motor ({@code MAJOR.MINOR}).
 *
 * <p>Dos extremos son compatibles si comparten la versión mayor; la menor solo añade métodos o
 * campos opcionales. Debe coincidir con {@code app/src/shared/protocol.ts}.
 */
public record ProtocolVersion(int major, int minor) implements Comparable<ProtocolVersion> {

    /** Versión que habla este motor. */
    public static final ProtocolVersion CURRENT = new ProtocolVersion(0, 1);

    private static final Pattern FORMAT = Pattern.compile("(0|[1-9]\\d{0,4})\\.(0|[1-9]\\d{0,4})");

    public ProtocolVersion {
        if (major < 0 || minor < 0) {
            throw new IllegalArgumentException("Versión negativa: " + major + "." + minor);
        }
    }

    /**
     * Interpreta una cadena {@code MAJOR.MINOR}.
     *
     * @throws IllegalArgumentException si el formato no es válido
     */
    public static ProtocolVersion parse(String text) {
        Objects.requireNonNull(text, "text");
        var m = FORMAT.matcher(text);
        if (!m.matches()) {
            throw new IllegalArgumentException("Versión de protocolo no válida: '" + text + "'");
        }
        return new ProtocolVersion(Integer.parseInt(m.group(1)), Integer.parseInt(m.group(2)));
    }

    /** {@code true} si este extremo puede hablar con {@code other}. */
    public boolean isCompatibleWith(ProtocolVersion other) {
        return major == other.major;
    }

    @Override
    public int compareTo(ProtocolVersion o) {
        return major != o.major ? Integer.compare(major, o.major) : Integer.compare(minor, o.minor);
    }

    @Override
    public String toString() {
        return major + "." + minor;
    }
}
