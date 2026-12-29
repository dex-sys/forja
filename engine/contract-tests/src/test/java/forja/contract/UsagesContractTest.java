package forja.contract;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import forja.adapter.JadxProject;
import forja.adapter.UnknownNodeException;
import forja.protocol.TreeNode;
import forja.protocol.UsagePlace;
import forja.protocol.UsagesInResult;
import java.util.List;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;

/** {@code node/usages} and {@code node/usagesIn} (S2-04). */
class UsagesContractTest {

    private static final String PKG = "Lcom/forja/fixtures/";
    private static JadxProject project;

    @BeforeAll
    static void open() {
        project = Fixtures.open();
    }

    @AfterAll
    static void close() {
        project.close();
    }

    private static List<String> users(String nodeId) {
        return project.usages(nodeId).classes().stream().map(TreeNode::id).toList();
    }

    /** Each place names the symbol where the code says, and its line is the code's line. */
    private static List<UsagePlace> places(String nodeId, String classId, String name) {
        UsagesInResult r = project.usagesIn(nodeId, classId);
        String code = project.classCode(classId).code();
        String[] lines = code.split("\n", -1);
        for (UsagePlace p : r.places()) {
            assertThat(code.substring(p.start(), p.end())).isEqualTo(name);
            assertThat(p.text().substring(p.from(), p.to())).isEqualTo(name);
            assertThat(lines[p.line() - 1].strip()).isEqualTo(p.text());
        }
        return r.places();
    }

    @Test
    void aClassIsUsedWhereverItIsNamed() {
        // Dog extends Animal; Animal names itself in its own code.
        assertThat(users(PKG + "Animal;")).contains(PKG + "Animal;", PKG + "Dog;");
        assertThat(places(PKG + "Animal;", PKG + "Dog;", "Animal")).isNotEmpty();
    }

    @Test
    void aMethodIsUsedWhereItIsCalled() {
        assertThat(users(PKG + "Calc;->add(II)I")).containsExactly(PKG + "Calc;");
        // sum() calls this overload once; the other overloads are other symbols.
        assertThat(places(PKG + "Calc;->add(II)I", PKG + "Calc;", "add")).hasSize(1);
    }

    @Test
    void aFieldIsUsedWhereItIsRead() {
        String low = PKG + "Config$Level;->LOW:" + PKG + "Config$Level;";
        // An inner class's member: the places are in the code of its top-level class.
        assertThat(users(low)).containsExactly(PKG + "Config;");
        assertThat(places(low, PKG + "Config;", "LOW")).isNotEmpty();
    }

    @Test
    void aSuperCallIsWritten() {
        String ctor = PKG + "Animal;-><init>(Ljava/lang/String;)V";
        assertThat(project.usages(ctor).used()).contains(PKG + "Dog;");
        assertThat(places(ctor, PKG + "Dog;", "super")).hasSize(1);
    }

    @Test
    void aConstructorIsUsedByNew() {
        String ctor = PKG + "Outer$Inner;-><init>()V";
        assertThat(users(ctor)).contains(PKG + "Holder;");
        // `new Outer.Inner()`: the annotation is on the class name, the one after `new`.
        List<UsagePlace> news = places(ctor, PKG + "Holder;", "Inner");
        assertThat(news).hasSize(1);
        assertThat(news.getFirst().text()).contains("new ");
    }

    @Test
    void eachConstructorOverloadHasItsOwnCalls() {
        // make() holds new Calc(), new Calc(7), new Calc(1, 2) and new Calc[3]; jadx marks each
        // call as the class, so the overload is told by the number of arguments.
        String calc = PKG + "Calc;";
        assertThat(places(calc + "-><init>()V", calc, "Calc")).hasSize(1);
        assertThat(places(calc + "-><init>(II)V", calc, "Calc")).hasSize(1);
        // Calc(int) and Calc(String) both take one argument: both get the call.
        assertThat(places(calc + "-><init>(I)V", calc, "Calc")).hasSize(1);
        assertThat(places(calc + "-><init>(Ljava/lang/String;)V", calc, "Calc")).hasSize(1);
        // An array of Calc calls no constructor.
        assertThat(places(calc + "-><init>()V", calc, "Calc"))
                .noneMatch(p -> p.text().substring(p.to()).startsWith("["));
    }

    @Test
    void anOuterClassIsNotConstructedByNewOfItsInnerClass() {
        // Holder's `new Outer.Inner()` names Outer, but calls Inner's constructor.
        assertThat(places(PKG + "Outer;-><init>()V", PKG + "Holder;", "Outer")).isEmpty();
        assertThat(places(PKG + "Outer$Inner;-><init>()V", PKG + "Holder;", "Inner")).hasSize(1);
    }

    @Test
    void anInnerClassIsUsedFromOtherClasses() {
        assertThat(users(PKG + "Outer$Inner;")).contains(PKG + "Holder;", PKG + "Outer;");
        // The field's type, the constructor call and the method's return type.
        assertThat(places(PKG + "Outer$Inner;", PKG + "Holder;", "Inner")).hasSizeGreaterThan(1);
    }

    @Test
    void anOuterClassIsUsedWhereItsInnerClassIsNamed() {
        // Holder names `Outer.Inner` and never Outer alone; jadx records only Outer$Inner.
        assertThat(users(PKG + "Outer;")).contains(PKG + "Holder;");
        assertThat(places(PKG + "Outer;", PKG + "Holder;", "Outer")).hasSizeGreaterThan(1);
    }

    @Test
    void aConstantMayBeUsedWhereJadxDoesNotList() {
        // Config.NAME is a String constant: javac copies "forja" into the code that uses it.
        assertThat(project.usages(PKG + "Config;->NAME:Ljava/lang/String;").partial()).isTrue();
        assertThat(project.usages(PKG + "Config;").partial()).isTrue();
        // A method, a plain field: jadx lists every use.
        assertThat(project.usages(PKG + "Calc;->add(II)I").partial()).isFalse();
        assertThat(project.usages(PKG + "Config;->counter:I").partial()).isFalse();
        // Searching everywhere lists every top-level class, and is complete.
        var all = project.usages(PKG + "Config;->NAME:Ljava/lang/String;", true);
        assertThat(all.partial()).isFalse();
        assertThat(all.classes()).hasSize(project.classCount());
    }

    @Test
    void declarationsAreNotUsages() {
        assertThat(project.usagesIn(PKG + "Calc;->add(DD)D", PKG + "Calc;").places())
                .allSatisfy(p -> assertThat(p.text()).doesNotContain("public static double add"));
    }

    @Test
    void unknownSymbolsAreRefused() {
        assertThatThrownBy(() -> project.usages(PKG + "Nope;"))
                .isInstanceOf(UnknownNodeException.class);
        assertThatThrownBy(() -> project.usages(PKG + "Calc;->nope()V"))
                .isInstanceOf(UnknownNodeException.class);
        assertThatThrownBy(() -> project.usages("pkg:com.forja.fixtures"))
                .isInstanceOf(UnknownNodeException.class);
        assertThatThrownBy(() -> project.usages("local:12"))
                .isInstanceOf(UnknownNodeException.class);
        assertThatThrownBy(() -> project.usagesIn(PKG + "Calc;", PKG + "Nope;"))
                .isInstanceOf(UnknownNodeException.class);
    }
}
