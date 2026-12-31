package forja.adapter;

import jadx.api.plugins.pass.JadxPassInfo;
import jadx.api.plugins.pass.impl.OrderedJadxPassInfo;
import jadx.api.plugins.pass.types.JadxPreparePass;
import jadx.api.usage.IUsageInfoData;
import jadx.api.usage.impl.EmptyUsageInfoCache;
import jadx.core.dex.nodes.ClassNode;
import jadx.core.dex.nodes.RootNode;
import jadx.core.dex.visitors.usage.UsageInfo;
import jadx.core.dex.visitors.usage.UsageInfoVisitor;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;
import java.util.List;
import org.jetbrains.annotations.Nullable;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * How far jadx is as it loads an APK (#263). jadx does not say, so it is counted: the classes read,
 * and those gone through to see who uses what, which is close to half of the time. Each part weighs
 * what it takes, measured with APKs of 13 and 74 MB; between two parts nothing is counted, and it
 * stays where it was.
 */
final class LoadProgress {
    private static final Logger log = LoggerFactory.getLogger(LoadProgress.class);

    /** Where each part ends, of 1. */
    private static final double FILES = 0.05;

    private static final double CLASSES = 0.2;
    private static final double RESOURCES = 0.37;
    private static final double OVERRIDES = 0.47;
    private static final double NAMES = 0.55;
    private static final double USES = 0.92;
    private static final double LOADED = 0.94;

    private @Nullable OpenListener listener;

    LoadProgress(OpenListener listener) {
        this.listener = listener;
    }

    private void at(double whole) {
        if (listener != null) listener.progress(whole);
    }

    private void part(double from, double to, long done, long all) {
        at(from + (to - from) * Math.min(1, (double) done / Math.max(1, all)));
    }

    void classRead(long done, long all) {
        part(FILES, CLASSES, done, all);
    }

    /** jadx has loaded it: no more is said, and the listener is not kept with the project. */
    void loaded() {
        at(LOADED);
        listener = null;
    }

    /**
     * Where they go among jadx's passes over the whole APK, which it runs once the code is read.
     */
    List<JadxPreparePass> marks() {
        return List.of(
                new Mark(
                        new OrderedJadxPassInfo("ForjaRead", "Says that the APK is read")
                                .before("SignatureProcessor"),
                        () -> at(RESOURCES)),
                new Mark(
                        new OrderedJadxPassInfo(
                                        "ForjaOverrides", "Says that the overrides are seen")
                                .after("OverrideMethodVisitor"),
                        () -> at(OVERRIDES)));
    }

    private record Mark(JadxPassInfo info, Runnable said) implements JadxPreparePass {
        @Override
        public JadxPassInfo getInfo() {
            return info;
        }

        @Override
        public void init(RootNode root) {
            said.run();
        }
    }

    /**
     * Where jadx asks for who uses what before working it out: it is worked out here, as jadx does
     * and with its own code, to count the classes. Nothing is kept.
     */
    final class Uses extends EmptyUsageInfoCache {
        @Override
        public @Nullable IUsageInfoData get(RootNode root) {
            at(NAMES);
            try {
                Method one = oneClass();
                var uses = new UsageInfo(root);
                List<ClassNode> classes = root.getClasses();
                int done = 0;
                for (ClassNode cls : classes) {
                    one.invoke(null, cls, uses);
                    part(NAMES, USES, ++done, classes.size());
                }
                return uses;
            } catch (InvocationTargetException e) {
                if (e.getCause() instanceof Error error) throw error;
                log.warn("Left to jadx: {}", String.valueOf(e.getCause()));
            } catch (ReflectiveOperationException e) {
                log.warn("Left to jadx: {}", e.toString());
            }
            // It does it all by itself, and nothing is counted.
            return null;
        }
    }

    /** What jadx does with each class; seen in 1.5.6. */
    static Method oneClass() throws ReflectiveOperationException {
        Method one =
                UsageInfoVisitor.class.getDeclaredMethod(
                        "processClass", ClassNode.class, UsageInfo.class);
        one.setAccessible(true);
        return one;
    }
}
