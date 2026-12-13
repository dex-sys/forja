package forja.contract;

import static org.assertj.core.api.Assertions.assertThat;

import forja.adapter.JadxProject;
import forja.adapter.OpenListener;
import forja.protocol.CodeAnnotation;
import forja.protocol.NodeKind;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/**
 * Generated code (protobuf, R classes) has classes with tens of thousands of symbols and hundreds
 * of enums inside. The enum values are found in the code on every {@code class/code}, the cached
 * ones too, so that search has to stay linear in the size of the code.
 */
class BigEnumContractTest {

    private static final String OUTER = "Lbig/Proto;";
    private static final int FIELDS = 60_000;
    private static final int ENUMS = 300;
    private static final int VALUES = 30;

    @TempDir Path tmp;

    @Test
    void enumValuesInAHugeClassAreFoundQuickly() throws Exception {
        List<Path> files = new ArrayList<>();
        files.add(Files.writeString(tmp.resolve("Proto.smali"), outer()));
        for (int e = 0; e < ENUMS; e++) {
            files.add(Files.writeString(tmp.resolve("Proto$E" + e + ".smali"), inner(e)));
        }
        try (var project =
                JadxProject.open(files, JadxProject.Options.defaults(), OpenListener.NONE)) {
            project.classCode(OUTER); // decompiles it; the code is cached from here on
            long start = System.nanoTime();
            var r = project.classCode(OUTER);
            long millis = (System.nanoTime() - start) / 1_000_000;
            // Shown in the test report, to compare with the bound below.
            System.out.printf(
                    "cached class/code: %d ms, %d annotations%n", millis, r.annotations().size());

            List<CodeAnnotation> values =
                    r.annotations().stream()
                            .filter(a -> a.declaration() && a.kind().equals(NodeKind.CONSTANT))
                            .filter(a -> a.nodeId().contains("$E"))
                            .toList();
            assertThat(values).hasSize(ENUMS * VALUES);
            for (CodeAnnotation a : values) {
                String id = a.nodeId();
                String name = id.substring(id.indexOf("->") + 2, id.indexOf(':'));
                assertThat(r.code().substring(a.start(), a.end())).isEqualTo(name);
            }
            // Quadratic, this took seconds; linear, tens of milliseconds. Wide for a slow CI.
            assertThat(millis).as("class/code of the cached class").isLessThan(1_000);
        }
    }

    /** {@code class Proto { static final int F0, F1, …; enum E0 {…} … }}. */
    private static String outer() {
        var s = new StringBuilder();
        s.append(".class public final ").append(OUTER).append("\n");
        s.append(".super Ljava/lang/Object;\n.source \"Proto.java\"\n\n");
        s.append(".annotation system Ldalvik/annotation/MemberClasses;\n    value = {\n");
        for (int e = 0; e < ENUMS; e++) {
            s.append("        ").append(enumId(e)).append(e + 1 < ENUMS ? ",\n" : "\n");
        }
        s.append("    }\n.end annotation\n\n");
        for (int f = 0; f < FIELDS; f++) {
            s.append(".field public static final F")
                    .append(f)
                    .append(":I = 0x")
                    .append(Integer.toHexString(f))
                    .append("\n");
        }
        return s.toString();
    }

    private static String enumId(int e) {
        return "Lbig/Proto$E" + e + ";";
    }

    /** {@code enum E<e> { V0, V1, … }}, as d8 compiles it. */
    private static String inner(int e) {
        String cls = enumId(e);
        var s = new StringBuilder();
        s.append(".class public final enum ").append(cls).append("\n");
        s.append(".super Ljava/lang/Enum;\n.source \"Proto.java\"\n\n");
        s.append(".annotation system Ldalvik/annotation/EnclosingClass;\n    value = ")
                .append(OUTER)
                .append("\n.end annotation\n\n");
        s.append(
                        ".annotation system Ldalvik/annotation/InnerClass;\n"
                                + "    accessFlags = 0x4019\n"
                                + "    name = \"E")
                .append(e)
                .append("\"\n.end annotation\n\n");
        s.append(
                        ".annotation system Ldalvik/annotation/Signature;\n"
                                + "    value = {\n"
                                + "        \"Ljava/lang/Enum<\",\n"
                                + "        \"")
                .append(cls)
                .append("\",\n        \">;\"\n    }\n.end annotation\n\n");
        s.append(".field private static final synthetic $VALUES:[").append(cls).append("\n\n");
        for (int v = 0; v < VALUES; v++) {
            s.append(".field public static final enum V")
                    .append(v)
                    .append(":")
                    .append(cls)
                    .append("\n");
        }
        s.append("\n.method static constructor <clinit>()V\n    .registers 4\n");
        for (int v = 0; v < VALUES; v++) {
            s.append("    new-instance v0, ").append(cls).append("\n");
            s.append("    const-string v1, \"V").append(v).append("\"\n");
            s.append("    const v2, ").append(v).append("\n");
            s.append("    invoke-direct {v0, v1, v2}, ")
                    .append(cls)
                    .append("-><init>(Ljava/lang/String;I)V\n");
            s.append("    sput-object v0, ")
                    .append(cls)
                    .append("->V")
                    .append(v)
                    .append(":")
                    .append(cls)
                    .append("\n");
        }
        s.append("    const v0, ").append(VALUES).append("\n");
        s.append("    new-array v0, v0, [").append(cls).append("\n");
        for (int v = 0; v < VALUES; v++) {
            s.append("    sget-object v1, ")
                    .append(cls)
                    .append("->V")
                    .append(v)
                    .append(":")
                    .append(cls)
                    .append("\n");
            s.append("    const v2, ").append(v).append("\n");
            s.append("    aput-object v1, v0, v2\n");
        }
        s.append("    sput-object v0, ").append(cls).append("->$VALUES:[").append(cls).append("\n");
        s.append("    return-void\n.end method\n\n");
        s.append(".method private constructor <init>(Ljava/lang/String;I)V\n    .registers 3\n");
        s.append(
                "    .annotation system Ldalvik/annotation/Signature;\n"
                        + "        value = {\n"
                        + "            \"()V\"\n"
                        + "        }\n"
                        + "    .end annotation\n");
        s.append(
                "    invoke-direct {p0, p1, p2}, Ljava/lang/Enum;-><init>(Ljava/lang/String;I)V\n");
        s.append("    return-void\n.end method\n\n");
        s.append(".method public static values()[").append(cls).append("\n    .registers 1\n");
        s.append("    sget-object v0, ").append(cls).append("->$VALUES:[").append(cls).append("\n");
        s.append("    invoke-virtual {v0}, [").append(cls).append("->clone()Ljava/lang/Object;\n");
        s.append("    move-result-object v0\n    check-cast v0, [").append(cls).append("\n");
        s.append("    return-object v0\n.end method\n");
        return s.toString();
    }
}
