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
            flags = flags.replace("final ", "");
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
        return types.stream().map(t -> type(root, t)).collect(Collectors.joining(", "));
    }

    /**
     * A type without its package. {@link SymbolIndex#shortType} writes the names of the APK: here a
     * renamed class has its new one.
     */
    private static String type(RootNode root, ArgType type) {
        if (type.isArray()) return type(root, type.getArrayElement()) + "[]";
        if (type.isWildcard()) {
            return switch (type.getWildcardBound()) {
                case UNBOUND -> "?";
                case EXTENDS -> "? extends " + type(root, type.getWildcardType());
                case SUPER -> "? super " + type(root, type.getWildcardType());
            };
        }
        if (!type.isObject() || type.isGenericType()) return SymbolIndex.shortType(type);
        ClassNode cls = root.resolveClass(type);
        String name =
                cls != null ? name(cls) : SymbolIndex.shortType(ArgType.object(type.getObject()));
        List<ArgType> generics = type.getGenericTypes();
        if (generics == null || generics.isEmpty()) return name;
        return name + "<" + types(root, generics) + ">";
    }
}
