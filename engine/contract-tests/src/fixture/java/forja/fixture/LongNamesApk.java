package forja.fixture;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Map;

/**
 * An APK with names of over 4,096 characters (#189), as one made to be hard to read may have: a
 * class, a method that takes one and another that takes 15, and a file. Usage: {@code LongNamesApk
 * <out.apk> <resources dir>}.
 */
public final class LongNamesApk {
    private static final int LENGTH = 5_000;

    private LongNamesApk() {}

    public static void main(String[] args) throws Exception {
        String type = "Lcom/forja/names/Hidden" + "x".repeat(LENGTH) + ";";
        String hidden =
                """
                .class public %1$s
                .super Ljava/lang/Object;

                .method public static payload(Ljava/lang/String;)Ljava/lang/String;
                    .registers 2
                    invoke-virtual {p0}, Ljava/lang/String;->trim()Ljava/lang/String;
                    move-result-object v0
                    return-object v0
                .end method
                """
                        .formatted(type);
        String caller =
                """
                .class public Lcom/forja/names/Caller;
                .super Ljava/lang/Object;

                .method public static start(%1$sLjava/lang/String;)Ljava/lang/String;
                    .registers 3
                    invoke-static {p1}, %1$s->payload(Ljava/lang/String;)Ljava/lang/String;
                    move-result-object v0
                    return-object v0
                .end method
                """
                                .formatted(type)
                        // Its id is over 70,000: a project keeps no notes on it.
                        + """

                        .method public static tooMuch(%s)V
                            .registers 15
                            return-void
                        .end method
                        """
                                .formatted(type.repeat(15));
        Path smali = Files.createTempDirectory("forja-long-names");
        Path first = smali.resolve("Hidden.smali");
        Path second = smali.resolve("Caller.smali");
        try {
            Files.writeString(first, hidden);
            Files.writeString(second, caller);
            FixtureApk.build(
                    Path.of(args[0]),
                    Path.of(args[1]),
                    List.of(first.toString(), second.toString()),
                    Map.of(
                            "assets/long" + "y".repeat(LENGTH) + ".txt",
                            "A file with a long name.\n".getBytes(StandardCharsets.UTF_8)));
        } finally {
            Files.deleteIfExists(first);
            Files.deleteIfExists(second);
            Files.deleteIfExists(smali);
        }
    }
}
