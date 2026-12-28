package forja.adapter;

import forja.protocol.ClassCodeResult;
import forja.protocol.CodeAnnotation;
import jadx.api.metadata.annotations.VarNode;
import jadx.api.plugins.input.data.ICodeReader;
import jadx.core.dex.instructions.args.ArgType;
import jadx.core.dex.nodes.MethodNode;
import java.util.List;
import org.jetbrains.annotations.Nullable;

/**
 * The ids of parameters and local variables (S3-01): {@code <method id>#arg:<n>} or {@code <method
 * id>#var:<register>:<ssa>}. Unlike {@code local:<offset>} they stay when the code changes, for the
 * same jadx.
 */
final class VarIds {
    private VarIds() {}

    private static final String ARG = "#arg:";
    private static final String VAR = "#var:";

    static boolean isVarId(@Nullable String id) {
        return id != null && (id.contains(ARG) || id.contains(VAR));
    }

    /** Null for what is not a variable of a method with code. */
    static @Nullable String of(VarNode var) {
        return of(var.getMth(), var.getReg(), var.getSsa());
    }

    /** The id of the variable jadx numbers so in {@code mth}; null as above. */
    static @Nullable String of(MethodNode mth, int varReg, int ssa) {
        ICodeReader code = mth.getCodeReader();
        if (code == null) return null; // abstract or native: nothing to tie the name to
        if (varReg < 0 || ssa < 0) return null;
        List<ArgType> args = mth.getMethodInfo().getArgumentsTypes();
        int reg = firstArgRegister(code.copy(), args); // a copy: other threads may read it
        for (int i = 0; i < args.size(); i++) {
            // A register of a parameter written again is another variable: its version is not 0.
            if (reg == varReg && ssa == 0) return Ids.of(mth) + ARG + i;
            reg += size(args.get(i));
        }
        return Ids.of(mth) + VAR + varReg + ":" + ssa;
    }

    /** Parameters are in the last registers of a method, after {@code this}. */
    private static int firstArgRegister(ICodeReader code, List<ArgType> args) {
        return code.getRegistersCount() - args.stream().mapToInt(VarIds::size).sum();
    }

    private static int size(ArgType type) {
        return type.equals(ArgType.LONG) || type.equals(ArgType.DOUBLE) ? 2 : 1;
    }

    /** A variable's place in its method: {@code arg} is -1 for a {@code #var:} id. */
    record Key(int arg, int reg, int ssa) {}

    record Parsed(String methodId, Key key) {}

    /** Null if it is not written as a variable id. */
    static @Nullable Parsed parse(String id) {
        int at = id.lastIndexOf('#');
        if (at < 0) return null;
        String method = id.substring(0, at);
        String[] part = id.substring(at + 1).split(":", -1);
        if (part.length == 2 && part[0].equals("arg")) {
            int n = number(part[1]);
            return n < 0 ? null : new Parsed(method, new Key(n, -1, -1));
        }
        if (part.length == 3 && part[0].equals("var")) {
            int reg = number(part[1]);
            int ssa = number(part[2]);
            return reg < 0 || ssa < 0 ? null : new Parsed(method, new Key(-1, reg, ssa));
        }
        return null;
    }

    /** As {@link #of} writes it, so each variable has one id; -1 if not. */
    private static int number(String text) {
        if (!text.matches("0|[1-9]\\d{0,5}")) return -1;
        return Integer.parseInt(text);
    }

    /** What the variable is called in the code; null if the code does not show it. */
    static @Nullable String nameIn(ClassCodeResult code, String id) {
        for (CodeAnnotation a : code.annotations()) {
            if (id.equals(a.renameId())) return code.code().substring(a.start(), a.end());
        }
        return null;
    }

    /** Another variable of the same method that the code calls {@code name}; null if none. */
    static @Nullable String holderOf(ClassCodeResult code, String id, String name) {
        String method = id.substring(0, id.lastIndexOf('#') + 1);
        for (CodeAnnotation a : code.annotations()) {
            String other = a.renameId();
            if (other != null
                    && !other.equals(id)
                    && other.startsWith(method)
                    && code.code().substring(a.start(), a.end()).equals(name)) {
                return other;
            }
        }
        return null;
    }
}
