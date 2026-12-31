package forja.adapter;

import forja.protocol.ApkSummaryResult;
import forja.protocol.SummaryComponent;
import forja.protocol.SummaryPermission;
import forja.protocol.SummaryProcess;
import forja.protocol.SummarySetting;
import java.io.StringReader;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import javax.xml.stream.XMLStreamConstants;
import javax.xml.stream.XMLStreamException;
import javax.xml.stream.XMLStreamReader;
import org.jetbrains.annotations.Nullable;

/**
 * What the Manifest says of the APK (S2-14), with Android's own defaults where it says nothing. The
 * APK is hostile: only an element in its place counts, an attribute out of Android's namespace
 * counts and is told of, and lists and texts have a limit.
 */
final class ApkSummary {

    static final int MAX_ROWS = 2_000;
    static final int MAX_TEXT = 500;

    /** A target that is not a number is the name of a version not yet out: the newest. */
    static final int NEWEST = 10_000;

    private static final String ANDROID = "http://schemas.android.com/apk/res/android";

    private static final String ALIAS = "activity-alias";
    private static final String PROVIDER = "provider";
    private static final Set<String> COMPONENTS =
            Set.of("activity", ALIAS, "service", "receiver", PROVIDER);
    private static final Set<String> PERMISSIONS =
            Set.of("uses-permission", "uses-permission-sdk-23", "uses-permission-sdk-m");

    /** A class of the project: its original name and its id. */
    record Found(String rawName, String classId) {}

    interface Classes {
        /** The class of that name as jadx writes it in a Manifest: by its alias, or its own. */
        @Nullable
        Found named(String name);

        /** The class of that original name. */
        @Nullable
        Found raw(String name);
    }

    /** A component while it is read: whether it has a filter comes after its start. */
    private static final class Open {
        String kind = "";
        String name = "";
        @Nullable String target;
        @Nullable String exported;
        @Nullable String permission;
        @Nullable String read;
        @Nullable String write;
        @Nullable String enabled;
        @Nullable String process;
        boolean filter;
    }

    private final Classes classes;
    private final Runnable checkCancelled;

    private boolean manifest;
    private boolean sdks;
    private boolean odd;
    private String packageName = "";
    private @Nullable String declaredPackage;
    private @Nullable String versionName;
    private @Nullable String versionCode;
    private @Nullable String minSdk;
    private @Nullable String targetSdk;
    private boolean application;
    private @Nullable String debuggable;
    private @Nullable String allowBackup;
    private @Nullable String cleartext;
    private @Nullable String networkConfig;
    private @Nullable String appPermission;
    private final List<SummaryPermission> permissions = new ArrayList<>();
    private final List<SummaryComponent> components = new ArrayList<>();
    private @Nullable String appProcess;
    private final Map<String, List<String>> processes = new LinkedHashMap<>();
    private int inProcesses;
    private int permissionsLeft;
    private int componentsLeft;

    private ApkSummary(Classes classes, Runnable checkCancelled) {
        this.classes = classes;
        this.checkCancelled = checkCancelled;
    }

    static ApkSummaryResult read(String xml, Classes classes, Runnable checkCancelled) {
        String legal = ValuesXml.legal(xml);
        var s = new ApkSummary(classes, checkCancelled);
        // The SDKs first: the default of a provider before them depends on the target.
        boolean whole = s.walk(legal, true, 0);
        // Damaged before they come, nobody knows them: no default is made up.
        int target = !whole && !s.sdks ? 0 : level(s.targetSdk, level(s.minSdk, 1));
        s.walk(legal, false, target);
        boolean known = whole || s.application;
        if (!s.manifest) return ApkSummaryResult.without(ApkSummaryResult.UNREADABLE);
        return new ApkSummaryResult(
                whole ? ApkSummaryResult.OK : ApkSummaryResult.PARTIAL,
                cut(s.declaredPackage),
                cut(s.versionName),
                cut(s.versionCode),
                cut(s.minSdk),
                cut(s.targetSdk),
                target,
                known ? setting(s.debuggable, false) : null,
                known ? setting(s.allowBackup, true) : null,
                known && (target > 0 || s.cleartext != null)
                        ? setting(s.cleartext, target <= 27)
                        : null,
                cut(s.networkConfig),
                s.odd,
                s.permissions,
                s.components,
                known ? cut(s.mainProcess()) : null,
                s.processes.entrySet().stream()
                        .map(p -> new SummaryProcess(p.getKey(), p.getValue()))
                        .toList(),
                s.permissionsLeft,
                s.componentsLeft);
    }

