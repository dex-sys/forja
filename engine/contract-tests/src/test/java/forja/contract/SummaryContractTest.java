package forja.contract;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.tuple;

import forja.adapter.JadxProject;
import forja.adapter.OpenListener;
import forja.fixture.FixtureApk;
import forja.protocol.ApkSummaryResult;
import forja.protocol.CodeAnnotation;
import forja.protocol.SummaryComponent;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/**
 * The summary of an APK (S2-14) on a binary Manifest, as real ones are: jadx writes there the
 * classes' aliases, an inner class after a dot.
 */
class SummaryContractTest {

    private static final String PACKAGE = "Lcom/forja/summary/";

    @TempDir static Path tmp;
    private static Path apk;

    @BeforeAll
    static void build() throws Exception {
        apk = tmp.resolve("summary.apk");
        FixtureApk.main(
                new String[] {
                    apk.toString(), "src/fixture/summary-apk", "src/fixture/summary-smali"
                });
    }

    private static JadxProject open() throws Exception {
        return JadxProject.open(List.of(apk), JadxProject.Options.defaults(), OpenListener.NONE);
    }

    @Test
    void readsABinaryManifest() throws Exception {
        try (JadxProject project = open()) {
            ApkSummaryResult s = project.summary(() -> {});
            assertThat(s.status()).isEqualTo(ApkSummaryResult.OK);
            assertThat(
                            List.of(
                                    s.packageName(),
                                    s.versionName(),
                                    s.versionCode(),
                                    s.minSdk(),
                                    s.targetSdk()))
                    .containsExactly("com.forja.summary", "1.4.2", "42", "21", "30");
            assertThat(List.of(s.debuggable(), s.allowBackup(), s.cleartext()))
                    .extracting("value", "declared")
                    .containsExactly(
                            tuple("true", true), tuple("true", false), tuple("false", true));
            assertThat(s.permissions())
                    .extracting("name", "maxSdk")
                    .containsExactly(
                            tuple("android.permission.INTERNET", null),
                            tuple("android.permission.WRITE_EXTERNAL_STORAGE", "28"),
                            tuple("com.forja.p\u0430yments.READ", null));
        }
    }

    @Test
    void componentsLeadToTheirClass() throws Exception {
        try (JadxProject project = open()) {
            assertThat(project.summary(() -> {}).components())
                    .extracting("kind", "name", "classId", "target", "why")
                    .containsExactly(
                            tuple(
                                    "activity",
                                    "com.forja.summary.MainActivity",
                                    PACKAGE + "MainActivity;",
                                    null,
                                    SummaryComponent.DECLARED),
                            tuple(
                                    "activity-alias",
                                    "com.forja.summary.Launcher",
                                    PACKAGE + "MainActivity;",
                                    "com.forja.summary.MainActivity",
                                    SummaryComponent.FILTER),
                            tuple(
                                    "service",
                                    "com.forja.summary.Outer$Sync",
                                    PACKAGE + "Outer$Sync;",
                                    null,
                                    SummaryComponent.FILTER),
                            tuple(
                                    "receiver",
                                    "com.vendor.sdk.BootReceiver",
                                    null,
                                    null,
                                    SummaryComponent.DECLARED));
        }
    }

    /** The ids are Android's and the namespace is not: Android would export it all the same. */
    @Test
    void aStrangeNamespaceHidesNothing(@TempDir Path dir) throws Exception {
        Path res = Files.createDirectory(dir.resolve("res"));
        Files.writeString(
                res.resolve("AndroidManifest.xml"),
                """
                <manifest xmlns:android="http://schemas.android.com/apk/res/android"
                    xmlns:odd="urn:forja:odd" package="com.forja.summary">
                  <application odd:debuggable="true">
                    <activity android:name=".MainActivity" odd:exported="true"/>
                  </application>
                </manifest>
                """);
        Path odd = dir.resolve("odd.apk");
        FixtureApk.main(new String[] {odd.toString(), res.toString(), "src/fixture/summary-smali"});
        try (JadxProject project =
                JadxProject.open(List.of(odd), JadxProject.Options.defaults(), OpenListener.NONE)) {
            ApkSummaryResult s = project.summary(() -> {});
            assertThat(s.odd()).isTrue();
            assertThat(s.debuggable().value()).isEqualTo("true");
            assertThat(s.components())
                    .extracting("classId")
                    .containsExactly(PACKAGE + "MainActivity;");
        }
    }

    /** jadx puts the new name in the Manifest it writes: the summary keeps the one Android uses. */
    @Test
    void aRenamedClassKeepsItsNameAndItsLink() throws Exception {
        try (JadxProject project = open()) {
            assertThat(project.rename(PACKAGE + "MainActivity;", "Home").refused()).isNull();
            assertThat(project.rename(PACKAGE + "Outer$Sync;", "Worker").refused()).isNull();
            assertThat(project.summary(() -> {}).components())
                    .extracting("name", "classId", "target")
                    .startsWith(
                            tuple(
                                    "com.forja.summary.MainActivity",
                                    PACKAGE + "MainActivity;",
                                    null),
                            tuple(
                                    "com.forja.summary.Launcher",
                                    PACKAGE + "MainActivity;",
                                    "com.forja.summary.MainActivity"),
                            tuple("com.forja.summary.Outer$Sync", PACKAGE + "Outer$Sync;", null));
        }
    }

    /** An inner class is written with a dot, and a renamed one with its new name (#184). */
    @Test
    void theManifestLeadsToItsClassesByTheNamesItShows() throws Exception {
        try (JadxProject project = open()) {
            String main = "Lcom/forja/summary/MainActivity;";
            assertThat(leads(project)).contains(main, "Lcom/forja/summary/Outer$Sync;");
        }
        try (JadxProject project = open()) {
            // Before jadx writes the Manifest, which it does once.
            assertThat(project.rename("Lcom/forja/summary/MainActivity;", "Door").refused())
                    .isNull();
            assertThat(leads(project)).contains("Lcom/forja/summary/MainActivity;");
        }
    }

    private static List<String> leads(JadxProject project) {
        return project.resourceContent("res:AndroidManifest.xml").annotations().stream()
                .map(CodeAnnotation::nodeId)
                .toList();
    }
}
