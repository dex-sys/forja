package forja.server;

import static java.nio.charset.StandardCharsets.UTF_8;
import static org.assertj.core.api.Assertions.assertThat;

import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import forja.protocol.ErrorCodes;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import java.util.regex.Pattern;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/** Runs the engine as a real child process, like the app does. */
class EngineProcessTest {

    private static final String INIT =
            """
            {"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"0.1",\
            "client":{"name":"process-test","version":"0"}}}\
            """;

    @TempDir Path tmp;

    @Test
    void stdoutCarriesOnlyJsonRpcFrames() throws Exception {
        Process p = start();
        var stdout = CompletableFuture.supplyAsync(() -> readAll(p));
        try (OutputStream in = p.getOutputStream()) {
            send(in, INIT);
            send(in, "{\"jsonrpc\":\"2.0\",\"id\":2,\"method\":\"nope\"}");
            send(in, "{\"jsonrpc\":\"2.0\",\"id\":3,\"method\":\"shutdown\"}");
            send(in, "{\"jsonrpc\":\"2.0\",\"method\":\"exit\"}");
        }

        assertThat(p.waitFor(20, TimeUnit.SECONDS)).as("engine exited").isTrue();
        assertThat(p.exitValue()).isZero();

        List<JsonObject> frames = parseFrames(stdout.get(5, TimeUnit.SECONDS));
        assertThat(frames).extracting(f -> f.get("id").getAsInt()).containsExactly(1, 2, 3);
        assertThat(frames.get(0).getAsJsonObject("result").get("protocolVersion").getAsString())
                .isEqualTo("0.1");
        assertThat(frames.get(1).getAsJsonObject("error").get("code").getAsInt())
                .isEqualTo(ErrorCodes.METHOD_NOT_FOUND);
        assertThat(frames.get(2).has("error")).isFalse();

        String stderr = Files.readString(tmp.resolve("stderr.log"));
        assertThat(stderr)
                .as("System.out output and logs end up on stderr")
                .contains(StdoutNoiseMain.NOISE)
                .contains("Session started: client process-test");
    }

    @Test
    void exitsWhenStdinIsClosed() throws Exception {
        Process p = start();
        var stdout = CompletableFuture.supplyAsync(() -> readAll(p));
        OutputStream in = p.getOutputStream();
        send(in, INIT);
        in.close(); // what happens if the app dies

        assertThat(p.waitFor(10, TimeUnit.SECONDS)).as("engine exited").isTrue();
        assertThat(p.exitValue()).as("no shutdown was requested").isEqualTo(1);
        assertThat(parseFrames(stdout.get(5, TimeUnit.SECONDS))).hasSize(1);
    }

    private Process start() throws IOException {
        String java = ProcessHandle.current().info().command().orElse("java");
        return new ProcessBuilder(
                        java,
                        "-cp",
                        System.getProperty("java.class.path"),
                        StdoutNoiseMain.class.getName())
                .redirectError(tmp.resolve("stderr.log").toFile())
                .start();
    }

    private static void send(OutputStream in, String json) throws IOException {
        byte[] body = json.getBytes(UTF_8);
        in.write(("Content-Length: " + body.length + "\r\n\r\n").getBytes(UTF_8));
        in.write(body);
        in.flush();
    }

    private static byte[] readAll(Process p) {
        try {
            return p.getInputStream().readAllBytes();
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
    }

    private static final Pattern HEADER =
            Pattern.compile("Content-Length: (\\d+)\r\n(?:Content-Type: [^\r\n]*\r\n)?\r\n");

    /** Parses the whole stdout as frames; fails on any byte that is not part of a frame. */
    static List<JsonObject> parseFrames(byte[] out) {
        var frames = new ArrayList<JsonObject>();
        int pos = 0;
        while (pos < out.length) {
            // Headers are ASCII; read up to the blank line and match them strictly.
            int end = indexOf(out, "\r\n\r\n".getBytes(UTF_8), pos);
            assertThat(end).as("frame header at byte %d", pos).isNotNegative();
            String header = new String(out, pos, end + 4 - pos, UTF_8);
            var m = HEADER.matcher(header);
            assertThat(m.matches()).as("valid header: %s", header).isTrue();
            int length = Integer.parseInt(m.group(1));
            int bodyStart = end + 4;
            assertThat(bodyStart + length).isLessThanOrEqualTo(out.length);
            String body = new String(out, bodyStart, length, UTF_8);
            frames.add(JsonParser.parseString(body).getAsJsonObject());
            pos = bodyStart + length;
        }
        return frames;
    }

    private static int indexOf(byte[] data, byte[] needle, int from) {
        outer:
        for (int i = from; i <= data.length - needle.length; i++) {
            for (int j = 0; j < needle.length; j++) {
                if (data[i + j] != needle[j]) continue outer;
            }
            return i;
        }
        return -1;
    }
}
