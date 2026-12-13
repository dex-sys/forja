package forja.archfixture;

/** Breaks ADR-0005 on purpose: proves that ArchitectureTest catches it. Test code only. */
public final class UsesJadx {
    private UsesJadx() {}

    public static String jadxVersion() {
        return jadx.api.JadxDecompiler.getVersion();
    }
}
