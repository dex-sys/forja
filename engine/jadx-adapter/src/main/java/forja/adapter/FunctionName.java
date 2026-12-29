package forja.adapter;

import forja.protocol.TraceNode;
import jadx.core.dex.info.ClassInfo;
import jadx.core.dex.instructions.args.ArgType;
import jadx.core.dex.nodes.MethodNode;
import jadx.core.dex.nodes.RootNode;

/**
 * How a graph names a function: see {@link TraceNode}, whose kinds these are.
 *
 * @param name as the code writes it; a constructor's is its class's
 * @param owner its class, with the ones around it: {@code Outer.Inner}
 */
record FunctionName(String kind, String name, String owner, String packageName, String params) {

    static FunctionName of(MethodNode mth) {
        var info = mth.getMethodInfo();
        ClassInfo cls = info.getDeclClass();
        String kind = kind(info.getName());
        return new FunctionName(
                kind,
                kind.equals(TraceNode.CONSTRUCTOR) ? cls.getAliasShortName() : info.getAlias(),
                cls.getAliasNameWithoutPackage(),
                cls.getAliasPkg(),
                Headers.parameters(mth.root(), info.getArgumentsTypes()));
    }

    /** A function that is not in the APK: what the bytecode writes is all there is. */
    static FunctionName of(RootNode root, MethodCode.Ref ref) {
        String type = ref.owner();
        String full =
                type.startsWith("L")
                        ? type.substring(1, type.length() - 1).replace('/', '.')
                        : ArgType.parse(type).toString(); // an array's clone()
        int dot = full.lastIndexOf('.');
        String owner = full.substring(dot + 1).replace('$', '.');
        String kind = kind(ref.name());
        return new FunctionName(
                kind,
                kind.equals(TraceNode.CONSTRUCTOR)
                        ? owner.substring(owner.lastIndexOf('.') + 1)
                        : ref.name(),
                owner,
                dot < 0 ? "" : full.substring(0, dot),
                Headers.parameters(root, ref.args().stream().map(ArgType::parse).toList()));
    }

    private static String kind(String name) {
        return switch (name) {
            case "<init>" -> TraceNode.CONSTRUCTOR;
            case "<clinit>" -> TraceNode.INITIALIZER;
            default -> TraceNode.METHOD;
        };
    }
}
