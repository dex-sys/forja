package forja.adapter;

import static org.assertj.core.api.Assertions.assertThat;

import forja.protocol.CodeAnnotation;
import forja.protocol.NodeIds;
import java.util.List;
import java.util.Set;
import org.junit.jupiter.api.Test;

/**
 * Which names in the Manifest {@link ManifestAnnotations} takes for classes, and how it reads them.
 */
class ManifestAnnotationsTest {

    private static final Set<String> PROJECT =
            Set.of(
                    "Lcom/a/Main;",
                    "Lcom/a/App;",
                    "Lcom/a/ui/Settings;",
                    "Lcom/b/Sync;",
                    "Lcom/a/Main$Alias;");

    private static List<String> named(String code) {
        List<CodeAnnotation> out =
                ManifestAnnotations.of(
                        code,
                        name -> {
                            String id = NodeIds.ofClass(name);
                            return PROJECT.contains(id) ? id : null;
                        });
        return out.stream()
                .map(a -> code.substring(a.start(), a.end()) + " " + a.nodeId())
                .toList();
    }

    @Test
    void readsTheComponentsAsAndroidDoes() {
        String code =
                """
                <manifest xmlns:android="http://schemas.android.com/apk/res/android"
                    package="com.a">
                    <application android:name=".App" android:backupAgent="com.a.Missing">
                        <activity android:name="Main"/>
                        <activity android:name=".ui.Settings" android:exported="true"/>
                        <activity-alias android:name=".Main$Alias" android:targetActivity=".Main"/>
                        <service android:name="com.b.Sync"/>
                    </application>
                </manifest>
                """;
        assertThat(named(code))
                .containsExactly(
                        ".App Lcom/a/App;",
                        "Main Lcom/a/Main;",
                        ".ui.Settings Lcom/a/ui/Settings;",
                        ".Main$Alias Lcom/a/Main$Alias;",
                        ".Main Lcom/a/Main;",
                        "com.b.Sync Lcom/b/Sync;");
    }

    @Test
    void leavesOutWhatIsNotAComponentOrNotInTheProject() {
        String code =
                """
                <manifest package="com.a">
                    <uses-permission android:name="com.a.Main"/>
                    <meta-data android:name="com.a.App" android:value=".App"/>
                    <receiver android:name="androidx.work.Receiver"/>
                    <provider android:name=""/>
                </manifest>
                """;
        assertThat(named(code)).isEmpty();
    }

    @Test
    void qualifiesNamesInTheManifestsPackage() {
        assertThat(ManifestAnnotations.qualified(".Main", "com.a")).isEqualTo("com.a.Main");
        assertThat(ManifestAnnotations.qualified("Main", "com.a")).isEqualTo("com.a.Main");
        assertThat(ManifestAnnotations.qualified("com.b.Main", "com.a")).isEqualTo("com.b.Main");
        assertThat(ManifestAnnotations.qualified("Main", "")).isEqualTo("Main");
    }
}
