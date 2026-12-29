package forja.adapter;

import forja.protocol.NodeKind;
import forja.protocol.TraceNode;
import jadx.core.dex.info.AccessInfo;
import jadx.core.dex.instructions.args.ArgType;
import jadx.core.dex.nodes.ClassNode;
import jadx.core.dex.nodes.FieldNode;
import jadx.core.dex.nodes.MethodNode;
import jadx.core.dex.nodes.RootNode;
import java.util.List;
import java.util.stream.Collectors;

/**
 * The signature of a symbol on one line, with the names the app shows (S2-13): for information, it
 * need not compile. From what jadx loaded, without decompiling.
 */
final class Headers {

    /** Types inside types: the APK writes them, and can nest thousands. */
    static final int MAX_DEPTH = 8;

    private Headers() {}

    /** {@code public final class Outer.Inner extends Base implements Runnable}. */
    static String of(ClassNode cls) {
        String kind = PackageTree.kindOf(cls);
        String flags = modifiers(cls.getAccessFlags());
        String word =
                switch (kind) {
                    case NodeKind.INTERFACE -> "interface";
                    case NodeKind.ANNOTATION -> "@interface";
                    case NodeKind.ENUM -> "enum";
                    case NodeKind.RECORD -> "record";
                    default -> "class";
                };
        boolean isInterface = kind.equals(NodeKind.INTERFACE) || kind.equals(NodeKind.ANNOTATION);
        // What the kind already says.
        if (isInterface) flags = flags.replace("abstract ", "");
        if (kind.equals(NodeKind.ENUM) || kind.equals(NodeKind.RECORD)) {
            // An enum whose constants have a body is abstract in the bytecode.
            flags = flags.replace("final ", "").replace("abstract ", "");
        }
        var out = new StringBuilder(flags).append(word).append(' ').append(name(cls));
        ArgType sup = cls.getSuperClass();
        if (kind.equals(NodeKind.CLASS) && sup != null && !sup.equals(ArgType.OBJECT)) {
            out.append(" extends ").append(type(cls.root(), sup));
        }
        List<ArgType> interfaces = cls.getInterfaces();
        if (!interfaces.isEmpty() && !kind.equals(NodeKind.ANNOTATION)) {
            out.append(isInterface ? " extends " : " implements ")
                    .append(types(cls.root(), interfaces));
        }
        return out.toString();
    }

    /** {@code public static String Session.greet(int, List<String>)}. */
    static String of(MethodNode mth, String kind) {
        if (kind.equals(TraceNode.INITIALIZER)) return "static {}";
        ClassNode cls = mth.getParentClass();
        RootNode root = mth.root();
        String args = "(" + types(root, mth.getArgTypes()) + ")";
        String flags = modifiers(mth.getAccessFlags());
        if (kind.equals(TraceNode.CONSTRUCTOR)) return flags + name(cls) + args;
        return flags
                + type(root, mth.getReturnType())
                + " "
                + name(cls)
                + "."
                + mth.getAlias()
                + args;
    }

    /** {@code private final long Notes.Inner.total}. */
    static String of(FieldNode field) {
        ClassNode cls = field.getParentClass();
        return modifiers(field.getAccessFlags())
                + type(cls.root(), field.getType())
                + " "
                + name(cls)
                + "."
                + field.getAlias();
    }

    /** Each one followed by a space. */
    private static String modifiers(AccessInfo flags) {
        String text = flags.makeString(false).strip();
        return text.isEmpty() ? "" : text + " ";
    }

    private static String name(ClassNode cls) {
        return cls.getClassInfo().getAliasNameWithoutPackage();
    }

    private static String types(RootNode root, List<ArgType> types) {
        return types(root, types, 0);
    }

    private static String types(RootNode root, List<ArgType> types, int depth) {
        return types.stream().map(t -> type(root, t, depth)).collect(Collectors.joining(", "));
    }

    /** {@code (int, List<String>)}: the parameters of a method, as {@link #type} writes them. */
    static String parameters(RootNode root, List<ArgType> args) {
        return "(" + types(root, args) + ")";
    }

    /** A type as the code writes it, without its package: a renamed class has its new name. */
    static String type(RootNode root, ArgType type) {
        return type(root, type, 0);
    }

    private static String type(RootNode root, ArgType type, int depth) {
        if (depth > MAX_DEPTH) return "…";
        if (type.isArray()) return type(root, type.getArrayElement(), depth) + "[]";
        if (type.isWildcard()) {
            return switch (type.getWildcardBound()) {
                case UNBOUND -> "?";
                case EXTENDS -> "? extends " + type(root, type.getWildcardType(), depth + 1);
                case SUPER -> "? super " + type(root, type.getWildcardType(), depth + 1);
            };
        }
        // Its name alone: jadx's toString() writes the bounds of a `T` after it.
        if (type.isGenericType()) return type.getObject();
        if (!type.isObject()) return type.toString();
        ClassNode cls = root.resolveClass(type);
        String name = cls != null ? name(cls) : shortName(type.getObject());
        ArgType outer = type.getOuterType();
        if (outer != null) { // `Outer<String>.Inner`
            name = type(root, outer, depth + 1) + "." + innerName(name);
        }
        List<ArgType> generics = type.getGenericTypes();
        if (generics == null || generics.isEmpty()) return name;
        return name + "<" + types(root, generics, depth + 1) + ">";
    }

    /**
     * Without the class around it, which jadx leaves as {@code Outer$Inner} if it is not in the
     * APK.
     */
    private static String innerName(String name) {
        int dot = name.lastIndexOf('.');
        return name.substring((dot >= 0 ? dot : name.lastIndexOf('$')) + 1);
    }

    /** Of a class outside the APK: {@code a.Outer$Inner} is {@code Outer.Inner}. */
    private static String shortName(String full) {
        return full.substring(full.lastIndexOf('.') + 1).replace('$', '.');
    }
}
