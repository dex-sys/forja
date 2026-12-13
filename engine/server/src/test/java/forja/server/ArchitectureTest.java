package forja.server;

import static com.tngtech.archunit.lang.syntax.ArchRuleDefinition.classes;
import static com.tngtech.archunit.lang.syntax.ArchRuleDefinition.noClasses;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.tngtech.archunit.core.domain.JavaClasses;
import com.tngtech.archunit.core.importer.ClassFileImporter;
import com.tngtech.archunit.core.importer.ImportOption;
import com.tngtech.archunit.lang.ArchRule;
import forja.archfixture.UsesJadx;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;

/** Architecture rules of the engine (ADR-0005). */
class ArchitectureTest {

    private static JavaClasses engine;

    @BeforeAll
    static void importEngine() {
        engine =
                new ClassFileImporter()
                        .withImportOption(ImportOption.Predefined.DO_NOT_INCLUDE_TESTS)
                        .importPackages("forja");
        assertThat(engine).as("engine classes found").isNotEmpty();
    }

    private static final ArchRule ONLY_THE_ADAPTER_TOUCHES_JADX =
            noClasses()
                    .that()
                    .resideOutsideOfPackage("forja.adapter..")
                    .should()
                    .dependOnClassesThat()
                    .resideInAPackage("jadx..")
                    .because("ADR-0005: jadx is only used through the jadx-adapter module");

    @Test
    void onlyTheAdapterTouchesJadx() {
        assertThat(engine.containPackage("forja.adapter"))
                .as("the adapter is checked too")
                .isTrue();
        ONLY_THE_ADAPTER_TOUCHES_JADX.check(engine);
    }

    @Test
    void theJadxRuleCatchesAViolation() {
        JavaClasses violating = new ClassFileImporter().importClasses(UsesJadx.class);
        assertThatThrownBy(() -> ONLY_THE_ADAPTER_TOUCHES_JADX.check(violating))
                .isInstanceOf(AssertionError.class)
                .hasMessageContaining(UsesJadx.class.getName())
                .hasMessageContaining("jadx.api.JadxDecompiler");
    }

    @Test
    void protocolOnlyDependsOnTheJdk() {
        classes()
                .that()
                .resideInAPackage("forja.protocol..")
                .should()
                .onlyDependOnClassesThat()
                .resideInAnyPackage("java..", "forja.protocol..")
                .because("the protocol DTOs are mirrored in TypeScript and must stay plain")
                .check(engine);
    }
}
