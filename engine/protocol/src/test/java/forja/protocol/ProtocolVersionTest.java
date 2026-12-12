package forja.protocol;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatIllegalArgumentException;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

class ProtocolVersionTest {

    @Test
    void parsesAndPrintsRoundTrip() {
        assertThat(ProtocolVersion.parse("2.13")).isEqualTo(new ProtocolVersion(2, 13));
        assertThat(ProtocolVersion.parse("0.1")).hasToString("0.1");
    }

    @ParameterizedTest
    @ValueSource(
            strings = {"", "1", "1.", ".1", "1.2.3", "01.2", "a.b", "-1.0", "1.0 ", "999999.0"})
    void rejectsMalformedVersions(String text) {
        assertThatIllegalArgumentException().isThrownBy(() -> ProtocolVersion.parse(text));
    }

    @Test
    void compatibleOnlyWithinSameMajor() {
        var v = new ProtocolVersion(1, 4);
        assertThat(v.isCompatibleWith(new ProtocolVersion(1, 0))).isTrue();
        assertThat(v.isCompatibleWith(new ProtocolVersion(1, 9))).isTrue();
        assertThat(v.isCompatibleWith(new ProtocolVersion(2, 4))).isFalse();
        assertThat(v.isCompatibleWith(new ProtocolVersion(0, 4))).isFalse();
    }

    @Test
    void ordersByMajorThenMinor() {
        assertThat(ProtocolVersion.parse("1.10")).isGreaterThan(ProtocolVersion.parse("1.9"));
        assertThat(ProtocolVersion.parse("2.0")).isGreaterThan(ProtocolVersion.parse("1.99"));
    }
}
