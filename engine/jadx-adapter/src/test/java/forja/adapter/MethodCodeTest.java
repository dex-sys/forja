package forja.adapter;

import static org.assertj.core.api.Assertions.assertThat;

import jadx.api.JadxArgs;
import jadx.api.JadxDecompiler;
import jadx.core.dex.nodes.MethodNode;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

class MethodCodeTest {
    private static final String SMALI =
            """
            .class public La/A;
            .super Ljava/lang/Object;

            .method public static m(II)I
                .registers 4
                const/4 v0, 0x1
                add-int v0, v0, p0
                mul-int v0, v0, p1
                return v0
            .end method
            """;

    /** A trace may read a method while jadx, in another thread, is half way through it (#192). */
    @Test
    void doesNotMoveTheReaderJadxIsUsing(@TempDir Path dir) throws Exception {
        var args = new JadxArgs();
        args.setInputFile(Files.writeString(dir.resolve("A.smali"), SMALI).toFile());
        args.setOutDir(dir.resolve("out").toFile());
        try (var jadx = new JadxDecompiler(args)) {
            jadx.load();
            MethodNode mth = jadx.getRoot().resolveRawClass("a.A").searchMethodByShortId("m(II)I");
            assertThat(opcodes(mth, () -> {})).hasSize(4);
            assertThat(opcodes(mth, () -> new MethodCode(mth))).isEqualTo(opcodes(mth, () -> {}));
            assertThat(new MethodCode(mth).paramRegs).containsExactly(2, 3);
        }
    }

    /** What jadx reads of {@code mth}, with {@code between} run after each instruction. */
    private static List<String> opcodes(MethodNode mth, Runnable between) {
        var out = new ArrayList<String>();
        mth.getCodeReader()
                .visitInstructions(insn -> {
                    insn.decode();
                    out.add(insn.getOffset() + " " + insn.getOpcode());
                    between.run();
                });
        return out;
    }
}
