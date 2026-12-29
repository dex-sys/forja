package forja.contract;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import forja.adapter.InputException;
import forja.adapter.JadxProject;
import forja.adapter.OpenListener;
import forja.adapter.UnknownNodeException;
import forja.protocol.MethodSignatureResult;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/**
 * {@code method/signature} (S3-06): the raw names and types a Frida script needs. The smali is
 * written here, with escapes for what is not ASCII.
 */
class MethodSignatureContractTest {

    private static final String C = "Lcom/forja/sig/Outer;";
    private static final String INNER = "Lcom/forja/sig/Outer$Inner$Deep;";
    private static final String ODD = "Lcom/forja/sig/Cl\u00e1se;";
    private static final String LIST = "(Ljava/util/List<Ljava/util/Map<TK;[I>;>;)V";
    private static JadxProject project;

    @TempDir static Path dir;

    @BeforeAll
    static void open() throws IOException, InputException {
        var files =
                List.of(
                        write(
                                "outer",
                                C,
                                "",
                                empty("public", "all(ZBSCIJFD)V"),
                                empty(
                                        "public static",
                                        "arrays([B[[I[Ljava/lang/String;[[L"
                                                + "com/forja/sig/Outer$Inner$Deep;)[J"),
                                empty("public constructor", "<init>(I)V"),
                                empty("public constructor", "<init>(Ljava/lang/Number;)V")
                                        .replace(
                                                "    .registers",
                                                "    .annotation system"
                                                    + " Ldalvik/annotation/Signature;\n"
                                                    + "        value = { \"<T:Ljava/lang/Number;\","
                                                    + " \">(TT;)V\" }\n"
                                                    + "    .end annotation\n"
                                                    + "    .registers"),
                                generic("<init>(Ljava/lang/String;ILjava/util/List;)V", LIST),
                                generic("<init>(Ljava/util/List;I)V", LIST.replace(")", "I)")),
                                generic("<init>(JJ)V", "nonsense"),
                                empty("public static", "$one(I)V"),
                                empty("public static", "$two(I)V"),
                                empty("public static", "_$two(I)V"),
                                empty("static constructor", "<clinit>()V"),
                                ".method public native fast(I)J\n.end method\n",
                                empty("public", "over(I)V"),
                                empty("public", "over(J)V"),
                                empty("public", "get()Ljava/lang/Object;"),
                                empty("public", "get()Ljava/lang/String;"),
                                empty("public", "of(" + INNER + ")" + INNER)),
                        write("deep", INNER, "", empty("public", "run()V")),
                        write(
                                "odd",
                                ODD,
                                "abstract",
                                ".method public abstract d\u00f3()V\n.end method\n"),
                        write(
                                "space",
                                "Lcom/forja/sig/Space;",
                                "",
                                empty("public", "`two words`()V")));
        project = JadxProject.open(files, JadxProject.Options.defaults(), OpenListener.NONE);
    }

    @AfterAll
    static void close() {
        project.close();
        project = null;
    }

    private static String empty(String flags, String signature) {
        return ".method "
                + flags
                + " "
                + signature
                + "\n    .registers 24\n    const/4 v0, 0\n    "
                + ending(signature.substring(signature.lastIndexOf(')') + 1))
                + "\n.end method\n";
    }

    /** A constructor whose class file says {@code signature}. */
    private static String generic(String constructor, String signature) {
        return empty("public constructor", constructor)
                .replace(
                        "    .registers",
                        "    .annotation system Ldalvik/annotation/Signature;\n        value = { \""
                                + signature
                                + "\" }\n    .end annotation\n    .registers");
    }

    private static String ending(String returns) {
        if (returns.equals("V")) return "return-void";
        return returns.startsWith("L") || returns.startsWith("[")
                ? "return-object v0"
                : "return v0";
    }

    private static Path write(String file, String id, String flags, String... methods)
            throws IOException {
        return Files.writeString(
                dir.resolve(file + ".smali"),
                ".class public "
                        + flags
                        + " "
                        + id
                        + "\n.super Ljava/lang/Object;\n"
                        + String.join("", methods));
    }

    private static MethodSignatureResult of(String id) {
        return project.methodSignature(id);
    }

    @Test
    void everyPrimitive() {
        var s = of(C + "->all(ZBSCIJFD)V");
        assertThat(s.methodId()).isEqualTo(C + "->all(ZBSCIJFD)V");
        assertThat(s.className()).isEqualTo("com.forja.sig.Outer");
        assertThat(s.name()).isEqualTo("all");
        assertThat(s.params())
                .containsExactly(
                        "boolean", "byte", "short", "char", "int", "long", "float", "double");
        assertThat(s.returns()).isEqualTo("void");
        assertThat(s.isStatic() || s.isNative() || s.isAbstract()).isFalse();
        assertThat(s.isConstructor() || s.isStaticInit() || s.sameParams()).isFalse();
        assertThat(s.overloads()).isEqualTo(1);
    }

