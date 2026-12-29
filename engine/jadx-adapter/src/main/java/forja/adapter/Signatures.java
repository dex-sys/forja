package forja.adapter;

import forja.protocol.MethodSignatureResult;
import jadx.api.plugins.input.data.attributes.JadxAttrType;
import jadx.core.dex.info.MethodInfo;
import jadx.core.dex.instructions.args.ArgType;
import jadx.core.dex.nodes.MethodNode;
import java.util.List;
import org.jetbrains.annotations.Nullable;

/** A method as it is at run time (S3-06): from what the dex says, nothing decompiled. */
final class Signatures {
    private Signatures() {}

    static MethodSignatureResult of(String methodId, MethodNode mth) {
        MethodInfo info = mth.getMethodInfo();
        List<MethodInfo> named =
                mth.getParentClass().getMethods().stream()
                        .map(MethodNode::getMethodInfo)
                        .filter(m -> fridaName(m).equals(fridaName(info)))
                        .toList();
        var flags = mth.getAccessFlags();
        var signature = mth.get(JadxAttrType.SIGNATURE);
        boolean constructor = info.getName().equals("<init>");
        return new MethodSignatureResult(
                methodId,
                info.getDeclClass().getRawName(),
                info.getName(),
                info.getArgumentsTypes().stream().map(Signatures::type).toList(),
                type(info.getReturnType()),
                flags.isStatic(),
                flags.isAbstract(),
                flags.isNative(),
                constructor,
                info.isClassInit(),
                signature != null,
                constructor
                        && signature != null
                        && paramsIn(signature.getSignature()) != info.getArgumentsTypes().size(),
                named.size(),
                named.stream()
                                .filter(m -> m.getArgumentsTypes().equals(info.getArgumentsTypes()))
                                .count()
                        > 1);
    }

    /** Frida keeps {@code $x} as {@code _$x}, along with a method really called so. */
    private static String fridaName(MethodInfo mth) {
        return mth.getName().startsWith("$") ? "_" + mth.getName() : mth.getName();
    }

    /**
     * How many parameters a generic signature has ({@code <T:Ljava/lang/Number;>(TT;I)V}: 2); -1 if
     * it cannot be read. The compiler leaves out the ones it adds: an inner class's outer instance,
     * the name and number of an enum's value.
     */
    static int paramsIn(@Nullable String signature) {
        if (signature == null) return -1;
        int at = signature.indexOf('(') + 1;
        int close = signature.indexOf(')', at);
        if (at == 0 || close < 0) return -1;
        int count = 0;
        while (at < close) {
            while (signature.charAt(at) == '[') at++;
            char c = signature.charAt(at++);
            if (c == 'L' || c == 'T') {
                for (int depth = 0; at < close; at++) {
                    char d = signature.charAt(at);
                    if (d == '<') depth++;
                    else if (d == '>') depth--;
                    else if (d == ';' && depth == 0) break;
                }
                if (at++ >= close) return -1;
            } else if ("ZBSCIJFD".indexOf(c) < 0) {
                return -1;
            }
            count++;
        }
        return count;
    }

    /** As Java's {@code Class.getName} writes it, which is what Frida compares. */
    private static String type(ArgType type) {
        if (type.isArray()) {
            ArgType element = type.getArrayElement();
            if (element.isArray()) return "[" + type(element);
            return element.isPrimitive()
                    ? "[" + element.getPrimitiveType().getShortName()
                    : "[L" + element.getObject() + ";";
        }
        return type.isPrimitive() ? type.getPrimitiveType().getLongName() : type.getObject();
    }
}
