package forja.adapter;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.tuple;

import forja.protocol.ApkSummaryResult;
import forja.protocol.SummaryComponent;
import forja.protocol.SummaryPermission;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;

/** What the Manifest says of the APK (S2-14), which comes from a hostile APK. */
class ApkSummaryTest {

    private static final String ANDROID =
            "xmlns:android=\"http://schemas.android.com/apk/res/android\"";

    /** Every class is in the APK, by its own name. */
    private static final ApkSummary.Classes ALL =
            new ApkSummary.Classes() {
                @Override
                public ApkSummary.Found named(String name) {
                    return raw(name);
                }

                @Override
                public ApkSummary.Found raw(String name) {
                    return new ApkSummary.Found(name, "L" + name.replace('.', '/') + ";");
                }
            };

    private static ApkSummaryResult read(String xml) {
        return ApkSummary.read(xml, ALL, () -> {});
    }

    /** A Manifest of the package {@code a} with those elements. */
    private static ApkSummaryResult manifest(String sdk, String application, String inside) {
        return read(
                "<manifest %s package=\"a\">%s<application %s>%s</application></manifest>"
                        .formatted(ANDROID, sdk, application, inside));
    }

    private static String sdk(String target) {
        return "<uses-sdk android:targetSdkVersion=\"" + target + "\"/>";
    }

    @ParameterizedTest
    @ValueSource(strings = {"activity", "activity-alias", "service", "receiver"})
    void aFilterExportsWhatDoesNotSay(String kind) {
        String all =
                """
                <%1$s android:name=".Yes" android:exported="true"/>
                <%1$s android:name=".No" android:exported="false"><intent-filter/></%1$s>
                <%1$s android:name=".Filter"><intent-filter/></%1$s>
                <%1$s android:name=".None"><meta-data><intent-filter/></meta-data></%1$s>
                <%1$s android:name=".Ref" android:exported="@bool/x"/>
                """
                        .formatted(kind);
        assertThat(manifest(sdk("34"), "", all).components())
                .extracting("kind", "name", "why", "exported")
                .containsExactly(
                        tuple(kind, "a.Yes", SummaryComponent.DECLARED, "true"),
                        tuple(kind, "a.Filter", SummaryComponent.FILTER, null),
                        tuple(kind, "a.Ref", SummaryComponent.UNKNOWN, "@bool/x"));
    }

    @ParameterizedTest
    @CsvSource({"16,true", "17,false", "Tiramisu,false", "none,true"})
    void aProviderFollowsTheTargetAndNotItsFilters(String target, boolean exported) {
        String provider = "<provider android:name='.P'><intent-filter/></provider>";
        // After the application, it still counts.
        ApkSummaryResult s =
                read(
                        "<manifest %s package='a'><application>%s</application>%s</manifest>"
                                .formatted(
                                        ANDROID,
                                        provider,
                                        target.equals("none") ? "" : sdk(target)));
        if (exported) {
            assertThat(s.components())
                    .extracting(SummaryComponent::why)
                    .containsExactly(SummaryComponent.OLD_PROVIDER);
        } else {
            assertThat(s.components()).isEmpty();
        }
    }

    @Test
    void anAliasIsExportedByItselfAndOpensItsTarget() {
        String inside =
                """
                <activity android:name=".Main" android:exported="true" android:permission="p"/>
                <activity-alias android:name=".A" android:targetActivity=".Main"/>
                <activity-alias android:name=".B" android:targetActivity=".Main">
                    <intent-filter/>
                </activity-alias>
                """;
        assertThat(manifest("", "android:permission='all'", inside).components())
                .extracting("name", "classId", "target", "permission")
                .containsExactly(
                        tuple("a.Main", "La/Main;", null, "p"),
                        tuple("a.B", "La/Main;", "a.Main", null));
    }

    @Test
    void whatRunsInAnotherProcessIsToldExportedOrNot() {
        String inside =
                """
                <activity android:name=".Main" android:exported="true"/>
                <activity android:name=".Preview" android:process=":preview"/>
                <service android:name=".Sync" android:process=":preview" android:exported="true"/>
                <service android:name="b.Own" android:process="b.own"/>
                <activity android:name=".Same" android:process="a"/>
                <activity-alias android:name=".Alias" android:process=":x"/>
                <activity android:process=":nameless"/>
                """;
        assertThat(manifest("", "", inside).processes())
                .extracting("name", "classes")
                .containsExactly(
                        tuple("a:preview", java.util.List.of("a.Preview", "a.Sync")),
                        tuple("b.own", java.util.List.of("b.Own")));
        // The whole app has another one: that is its main one.
        ApkSummaryResult all =
                manifest("", "android:process=':all'", inside.replace(":preview", ":all"));
        assertThat(all.mainProcess()).isEqualTo("a:all");
        assertThat(all.processes()).extracting("name").containsExactly("b.own", "a");
        assertThat(manifest("", "", "").mainProcess()).isEqualTo("a");
    }

