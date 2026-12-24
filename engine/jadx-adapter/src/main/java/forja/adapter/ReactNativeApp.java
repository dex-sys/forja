package forja.adapter;

import forja.protocol.NodeIds;
import forja.protocol.ReactNative;
import jadx.api.JadxDecompiler;
import jadx.api.ResourceFile;
import jadx.api.ResourcesLoader;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.regex.Pattern;
import org.jetbrains.annotations.Nullable;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * Whether an APK is a React Native one (S3-14), and what its JavaScript is. It runs while the APK
 * opens: it looks at the entries' names and, of a bundle, at its first bytes only.
 */
final class ReactNativeApp {

    private static final Logger log = LoggerFactory.getLogger(ReactNativeApp.class);

    private static final String BUNDLE = "assets/index.android.bundle";
    private static final Pattern LIBRARY = Pattern.compile("lib/[^/]+/libreactnative[^/]*\\.so");
    private static final String ACTIVITY = "com.facebook.react.ReactActivity";

    /** The first bytes looked at. */
    private static final int HEAD = 512;

    /** Other files that may be the bundle are looked at only so far. */
    private static final int MAX_CANDIDATES = 100;

    /** A bundle's kind, and its bytecode version if it is Hermes's. */
    private record Kind(String kind, @Nullable Integer version) {}

    private ReactNativeApp() {}

    /** Null if nothing says it is one. */
    static @Nullable ReactNative detect(JadxDecompiler jadx, ResourceTree resources) {
        ResourceFile main = null;
        var others = new ArrayList<ResourceFile>();
        boolean library = false;
        for (ResourceFile file : jadx.getResources()) {
            if (file.getZipEntry() == null) continue;
            String name = file.getOriginalName();
            if (name.equals(BUNDLE)) {
                main = file;
            } else if (name.startsWith("assets/")
                    && (name.endsWith(".bundle") || name.endsWith(".hbc"))) {
                others.add(file);
            } else if (LIBRARY.matcher(name).matches()) {
                library = true;
            }
        }
        if (main != null) return of(resources, main, kindOf(head(main)));
        for (ResourceFile file : sorted(others)) {
            Kind kind = kindOf(head(file));
            if (kind.kind().equals(ReactNative.HERMES)) return of(resources, file, kind);
        }
        if (library || jadx.getRoot().resolveRawClass(ACTIVITY) != null) {
            return new ReactNative(null, null, null);
        }
        return null;
    }

    private static List<ResourceFile> sorted(List<ResourceFile> files) {
        return files.stream()
                .sorted(Comparator.comparing(ResourceFile::getOriginalName))
                .limit(MAX_CANDIDATES)
                .toList();
    }

    private static ReactNative of(ResourceTree resources, ResourceFile file, Kind kind) {
        return new ReactNative(
                NodeIds.ofResource(ResourceTree.pathOf(file)), kind.kind(), kind.version());
    }

    private static byte[] head(ResourceFile file) {
        try {
            byte[] head = ResourcesLoader.decodeStream(file, (size, in) -> in.readNBytes(HEAD));
            return head == null ? new byte[0] : head;
        } catch (Exception e) {
            log.warn("jadx could not read {}", file.getOriginalName(), e);
            return new byte[0];
        }
    }

    private static Kind kindOf(byte[] head) {
        if (HermesFile.isHermes(head)) {
            Integer version =
                    head.length < 12
                            ? null
                            : ByteBuffer.wrap(head).order(ByteOrder.LITTLE_ENDIAN).getInt(8);
            return new Kind(ReactNative.HERMES, version);
        }
        return new Kind(looksLikeText(head) ? ReactNative.JAVASCRIPT : ReactNative.UNKNOWN, null);
    }

    /** No control bytes but the spaces: a character cut at the end does not matter. */
    private static boolean looksLikeText(byte[] head) {
        for (byte b : head) {
            if (b >= 0 && b < 32 && b != '\t' && b != '\n' && b != '\r' && b != '\f') return false;
        }
        return head.length > 0;
    }
}
