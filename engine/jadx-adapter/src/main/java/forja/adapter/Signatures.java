package forja.adapter;

import forja.protocol.MethodSignatureResult;
import jadx.api.plugins.input.data.attributes.JadxAttrType;
import jadx.core.dex.info.MethodInfo;
import jadx.core.dex.instructions.args.ArgType;
import jadx.core.dex.nodes.MethodNode;
import java.util.List;

/** A method as it is at run time (S3-06): from what the dex says, nothing decompiled. */
final class Signatures {
    private Signatures() {}

    static MethodSignatureResult of(String methodId, MethodNode mth) {
        MethodInfo info = mth.getMethodInfo();
        List<MethodInfo> named =
                mth.getParentClass().getMethods().stream()
                        .map(MethodNode::getMethodInfo)
                        .filter(m -> m.getName().equals(info.getName()))
                        .toList();
        var flags = mth.getAccessFlags();
        return new MethodSignatureResult(
                methodId,
                info.getDeclClass().getRawName(),
                info.getName(),
                info.getArgumentsTypes().stream().map(Signatures::type).toList(),
                type(info.getReturnType()),
                flags.isStatic(),
                flags.isAbstract(),
                flags.isNative(),
                info.getName().equals("<init>"),
                info.isClassInit(),
                mth.contains(JadxAttrType.SIGNATURE),
                named.size(),
                named.stream()
                                .filter(m -> m.getArgumentsTypes().equals(info.getArgumentsTypes()))
                                .count()
                        > 1);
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