    @Test
    void permissionsComeFromTheApplicationUnlessTheComponentSays() {
        String inside =
                """
                <service android:name=".S" android:exported="true"/>
                <service android:name=".Open" android:exported="true" android:permission=""/>
                <provider android:name=".P" android:exported="true" android:readPermission="r"/>
                <provider android:name=".Q" android:exported="true" android:permission="q"/>
                """;
        assertThat(manifest("", "android:permission='all'", inside).components())
                .extracting("name", "permission", "readPermission", "writePermission")
                .containsExactly(
                        tuple("a.S", "all", null, null),
                        tuple("a.Open", null, null, null),
                        tuple("a.P", null, "r", "all"),
                        tuple("a.Q", "q", null, null));
    }

    @Test
    void theDefaultsFollowTheTarget() {
        ApkSummaryResult s = manifest(sdk("27"), "android:debuggable='@bool/d'", "");
        assertThat(java.util.List.of(s.debuggable(), s.allowBackup(), s.cleartext()))
                .extracting("value", "declared")
                .containsExactly(
                        tuple("@bool/d", true), tuple("true", false), tuple("true", false));
        assertThat(manifest(sdk("28"), "", "").cleartext().value()).isEqualTo("false");
        assertThat(manifest(sdk("Baklava"), "", "").target()).isEqualTo(ApkSummary.NEWEST);
        // Without a target it is the minimum, and without that, 1.
        ApkSummaryResult min = manifest("<uses-sdk android:minSdkVersion='28'/>", "", "");
        assertThat(min.target()).isEqualTo(28);
        assertThat(min.targetSdk()).isNull();
        assertThat(manifest("", "", "").target()).isEqualTo(1);
    }

    @Test
    void prefixesDoNotMatterAndElementsCountByPlace() {
        ApkSummaryResult s =
                read(
                        """
                        <manifest xmlns:a="http://schemas.android.com/apk/res/android"
                            package="a">
                          <x><uses-permission a:name="deep"/></x>
                          <uses-permission a:name="yes"/>
                          <activity a:name=".Out" a:exported="true"/>
                          <application a:debuggable="true">
                            <activity a:name=".A" a:exported="true"/>
                            <x><activity a:name=".C" a:exported="true"/></x>
                          </application>
                          <application a:debuggable="false">
                            <activity a:name=".Second" a:exported="true"/>
                          </application>
                        </manifest>
                        """);
        assertThat(s.status()).isEqualTo(ApkSummaryResult.OK);
        assertThat(s.debuggable().value()).isEqualTo("true");
        assertThat(s.odd()).isFalse();
        assertThat(s.permissions()).extracting(SummaryPermission::name).containsExactly("yes");
        assertThat(s.components()).extracting(SummaryComponent::name).containsExactly("a.A");
    }

    /** Android goes by the attribute's id: another namespace must not hide what is exported. */
    @Test
    void anAttributeOutOfItsNamespaceCountsAndIsTold() {
        ApkSummaryResult s =
                read(
                        """
                        <manifest xmlns:android="http://schemas.android.com/apk/res/android"
                            xmlns:ns1="urn:fake" package="a">
                          <application ns1:debuggable="true">
                            <activity android:name=".A" ns1:exported="true"/>
                            <activity android:name=".B" exported="true"/>
                            <activity android:name=".C" ns1:exported="true" android:exported="false"/>
                          </application>
                        </manifest>
                        """);
        assertThat(s.odd()).isTrue();
        assertThat(s.debuggable().value()).isEqualTo("true");
        assertThat(s.components()).extracting(SummaryComponent::name).containsExactly("a.A", "a.B");
    }

