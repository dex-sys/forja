package forja.protocol;

import java.util.Objects;
import java.util.regex.Pattern;

/**
 * Protocol version between the app and the engine ({@code MAJOR.MINOR}).
 *
 * <p>Two endpoints are compatible when they share the major version; a minor version only adds
 * methods or optional fields. Must match {@code app/src/shared/protocol.ts}.
 */
public record ProtocolVersion(int major, int minor) implements Comparable<ProtocolVersion> {

    /** The version this engine speaks. */
    public static final ProtocolVersion CURRENT = new ProtocolVersion(0, 10);

    private static final Pattern FORMAT = Pattern.compile("(0|[1-9]\\d{0,4})\\.(0|[1-9]\\d{0,4})");

    public ProtocolVersion {
        if (major < 0 || minor < 0) {
            throw new IllegalArgumentException("Negative version: " + major + "." + minor);
        }
    }

    /**
     * Parses a {@code MAJOR.MINOR} string.
     *
     * @throws IllegalArgumentException if the format is invalid
     */
    public static ProtocolVersion parse(String text) {
        Objects.requireNonNull(text, "text");
        var m = FORMAT.matcher(text);
        if (!m.matches()) {
            throw new IllegalArgumentException("Invalid protocol version: '" + text + "'");
        }
        return new ProtocolVersion(Integer.parseInt(m.group(1)), Integer.parseInt(m.group(2)));
    }

    /** {@code true} if this endpoint can talk to {@code other}. */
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
