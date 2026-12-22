package forja.adapter;

import jadx.api.deobf.IAliasProvider;
import jadx.api.plugins.pass.JadxPassInfo;
import jadx.api.plugins.pass.impl.OrderedJadxPassInfo;
import jadx.api.plugins.pass.types.JadxPreparePass;
import jadx.core.deobf.NameMapper;
import jadx.core.dex.attributes.AFlag;
import jadx.core.dex.attributes.nodes.RenameReasonAttr;
import jadx.core.dex.nodes.ClassNode;
import jadx.core.dex.nodes.FieldNode;
import jadx.core.dex.nodes.MethodNode;
import jadx.core.dex.nodes.PackageNode;
import jadx.core.dex.nodes.RootNode;

/**
 * Which non-ASCII names are kept (S2-21). jadx renames them all ({@code MainАctivity} → {@code
 * Mainctivity}), so there would be nothing to mark; Forja turns that off and keeps the names made
 * of letters and digits that can be seen and read left to right. The rest are renamed as jadx
 * would: invisible characters, and marks and right-to-left letters that reorder the code around
 * them, cannot be marked. This runs just before jadx's own renaming, which still deals with invalid
 * names and clashes. ASCII names are left to it, as before.
 */
final class OddNamesPass implements JadxPreparePass {

    /** Whether Forja shows the name as the APK has it. */
    static boolean keeps(String name) {
        return name.codePoints().allMatch(OddNamesPass::keeps);
    }

    private static boolean keeps(int c) {
        if (c < 128) return NameMapper.isPrintableAsciiCodePoint(c);
        if (!Character.isLetterOrDigit(c)) return false;
        // Hangul fillers: letters to Unicode, blank on screen.
        if (c == 0x115F || c == 0x1160 || c == 0x3164 || c == 0xFFA0) return false;
        byte direction = Character.getDirectionality(c);
        return direction == Character.DIRECTIONALITY_LEFT_TO_RIGHT
                || direction == Character.DIRECTIONALITY_EUROPEAN_NUMBER;
    }

    @Override
    public JadxPassInfo getInfo() {
        return new OrderedJadxPassInfo("ForjaOddNames", "Rename the names that cannot be read")
                .after("SourceFileRename")
                .before("RenameVisitor");
    }

    @Override
    public void init(RootNode root) {
        IAliasProvider aliases = root.getArgs().getAliasProvider();
        for (ClassNode cls : root.getClasses(true)) {
            checkClass(aliases, cls);
            for (FieldNode fld : cls.getFields()) {
                if (keeps(fld.getAlias())) continue;
                fld.rename(aliases.forField(fld));
                fld.addAttr(new RenameReasonAttr(fld, false, true));
            }
            // Renaming a method renames the ones it overrides or is overridden by.
            for (MethodNode mth : cls.getMethods()) {
                if (mth.getAccessFlags().isConstructor() || keeps(mth.getAlias())) continue;
                mth.rename(aliases.forMethod(mth));
                mth.addAttr(new RenameReasonAttr(mth, false, true));
            }
        }
        boolean packages = false;
        for (PackageNode pkg : root.getPackages()) {
            if (keeps(pkg.getAliasPkgInfo().getName())) continue;
            pkg.setLeafAlias(aliases.forPackage(pkg), false);
            packages = true;
        }
        if (packages) root.runPackagesUpdate();
    }

    /**
     * Unlike methods and fields, jadx strips the non-ASCII letters of a class name even with that
     * rename off: a kept one must be marked as not to rename. The rest jadx strips as always,
     * except when nothing would be left, which it now answers with {@code C}.
     */
    private static void checkClass(IAliasProvider aliases, ClassNode cls) {
        String name = cls.getClassInfo().getAliasShortName();
        if (cls.contains(AFlag.DONT_RENAME) || name.chars().allMatch(c -> c < 128)) return;
        if (keeps(name)) {
            if (!NameMapper.isValidIdentifier(name)) return; // jadx's own reasons still apply
            if (!isNamedAsAnOuterClass(cls, name)) {
                cls.add(AFlag.DONT_RENAME);
                return;
            }
        } else if (!NameMapper.removeNonPrintableCharacters(name).isEmpty()) {
            return;
        }
        cls.rename(aliases.forClass(cls));
        cls.addAttr(new RenameReasonAttr(cls).notPrintable());
    }

    /** Java does not allow it: jadx renames such a class, which DONT_RENAME would skip. */
    private static boolean isNamedAsAnOuterClass(ClassNode cls, String name) {
        for (ClassNode outer = cls.getParentClass();
                outer != null && outer != cls;
                cls = outer, outer = outer.getParentClass()) {
            if (outer.getClassInfo().getAliasShortName().equals(name)) return true;
        }
        return false;
    }
}
