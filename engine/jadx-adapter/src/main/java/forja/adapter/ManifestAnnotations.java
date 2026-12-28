package forja.adapter;

import forja.protocol.CodeAnnotation;
import forja.protocol.NodeIds;
import forja.protocol.NodeKind;
import java.util.ArrayList;
import java.util.List;
import java.util.function.Predicate;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * The classes of the project that the Manifest's components name (S2-10): an activity, a service, a
 * receiver, a provider, the application… so that the Manifest leads to their code. Read from the
 * Manifest's text, not from jadx's metadata, which only a binary Manifest has.
 */
final class ManifestAnnotations {
    private ManifestAnnotations() {}

    /**
     * The elements whose attributes name a class. A tag ends at the next one too: with none closed,
     * each would be read to the end of the text.
     */
    private static final Pattern ELEMENT =
            Pattern.compile(
                    "<(application|activity|activity-alias|service|receiver|provider|instrumentation)"
                        + "\\b([^<>]*)>");

    /** The attributes that name a class, and the value, between double quotes. */
    private static final Pattern ATTRIBUTE =
            Pattern.compile("\\bandroid:(name|targetActivity|backupAgent)\\s*=\\s*\"([^\"]*)\"");

    private static final Pattern PACKAGE =
            Pattern.compile("<manifest\\b[^<>]*?\\bpackage\\s*=\\s*\"([^\"]*)\"");

    /**
     * @param code the Manifest's text
     * @param isClass whether a class id ({@code Lcom/a/Main;}) is a class of the project
     * @return the class names that lead somewhere, sorted by start
     */
    static List<CodeAnnotation> of(String code, Predicate<String> isClass) {
        String packageName = packageName(code);
        var out = new ArrayList<CodeAnnotation>();
        Matcher element = ELEMENT.matcher(code);
        while (element.find()) {
            Matcher attribute = ATTRIBUTE.matcher(code).region(element.start(2), element.end(2));
            while (attribute.find()) {
                String value = attribute.group(2);
                String classId = NodeIds.ofClass(qualified(value, packageName));
                if (!value.isEmpty() && isClass.test(classId)) {
                    out.add(
                            new CodeAnnotation(
                                    attribute.start(2),
                                    attribute.end(2),
                                    NodeKind.CLASS,
                                    classId,
                                    false));
                }
            }
        }
        return out;
    }

    /** The app's package, as the Manifest declares it; {@code ""} if it does not. */
    static String packageName(String code) {
        Matcher pkg = PACKAGE.matcher(code);
        return pkg.find() ? pkg.group(1) : "";
    }

    /**
     * A class name as Android reads it: {@code .Main} and {@code Main} are in the Manifest's
     * package, {@code com.a.Main} is as it is.
     */
    static String qualified(String name, String packageName) {
        if (name.startsWith(".")) return packageName + name;
        if (name.indexOf('.') < 0 && !packageName.isEmpty()) return packageName + "." + name;
        return name;
    }
}
