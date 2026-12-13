package forja.server;

import static java.nio.charset.StandardCharsets.UTF_8;
import static org.assertj.core.api.Assertions.assertThat;

import com.google.gson.Gson;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import forja.protocol.ErrorCodes;
import forja.protocol.ProtocolVersion;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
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
                .isEqualTo(ProtocolVersion.CURRENT.toString());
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
    void jvmLogMessagesDoNotReachStdout() throws Exception {
        // A missing CDS archive makes the JVM itself log "[error][cds] ..." at startup,
        // which goes to stdout unless the engine's -Xlog flags redirect it.
        Process p = start("-XX:SharedArchiveFile=" + tmp.resolve("missing.jsa"), "-Xshare:auto");
        var stdout = CompletableFuture.supplyAsync(() -> readAll(p));
        try (OutputStream in = p.getOutputStream()) {
            send(in, INIT);
        }

        assertThat(p.waitFor(20, TimeUnit.SECONDS)).as("engine exited").isTrue();
        assertThat(parseFrames(stdout.get(5, TimeUnit.SECONDS))).hasSize(1);
        assertThat(Files.readString(tmp.resolve("stderr.log"))).contains("[cds]");
    }

    @Test
    void decompilingKeepsStdoutClean() throws Exception {
        // jadx logs a lot while loading and decompiling: all of it must stay off stdout.
        Process p = start();
        String path = new Gson().toJson(ProjectServiceTest.hello().toString());
        var frames = new ArrayList<JsonObject>();
        try (OutputStream in = p.getOutputStream();
                InputStream out = p.getInputStream()) {
            send(in, INIT);
            frames.add(readFrame(out));
            send(in, request(2, "project/open", "{\"path\":" + path + "}"));
            frames.add(readFrame(out));
            send(in, request(3, "class/code", "{\"classId\":\"Lcom/forja/hello/Hello;\"}"));
            frames.add(readFrame(out));
            send(in, request(4, "shutdown", "null"));
            send(in, "{\"jsonrpc\":\"2.0\",\"method\":\"exit\"}");
            frames.addAll(parseFrames(out.readAllBytes()));
        }

        assertThat(p.waitFor(20, TimeUnit.SECONDS)).as("engine exited").isTrue();
        assertThat(frames).extracting(f -> f.get("id").getAsInt()).containsExactly(1, 2, 3, 4);
        assertThat(frames).allSatisfy(f -> assertThat(f.has("error")).as(f.toString()).isFalse());
        var code = frames.get(2).getAsJsonObject("result");
        assertThat(code.get("code").getAsString()).contains("class Hello");
        assertThat(code.getAsJsonArray("annotations").get(0).isJsonArray())
                .as("annotations travel as tuples")
                .isTrue();
        assertThat(Files.readString(tmp.resolve("stderr.log"))).contains("Opened Hello.smali");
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

    /** Same JVM flags as the app (locate.ts) and bin/forja-engine, plus {@code extraJvmArgs}. */
    private Process start(String... extraJvmArgs) throws IOException {
        var cmd = new ArrayList<String>();
        cmd.add(ProcessHandle.current().info().command().orElse("java"));
        cmd.addAll(List.of("-Xlog:disable", "-Xlog:all=warning:stderr"));
        cmd.addAll(List.of(extraJvmArgs));
        cmd.addAll(
                List.of(
                        "-cp",
                        System.getProperty("java.class.path"),
                        StdoutNoiseMain.class.getName()));
        return new ProcessBuilder(cmd).redirectError(tmp.resolve("stderr.log").toFile()).start();
    }

    private static String request(int id, String method, String params) {
        return "{\"jsonrpc\":\"2.0\",\"id\":%d,\"method\":\"%s\",\"params\":%s}"
                .formatted(id, method, params);
    }

    /** Reads exactly one frame, strictly, without waiting for the end of the stream. */
    private static JsonObject readFrame(InputStream out) throws IOException {
        var header = new ByteArrayOutputStream();
        while (!header.toString(UTF_8).endsWith("\r\n\r\n")) {
            int b = out.read();
            assertThat(b).as("stdout ended inside a header").isNotNegative();
            header.write(b);
        }
        var m = HEADER.matcher(header.toString(UTF_8));
        assertThat(m.matches()).as("valid header: %s", header).isTrue();
        byte[] body = out.readNBytes(Integer.parseInt(m.group(1)));
        return JsonParser.parseString(new String(body, UTF_8)).getAsJsonObject();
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
