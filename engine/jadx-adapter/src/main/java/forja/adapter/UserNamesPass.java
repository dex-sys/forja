package forja.adapter;

import jadx.api.plugins.pass.JadxPassInfo;
import jadx.api.plugins.pass.impl.OrderedJadxPassInfo;
import jadx.api.plugins.pass.types.JadxDecompilePass;
import jadx.core.dex.instructions.args.RegisterArg;
import jadx.core.dex.instructions.args.SSAVar;
import jadx.core.dex.nodes.ClassNode;
import jadx.core.dex.nodes.FieldNode;
import jadx.core.dex.nodes.MethodNode;
import jadx.core.dex.nodes.RootNode;
import java.util.List;
import java.util.Map;

/**
 * Gives the user's names to what jadx names as it decompiles (S3-01). Variables have no name of
 * their own to change: they get it each time. jadx also renames some members then (the constants of
 * an obfuscated enum, after their strings), which would undo the user's. After {@code EnumVisitor},
 * which does that, and before the names of the variables are chosen.
 *
 * <p>Instead of jadx's {@code CodeData}: its update goes through every class on each rename.
 */
final class UserNamesPass implements JadxDecompilePass {
    private final UserNames names;

    UserNamesPass(UserNames names) {
        this.names = names;
    }

    @Override
    public JadxPassInfo getInfo() {
        return new OrderedJadxPassInfo("ForjaUserNames", "The names the user gave")
                .after("EnumVisitor")
                .before("ExtractFieldInit");
    }

    @Override
    public void init(RootNode root) {}

    @Override
    public boolean visit(ClassNode cls) {
        if (!names.fields.isEmpty()) {
            for (FieldNode fld : cls.getFields()) {
                String name = names.fields.get(fld.getFieldInfo());
                if (name != null) fld.getFieldInfo().setAlias(name);
            }
        }
        if (!names.methods.isEmpty()) {
            for (MethodNode mth : cls.getMethods()) {
                String name = names.methods.get(mth.getMethodInfo());
                if (name != null) mth.getMethodInfo().setAlias(name);
            }
        }
        return true;
    }

    @Override
    public void visit(MethodNode mth) {
        if (names.variables.isEmpty()) return;
        Map<VarIds.Key, String> wanted = names.variables.get(Ids.of(mth));
        if (wanted == null || mth.getSVars() == null) return;
        List<RegisterArg> args = mth.getArgRegs();
        wanted.forEach((key, name) -> {
            if (key.arg() >= 0) {
                if (args != null && key.arg() < args.size()) {
                    set(args.get(key.arg()).getSVar(), name);
                }
                return;
            }
            for (SSAVar var : mth.getSVars()) {
                if (var.getRegNum() == key.reg() && var.getVersion() == key.ssa()) set(var, name);
            }
        });
    }

    private static void set(SSAVar var, String name) {
        if (var != null && var.isCodeVarSet()) var.getCodeVar().setName(name);
    }
}