    /** Goes through the XML; false if it is broken: what comes before the mistake is kept. */
    private boolean walk(String xml, boolean onlySdks, int target) {
        Open open = null;
        try {
            XMLStreamReader in = ValuesXml.FACTORY.createXMLStreamReader(new StringReader(xml));
            int depth = 0;
            boolean inManifest = false;
            boolean inApplication = false;
            int events = 0;
            while (in.hasNext()) {
                if ((events++ & 1023) == 0) checkCancelled.run();
                int event = in.next();
                if (event == XMLStreamConstants.END_ELEMENT) {
                    depth--;
                    if (depth == 2 && open != null) {
                        close(open, target);
                        open = null;
                    } else if (depth == 1) {
                        inApplication = false;
                    }
                    continue;
                }
                if (event != XMLStreamConstants.START_ELEMENT) continue;
                depth++;
                String tag = in.getLocalName();
                if (depth == 1) {
                    inManifest = tag.equals("manifest");
                    if (inManifest && !onlySdks) manifest(in);
                } else if (depth == 2 && inManifest) {
                    if (onlySdks) {
                        if (tag.equals("uses-sdk")) {
                            sdks = true;
                            minSdk = android(in, "minSdkVersion");
                            targetSdk = android(in, "targetSdkVersion");
                        }
                    } else if (tag.equals("application") && !application) {
                        application = true;
                        inApplication = true;
                        application(in);
                    } else if (PERMISSIONS.contains(tag)) {
                        permission(in, tag);
                    }
                } else if (depth == 3 && inApplication && COMPONENTS.contains(tag)) {
                    open = component(in, tag);
                } else if (depth == 4 && open != null && tag.equals("intent-filter")) {
                    open.filter = true;
                }
            }
            return true;
        } catch (XMLStreamException e) {
            // Its start was read: what it says there counts.
            if (open != null) close(open, target);
            return false;
        }
    }

    private void manifest(XMLStreamReader in) {
        manifest = true;
        declaredPackage = attribute(in, "", "package");
        packageName = declaredPackage == null ? "" : declaredPackage;
        versionName = android(in, "versionName");
        versionCode = android(in, "versionCode");
    }

    private void application(XMLStreamReader in) {
        debuggable = android(in, "debuggable");
        allowBackup = android(in, "allowBackup");
        cleartext = android(in, "usesCleartextTraffic");
        networkConfig = android(in, "networkSecurityConfig");
        appPermission = android(in, "permission");
        appProcess = blank(android(in, "process"));
    }

    private void permission(XMLStreamReader in, String tag) {
        String name = android(in, "name");
        if (name == null) return;
        if (permissions.size() >= MAX_ROWS) {
            permissionsLeft++;
            return;
        }
        String from = tag.equals("uses-permission") ? null : "23";
        permissions.add(new SummaryPermission(cut(name), from, cut(android(in, "maxSdkVersion"))));
    }

    private Open component(XMLStreamReader in, String kind) {
        var c = new Open();
        c.kind = kind;
        String name = android(in, "name");
        c.name = name == null ? "" : name;
        c.target = kind.equals(ALIAS) ? android(in, "targetActivity") : null;
        c.exported = android(in, "exported");
        c.permission = android(in, "permission");
        if (kind.equals(PROVIDER)) {
            c.read = android(in, "readPermission");
            c.write = android(in, "writePermission");
        }
        c.enabled = android(in, "enabled");
        c.process = blank(android(in, "process"));
        return c;
    }

    private void close(Open c, int target) {
        process(c);
        String why = why(c, target);
        if (why == null) return;
        if (components.size() >= MAX_ROWS) {
            componentsLeft++;
            return;
        }
        String full = ManifestAnnotations.qualified(c.name, packageName);
        Found own = c.name.isEmpty() ? null : classes.named(full);
        String name = c.name.isEmpty() ? "" : own == null ? full : own.rawName();
        Found runs = own;
        String opens = null;
        if (c.kind.equals(ALIAS)) {
            opens =
                    blank(c.target) == null
                            ? ""
                            : ManifestAnnotations.qualified(c.target, packageName);
            runs = classes.raw(opens);
        }
        // An alias does not take the application's permission; one that is empty asks for none.
        String all = c.permission != null || c.kind.equals(ALIAS) ? c.permission : appPermission;
        String read = blank(c.read != null ? c.read : all);
        String write = blank(c.write != null ? c.write : all);
        boolean same = read == null ? write == null : read.equals(write);
        components.add(
                new SummaryComponent(
                        c.kind,
                        cut(name),
                        runs == null ? null : runs.classId(),
                        cut(opens),
                        why,
                        cut(c.exported),
                        same ? cut(read) : null,
                        same ? null : cut(read),
                        same ? null : cut(write),
                        Boolean.TRUE.equals(bool(c.enabled)) ? null : literal(c.enabled)));
    }

