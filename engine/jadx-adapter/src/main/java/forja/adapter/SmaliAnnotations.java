package forja.adapter;

import forja.protocol.CodeAnnotation;
import forja.protocol.NodeKind;
import jadx.core.dex.instructions.args.ArgType;
import jadx.core.dex.nodes.ClassNode;
import jadx.core.dex.nodes.FieldNode;
import jadx.core.dex.nodes.MethodNode;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.function.Function;
import org.jetbrains.annotations.Nullable;

/**
 * The symbols in a class's smali (S2-09), as {@link CodeAnnotation}s like those of its Java: the
 * declarations on the {@code .class}, {@code .method} and {@code .field} lines, and every class or
 * member of the project the code names ({@code Lcom/a/B;}, {@code Lcom/a/B;->run()V}). jadx gives
 * smali as plain text, so it is read here, line by line; strings and comments are skipped.
 *
 * <p>Smali names things by their ids (see {@link forja.protocol.NodeIds}), so a class or member is
 * looked up as written, less the backticks around a name with spaces ({@code Lcom/`a b`/C;}). A
 * member named through a subclass ({@code LDog;->describe()}, declared in {@code Animal}) leads to
 * its declaration, as jadx resolves it in the Java. Names outside the project ({@code
 * Ljava/lang/Object;}) get no annotation: the app's grammar colours them.
 */
final class SmaliAnnotations {

    private SmaliAnnotations() {}

    /**
     * The annotations of {@code code}, sorted by their start.
     *
     * @param classes the classes of the project by id; null for an unknown one
     */
    static List<CodeAnnotation> of(String code, Function<String, @Nullable ClassNode> classes) {
        var reader = new Reader(code, classes);
        for (int line = 0; line <= code.length(); ) {
            int nl = code.indexOf('\n', line);
            int end = nl < 0 ? code.length() : nl;
            reader.line(line, end);
            line = end + 1;
        }
        return reader.out;
    }

    private static final class Reader {
        final String code;
        final Function<String, @Nullable ClassNode> classes;
        final List<CodeAnnotation> out = new ArrayList<>();

        /** The class whose block is being read: its {@code .class} line came last. */
        @Nullable ClassNode current;

        Reader(String code, Function<String, @Nullable ClassNode> classes) {
            this.code = code;
            this.classes = classes;
        }

        void line(int start, int end) {
            int at = start;
            while (at < end && code.charAt(at) == ' ') at++;
            if (directive(at, end, ".class")) {
                current = null;
                int d = nextDescriptor(at, end);
                if (d >= 0) {
                    int stop = classDescriptorEnd(d, end);
                    current = classes.apply(id(d, stop));
                    if (current != null) {
                        out.add(new CodeAnnotation(d, stop, NodeKind.CLASS, Ids.of(current), true));
                    }
                    at = stop;
                }
            } else if (directive(at, end, ".method")) {
                at = methodDeclaration(at, end);
            } else if (directive(at, end, ".field")) {
                at = fieldDeclaration(at, end);
            }
            references(at, end);
        }

        /** {@code .method <flags> name(args)ret}: the name is declared. Returns where to go on. */
        private int methodDeclaration(int at, int end) {
            int paren = code.indexOf('(', at);
            if (paren < 0 || paren >= end) return at;
            int name = declaredName(paren);
            int stop = typeEnd(code.indexOf(')', paren) + 1, end);
            if (current == null || name <= at || stop < 0) return at;
            MethodNode mth = current.searchMethodByShortId(id(name, stop));
            if (mth != null) add(name, paren, NodeKind.METHOD, Ids.of(mth), true);
            return paren;
        }

        /** {@code .field <flags> name:type [= value]}: the name is declared. */
        private int fieldDeclaration(int at, int end) {
            int colon = at;
            // The first token holding a colon: flags and names hold none, the value comes after it.
            while (colon < end && code.charAt(colon) != ':' && code.charAt(colon) != '=') colon++;
            if (colon >= end || code.charAt(colon) != ':') return at;
            int name = declaredName(colon);
            int stop = typeEnd(colon + 1, end);
            if (current == null || name <= at || stop < 0) return at;
            FieldNode fld = current.searchFieldByShortId(id(name, stop));
            if (fld != null) add(name, colon, Annotations.fieldKind(fld), Ids.of(fld), true);
            return colon;
        }

        /** Where the name that ends at {@code end} starts, its backtick included. */
        private int declaredName(int end) {
            if (code.charAt(end - 1) == '`') return code.lastIndexOf('`', end - 2);
            return code.lastIndexOf(' ', end) + 1;
        }

        /** The id written there: smali puts a name with spaces between backticks. */
        private String id(int start, int end) {
            return code.substring(start, end).replace("`", "");
        }

        /** A member's name, without its backticks. */
        private void add(int start, int end, String kind, String nodeId, boolean declaration) {
            int quote = code.charAt(start) == '`' ? 1 : 0;
            out.add(new CodeAnnotation(start + quote, end - quote, kind, nodeId, declaration));
        }

        /** Every class of the project the line names, and the members named through them. */
        private void references(int at, int end) {
            while (at < end) {
                char c = code.charAt(at);
                if (c == '#') return; // a comment, to the end of the line
                if (c == '"' || c == '\'') {
                    at = literalEnd(at, end);
                    continue;
                }
                if (c != 'L' || !descriptorStart(at)) {
                    at++;
                    continue;
                }
                int stop = classDescriptorEnd(at, end);
                if (stop < 0) {
                    at++;
                    continue;
                }
                ClassNode cls = classes.apply(id(at, stop));
                if (cls != null) {
                    out.add(new CodeAnnotation(at, stop, NodeKind.CLASS, Ids.of(cls), false));
                }
                at = code.startsWith("->", stop) ? member(cls, stop + 2, end) : stop;
            }
        }

