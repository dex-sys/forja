package forja.adapter;

import static org.assertj.core.api.Assertions.assertThat;

import forja.protocol.NodeKind;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Random;
import org.junit.jupiter.api.Test;

/**
 * S2-05's budget: a search answers in under 50 ms with 50 000 classes. The index here is made up:
 * 50 000 classes of 12 members each, half named like an app's code and half obfuscated, as an APK
 * of that size is (650 000 names in all).
 */
class SymbolIndexSpeedTest {

    private static final int CLASSES = 50_000;
    private static final int MEMBERS = 12;
    private static final long BUDGET_MS = 50;

    private static final String[] WORDS = {
        "Activity",
        "Barcode",
        "Camera",
        "Decoder",
        "Encoder",
        "Fragment",
        "Helper",
        "Image",
        "Json",
        "Key",
        "Layout",
        "Manager",
        "Network",
        "Observer",
        "Preference",
        "Query",
        "Request",
        "Service",
        "Task",
        "User",
        "View",
        "Widget",
        "Adapter",
        "Builder",
        "Cache",
        "Dialog",
        "Event",
        "Factory",
        "Handler",
        "Listener",
        "Message",
        "Provider",
        "Settings",
        "Util"
    };
    private static final String[] VERBS = {
        "get", "set", "on", "is", "has", "create", "update", "load", "save", "show", "handle",
        "build"
    };

    static SymbolIndex madeUp() {
        return new SymbolIndex(madeUpEntries(CLASSES));
    }

    /** {@code classes} made-up classes, with their members. */
    static List<SymbolIndex.Entry> madeUpEntries(int classes) {
        var random = new Random(42);
        var entries = new ArrayList<SymbolIndex.Entry>(classes * (MEMBERS + 1));
        for (int c = 0; c < classes; c++) {
            boolean obfuscated = c % 2 == 1;
            String name =
                    obfuscated
                            ? obfuscatedName(c)
                            : WORDS[random.nextInt(WORDS.length)]
                                    + WORDS[random.nextInt(WORDS.length)]
                                    + (c % 7 == 0 ? WORDS[random.nextInt(WORDS.length)] : "");
            String pkg = obfuscated ? "" : "com.example.app.p" + (c % 300);
            String id = "L" + (pkg.isEmpty() ? "" : pkg.replace('.', '/') + "/") + name + c + ";";
            entries.add(new SymbolIndex.Entry(id, NodeKind.CLASS, name, null, null, pkg, id));
            for (int m = 0; m < MEMBERS; m++) {
                String member =
                        obfuscated
                                ? obfuscatedName(m)
                                : VERBS[random.nextInt(VERBS.length)]
                                        + WORDS[random.nextInt(WORDS.length)];
                boolean field = m % 3 == 0;
                entries.add(
                        new SymbolIndex.Entry(
                                id + "->" + member + m + (field ? ":I" : "()V"),
                                field ? NodeKind.FIELD : NodeKind.METHOD,
                                member,
                                null,
                                field ? "int" : "()",
                                name,
                                id));
            }
        }
        return entries;
    }

    private static String obfuscatedName(int n) {
        var out = new StringBuilder();
        do {
            out.append((char) ('a' + n % 26));
            n /= 26;
        } while (n > 0);
        return out.toString();
    }

    @Test
    void answersWithinTheBudgetWith50000Classes() {
        SymbolIndex index = madeUp();
        assertThat(index.size()).isEqualTo(CLASSES * (MEMBERS + 1));
        // Short queries match the most names; long ones fewer, but compare more letters.
        List<String> queries =
                List.of(
                        "a",
                        "e",
                        "ac",
                        "act",
                        "BarAct",
                        "getView",
                        "onCreate",
                        "mgr",
                        "BuiFac",
                        "xyzzy");
        for (int warm = 0; warm < 3; warm++) {
            for (String q : queries) index.search(q, 50, () -> {});
        }
        var report = new StringBuilder();
        for (String q : queries) {
            long[] times = new long[7];
            for (int i = 0; i < times.length; i++) {
                long start = System.nanoTime();
                index.search(q, 50, () -> {});
                times[i] = System.nanoTime() - start;
            }
            Arrays.sort(times);
            long medianMs = times[times.length / 2] / 1_000_000;
            report.append(String.format("%-9s %3d ms%n", q, medianMs));
            assertThat(medianMs).as("median for %s", q).isLessThan(BUDGET_MS);
        }
        System.out.print(report);
    }
}
