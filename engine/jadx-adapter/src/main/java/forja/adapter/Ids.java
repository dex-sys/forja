package forja.adapter;

import forja.protocol.NodeIds;
import jadx.core.dex.info.ClassInfo;
import jadx.core.dex.nodes.ClassNode;
import jadx.core.dex.nodes.FieldNode;
import jadx.core.dex.nodes.MethodNode;
import jadx.core.dex.nodes.PackageNode;

/** Node ids of jadx nodes, always from the original (raw) names. */
final class Ids {
    private Ids() {}

    static String of(ClassInfo cls) {
        return NodeIds.ofClass(cls.getRawName());
    }

    static String of(ClassNode cls) {
        return of(cls.getClassInfo());
    }

    static String of(MethodNode mth) {
        var info = mth.getMethodInfo();
        return NodeIds.ofMember(of(info.getDeclClass()), info.getShortId());
    }

    static String of(FieldNode fld) {
        var info = fld.getFieldInfo();
        return NodeIds.ofMember(of(info.getDeclClass()), info.getShortId());
    }

    static String of(PackageNode pkg) {
        return NodeIds.ofPackage(pkg.getPkgInfo().getFullName());
    }
}