    @Test
    void arraysAndStatic() {
        var s = of(C + "->arrays([B[[I[Ljava/lang/String;[[Lcom/forja/sig/Outer$Inner$Deep;)[J");
        assertThat(s.params())
                .containsExactly(
                        "[B", "[[I", "[Ljava.lang.String;", "[[Lcom.forja.sig.Outer$Inner$Deep;");
        assertThat(s.returns()).isEqualTo("[J");
        assertThat(s.isStatic()).isTrue();
    }

    @Test
    void innerAndNestedClassesKeepTheirDollars() {
        assertThat(of(INNER + "->run()V").className()).isEqualTo("com.forja.sig.Outer$Inner$Deep");
        var s = of(C + "->of(" + INNER + ")" + INNER);
        assertThat(s.params()).containsExactly("com.forja.sig.Outer$Inner$Deep");
        assertThat(s.returns()).isEqualTo("com.forja.sig.Outer$Inner$Deep");
    }

    @Test
    void theKinds() {
        var constructor = of(C + "-><init>(I)V");
        assertThat(constructor.name()).isEqualTo("<init>");
        assertThat(constructor.isConstructor()).isTrue();
        assertThat(constructor.isStaticInit()).isFalse();
        assertThat(constructor.isGeneric()).isFalse();
        var generic = of(C + "-><init>(Ljava/lang/Number;)V");
        assertThat(generic.isGeneric()).isTrue();
        assertThat(generic.params()).containsExactly("java.lang.Number");
        var clinit = of(C + "-><clinit>()V");
        assertThat(clinit.isStaticInit()).isTrue();
        assertThat(clinit.isConstructor()).isFalse();
        var fast = of(C + "->fast(I)J");
        assertThat(fast.isNative()).isTrue();
        assertThat(fast.returns()).isEqualTo("long");
        assertThat(of(ODD + "->d\u00f3()V").isAbstract()).isTrue();
    }

    /** Frida reads the generic signature, where the ones the compiler adds are not. */
    @Test
    void aConstructorWhoseSignatureHidesParameters() {
        assertThat(of(C + "-><init>(Ljava/lang/String;ILjava/util/List;)V").hiddenParams())
                .isTrue();
        assertThat(of(C + "-><init>(JJ)V").hiddenParams()).isTrue();
        assertThat(of(C + "-><init>(Ljava/util/List;I)V").hiddenParams()).isFalse();
        assertThat(of(C + "-><init>(Ljava/lang/Number;)V").hiddenParams()).isFalse();
        assertThat(of(C + "-><init>(I)V").hiddenParams()).isFalse();
    }

    /** Frida keeps {@code $two} as {@code _$two}. */
    @Test
    void aDollarNameCountsWithTheOneFridaMixesItWith() {
        assertThat(of(C + "->$one(I)V").sameParams()).isFalse();
        for (String name : new String[] {"$two", "_$two"}) {
            var s = of(C + "->" + name + "(I)V");
            assertThat(s.name()).isEqualTo(name);
            assertThat(s.overloads()).isEqualTo(2);
            assertThat(s.sameParams()).isTrue();
        }
    }

    @Test
    void overloadsByTypeAndByReturnType() {
        var byType = of(C + "->over(J)V");
        assertThat(byType.params()).containsExactly("long");
        assertThat(byType.overloads()).isEqualTo(2);
        assertThat(byType.sameParams()).isFalse();
        var byReturn = of(C + "->get()Ljava/lang/String;");
        assertThat(byReturn.returns()).isEqualTo("java.lang.String");
        assertThat(byReturn.overloads()).isEqualTo(2);
        assertThat(byReturn.sameParams()).isTrue();
    }

    @Test
    void namesThatAreNotAsciiOrHaveSpaces() {
        var s = of(ODD + "->d\u00f3()V");
        assertThat(s.className()).isEqualTo("com.forja.sig.Cl\u00e1se");
        assertThat(s.name()).isEqualTo("d\u00f3");
        assertThat(of("Lcom/forja/sig/Space;->two words()V").name()).isEqualTo("two words");
    }

    @Test
    void onlyMethodsOfTheApk() {
        for (String id :
                new String[] {
                    "", C, C + "->nope()V", "Ljava/lang/String;->length()I", "x->y()V", "->y()V"
                }) {
            assertThatThrownBy(() -> of(id)).as(id).isInstanceOf(UnknownNodeException.class);
        }
    }
}
