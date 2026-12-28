package forja.adapter;

import jadx.api.JadxArgs;
import jadx.api.deobf.IRenameCondition;
import jadx.core.dex.nodes.ClassNode;
import jadx.core.dex.nodes.FieldNode;
import jadx.core.dex.nodes.MethodNode;
import jadx.core.dex.nodes.PackageNode;
import jadx.core.dex.nodes.RootNode;

/**
 * jadx's own deobfuscation (S3-07), with its rules for what to rename but for the packages: the
 * tree shows them as the APK has them, and the code must say the same.
 */
final class Deobfuscation implements IRenameCondition {
    // Those of jadx's command line and of jadx-gui: JadxArgs has none, and would leave "a" alone.
    private static final int MIN_LENGTH = 3;
    private static final int MAX_LENGTH = 64;

    private final IRenameCondition jadx;

    private Deobfuscation(IRenameCondition jadx) {
        this.jadx = jadx;
    }

    static void turnOn(JadxArgs args) {
        args.setDeobfuscationOn(true);
        args.setDeobfuscationMinLength(MIN_LENGTH);
        args.setDeobfuscationMaxLength(MAX_LENGTH);
        args.setRenameCondition(new Deobfuscation(args.getRenameCondition()));
    }

    @Override
    public void init(RootNode root) {
        jadx.init(root);
    }

    @Override
    public boolean shouldRename(PackageNode pkg) {
        return false;
    }

    @Override
    public boolean shouldRename(ClassNode cls) {
        return jadx.shouldRename(cls);
    }

    @Override
    public boolean shouldRename(FieldNode fld) {
        return jadx.shouldRename(fld);
    }

    @Override
    public boolean shouldRename(MethodNode mth) {
        return jadx.shouldRename(mth);
    }
}