    /** Where it runs, if it is not where the application does (#260). An alias runs its target. */
    private void process(Open c) {
        if (c.process == null || c.name.isEmpty() || c.kind.equals(ALIAS)) return;
        String name = processName(c.process);
        if (name.equals(mainProcess()) || name.length() > MAX_TEXT || inProcesses >= MAX_ROWS)
            return;
        inProcesses++;
        String full = ManifestAnnotations.qualified(c.name, packageName);
        Found own = classes.named(full);
        processes
                .computeIfAbsent(name, n -> new ArrayList<>())
                .add(cut(own == null ? full : own.rawName()));
    }

    private String mainProcess() {
        return appProcess == null ? packageName : processName(appProcess);
    }

    /** One that begins with a colon is the app's own: it goes after its package. */
    private String processName(String written) {
        return written.startsWith(":") ? packageName + written : written;
    }

    /** Why other apps can reach it, or may; null if they cannot. */
    private static @Nullable String why(Open c, int target) {
        if (c.exported != null) {
            Boolean exported = bool(c.exported);
            if (exported == null) return SummaryComponent.UNKNOWN;
            return exported ? SummaryComponent.DECLARED : null;
        }
        if (c.kind.equals(PROVIDER) && target == 0) return SummaryComponent.UNKNOWN;
        if (c.kind.equals(PROVIDER)) return target <= 16 ? SummaryComponent.OLD_PROVIDER : null;
        return c.filter ? SummaryComponent.FILTER : null;
    }

    private static SummarySetting setting(@Nullable String value, boolean byDefault) {
        return value == null
                ? new SummarySetting(String.valueOf(byDefault), false)
                : new SummarySetting(literal(value), true);
    }

    /**
     * A yes or no as Android reads it: any number but 0 is a yes, and so is TRUE. {@code null} if
     * it cannot be told: a reference to a resource.
     */
    private static @Nullable Boolean bool(@Nullable String value) {
        if (value == null) return null;
        if (value.equals("true") || value.equals("TRUE")) return true;
        if (value.equals("false") || value.equals("FALSE")) return false;
        try {
            return Long.decode(value) != 0;
        } catch (NumberFormatException e) {
            return null;
        }
    }

    /** {@code true} or {@code false} if it is known, else as written. */
    private static @Nullable String literal(@Nullable String value) {
        Boolean known = bool(value);
        return known == null ? cut(value) : known.toString();
    }

    private static int level(@Nullable String sdk, int without) {
        if (sdk == null) return without;
        try {
            return Math.clamp(Long.parseLong(sdk.strip()), 1, NEWEST);
        } catch (NumberFormatException e) {
            return NEWEST;
        }
    }

    private static @Nullable String blank(@Nullable String permission) {
        return permission == null || permission.isEmpty() ? null : permission;
    }

    /**
     * Android finds these attributes by their id, whatever their namespace, and jadx names them by
     * it too: one out of its namespace counts as well, or an APK could hide what it exports.
     */
    private @Nullable String android(XMLStreamReader in, String name) {
        String usual = null;
        String other = null;
        for (int i = 0; i < in.getAttributeCount(); i++) {
            if (!name.equals(in.getAttributeLocalName(i))) continue;
            if (ANDROID.equals(in.getAttributeNamespace(i))) usual = in.getAttributeValue(i);
            else other = in.getAttributeValue(i);
        }
        if (other != null) odd = true;
        return usual != null ? usual : other;
    }

    private static @Nullable String attribute(XMLStreamReader in, String namespace, String name) {
        for (int i = 0; i < in.getAttributeCount(); i++) {
            String uri = in.getAttributeNamespace(i);
            if (name.equals(in.getAttributeLocalName(i))
                    && namespace.equals(uri == null ? "" : uri)) {
                return in.getAttributeValue(i);
            }
        }
        return null;
    }

    /** At most {@link #MAX_TEXT} characters and an ellipsis, never half a surrogate pair. */
    private static @Nullable String cut(@Nullable String text) {
        if (text == null || text.length() <= MAX_TEXT) return text;
        int end = Character.isHighSurrogate(text.charAt(MAX_TEXT - 1)) ? MAX_TEXT - 1 : MAX_TEXT;
        return text.substring(0, end) + "…";
    }
}