        /**
         * {@code name(args)ret} or {@code name:type} after {@code ->}: the member, if it is in the
         * project. Returns where its signature starts, read on for the classes it names.
         */
        private int member(@Nullable ClassNode cls, int name, int end) {
            int sep = name < end && code.charAt(name) == '`' ? quotedEnd(name, end) : name;
            if (sep < 0) return name + 1;
            while (sep < end && code.charAt(sep) != '(' && code.charAt(sep) != ':') {
                if (code.charAt(sep) == ' ') return sep;
                sep++;
            }
            if (sep >= end || sep == name) return sep;
            boolean method = code.charAt(sep) == '(';
            int stop = method ? typeEnd(code.indexOf(')', sep) + 1, end) : typeEnd(sep + 1, end);
            if (stop < 0 || cls == null) return sep;
            String shortId = id(name, stop);
            if (method) {
                MethodNode mth = method(cls, shortId, new HashSet<>());
                if (mth != null) add(name, sep, NodeKind.METHOD, Ids.of(mth), false);
            } else {
                FieldNode fld = field(cls, shortId, new HashSet<>());
                if (fld != null) {
                    add(name, sep, Annotations.fieldKind(fld), Ids.of(fld), false);
                }
            }
            return sep;
        }

        /** The method in {@code cls} or, inherited, in the classes of the project above it. */
        private static @Nullable MethodNode method(
                ClassNode cls, String shortId, Set<ClassNode> seen) {
            if (!seen.add(cls)) return null;
            MethodNode own = cls.searchMethodByShortId(shortId);
            if (own != null) return own;
            for (ClassNode parent : parents(cls)) {
                MethodNode found = method(parent, shortId, seen);
                if (found != null) return found;
            }
            return null;
        }

        private static @Nullable FieldNode field(
                ClassNode cls, String shortId, Set<ClassNode> seen) {
            if (!seen.add(cls)) return null;
            FieldNode own = cls.searchFieldByShortId(shortId);
            if (own != null) return own;
            for (ClassNode parent : parents(cls)) {
                FieldNode found = field(parent, shortId, seen);
                if (found != null) return found;
            }
            return null;
        }

        /** Its superclass and interfaces that are in the project. */
        private static List<ClassNode> parents(ClassNode cls) {
            List<ClassNode> out = new ArrayList<>();
            List<ArgType> types = new ArrayList<>(cls.getInterfaces());
            if (cls.getSuperClass() != null) types.addFirst(cls.getSuperClass());
            for (ArgType type : types) {
                ClassNode parent = cls.root().resolveClass(type);
                if (parent != null) out.add(parent);
            }
            return out;
        }

        /** A line starting with {@code name} as a whole word. */
        private boolean directive(int at, int end, String name) {
            int stop = at + name.length();
            return code.startsWith(name, at) && (stop == end || code.charAt(stop) == ' ');
        }

        /** The first class descriptor from {@code at} on the line; -1 if none. */
        private int nextDescriptor(int at, int end) {
            for (int i = at; i < end; i++) {
                char c = code.charAt(i);
                if (c == '#' || c == '"') return -1;
                if (c == 'L' && descriptorStart(i) && classDescriptorEnd(i, end) >= 0) return i;
            }
            return -1;
        }

        /**
         * Whether an {@code L} at {@code at} can start a class descriptor: at the start of a word,
         * or after other types in a descriptor ({@code (IJLcom/a/B;)}, {@code [[Lcom/a/B;}).
         */
        private boolean descriptorStart(int at) {
            int before = at - 1;
            while (before >= 0 && "ZBSCIJFDV[".indexOf(code.charAt(before)) >= 0) before--;
            if (before < 0) return true;
            char c = code.charAt(before);
            if (before < at - 1) return c == '(' || c == ')' || c == ';' || c == ':' || c == ' ';
            return " \t(),;:{=".indexOf(c) >= 0;
        }

        /** After {@code Lcom/a/B;} starting at {@code at}; -1 if it is not one. */
        private int classDescriptorEnd(int at, int end) {
            for (int i = at + 1; i < end; i++) {
                char c = code.charAt(i);
                if (c == ';') return i > at + 1 ? i + 1 : -1;
                if (c == '`') {
                    i = quotedEnd(i, end) - 1;
                    if (i < 0) return -1;
                    continue;
                }
                if (" \t:()[]{},\"'#".indexOf(c) >= 0) return -1;
            }
            return -1;
        }

        /** After the backtick that closes the one at {@code at}; -1 if none does on the line. */
        private int quotedEnd(int at, int end) {
            int close = code.indexOf('`', at + 1);
            return close < 0 || close >= end ? -1 : close + 1;
        }

        /** After the one type descriptor starting at {@code at}; -1 if there is none. */
        private int typeEnd(int at, int end) {
            if (at <= 0) return -1; // no ')' was found
            int i = at;
            while (i < end && code.charAt(i) == '[') i++;
            if (i >= end) return -1;
            char c = code.charAt(i);
            if (c == 'L') return classDescriptorEnd(i, end);
            return "ZBSCIJFDV".indexOf(c) >= 0 ? i + 1 : -1;
        }

        /** After the string or char literal starting at {@code at}, escapes included. */
        private int literalEnd(int at, int end) {
            char quote = code.charAt(at);
            for (int i = at + 1; i < end; i++) {
                char c = code.charAt(i);
                if (c == '\\') i++;
                else if (c == quote) return i + 1;
            }
            return end;
        }
    }
}