    @Test
    void yesAndNoAreReadAsAndroidDoes() {
        ApkSummaryResult s =
                manifest(
                        "",
                        "android:debuggable='1' android:allowBackup='0x0'",
                        """
                        <activity android:name=".One" android:exported="1"/>
                        <activity android:name=".Minus" android:exported="-1" android:enabled="0"/>
                        <activity android:name=".Upper" android:exported="TRUE" android:enabled="1"/>
                        <activity android:name=".Zero" android:exported="0"><intent-filter/></activity>
                        <activity android:name=".Ref" android:exported="?attr/x"/>
                        """);
        assertThat(s.debuggable().value()).isEqualTo("true");
        assertThat(s.allowBackup().value()).isEqualTo("false");
        assertThat(s.components())
                .extracting(
                        SummaryComponent::name, SummaryComponent::why, SummaryComponent::enabled)
                .containsExactly(
                        tuple("a.One", SummaryComponent.DECLARED, null),
                        tuple("a.Minus", SummaryComponent.DECLARED, "false"),
                        tuple("a.Upper", SummaryComponent.DECLARED, null),
                        tuple("a.Ref", SummaryComponent.UNKNOWN, null));
    }

    @Test
    void aPermissionOfAndroid6OnSaysSo() {
        assertThat(
                        manifest(
                                        "<uses-permission android:name='a'/>"
                                                + "<uses-permission-sdk-23 android:name='b'/>",
                                        "",
                                        "")
                                .permissions())
                .extracting(SummaryPermission::name, SummaryPermission::minSdk)
                .containsExactly(tuple("a", null), tuple("b", "23"));
    }

    @Test
    void anAliasWithAnEmptyTargetOpensNothing() {
        assertThat(
                        manifest(
                                        "",
                                        "",
                                        "<activity-alias android:name='.X' android:exported='true'"
                                                + " android:targetActivity=''/>")
                                .components())
                .extracting(SummaryComponent::target)
                .containsExactly("");
    }

    @Test
    void aBrokenManifestMakesNothingUp() {
        // Before the application: nothing of it is known, nor the target.
        ApkSummaryResult early =
                read("<manifest %s package='a'><uses-permission <".formatted(ANDROID));
        assertThat(early.status()).isEqualTo(ApkSummaryResult.PARTIAL);
        assertThat(early.target()).isZero();
        assertThat(early.debuggable()).isNull();
        assertThat(early.allowBackup()).isNull();
        assertThat(early.cleartext()).isNull();

        // Inside a component, before the SDKs: its start counts.
        ApkSummaryResult late =
                read(
                        ("<manifest %s package='a'><application>"
                                        + "<provider android:name='.P'/>"
                                        + "<activity android:name='.A' android:exported='true'>"
                                        + "<intent-filter><broken <")
                                .formatted(ANDROID));
        assertThat(late.debuggable().value()).isEqualTo("false");
        assertThat(late.cleartext()).isNull();
        assertThat(late.components())
                .extracting(SummaryComponent::name, SummaryComponent::why)
                .containsExactly(
                        tuple("a.P", SummaryComponent.UNKNOWN),
                        tuple("a.A", SummaryComponent.DECLARED));
    }

    @Test
    void aBrokenManifestKeepsWhatComesBefore() {
        ApkSummaryResult s =
                read(
                        "<manifest %s package='a'><application><activity android:name='.A'"
                                        .formatted(ANDROID)
                                + " android:exported='true'/><activity <");
        assertThat(s.status()).isEqualTo(ApkSummaryResult.PARTIAL);
        assertThat(s.components()).hasSize(1);
        for (String bad : new String[] {"", "nothing", "<resources/>", "<manifest"}) {
            assertThat(read(bad).status()).isEqualTo(ApkSummaryResult.UNREADABLE);
        }
    }

    @Test
    void noEntityIsRead() {
        ApkSummaryResult s =
                read(
                        "<!DOCTYPE manifest [<!ENTITY x SYSTEM 'file:///etc/hostname'>]>"
                                + "<manifest package='&x;'/>");
        assertThat(s.packageName()).isNull();
    }

    @Test
    void listsAndTextsHaveALimit() {
        ApkSummaryResult s =
                manifest(
                        "<uses-permission android:name='p'/>".repeat(2_001),
                        "",
                        "<activity android:name='.A' android:exported='true'/>".repeat(3_000));
        assertThat(s.components()).hasSize(2_000);
        assertThat(s.componentsLeft()).isEqualTo(1_000);
        assertThat(s.permissions()).hasSize(2_000);
        assertThat(s.permissionsLeft()).isEqualTo(1);

        String name = "b".repeat(499) + "\uD83D\uDE00";
        String cut =
                manifest("<uses-permission android:name='" + name + "'/>", "", "")
                        .permissions()
                        .getFirst()
                        .name();
        assertThat(cut).isEqualTo("b".repeat(499) + "…");
    }
}
