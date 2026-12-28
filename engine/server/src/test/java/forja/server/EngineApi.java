package forja.server;

import forja.protocol.ClassCodeParams;
import forja.protocol.ClassCodeResult;
import forja.protocol.InitializeParams;
import forja.protocol.InitializeResult;
import forja.protocol.OpenProjectParams;
import forja.protocol.OpenProjectResult;
import forja.protocol.SymbolSearchParams;
import forja.protocol.SymbolSearchResult;
import forja.protocol.TreeChildrenParams;
import forja.protocol.TreeChildrenResult;
import forja.protocol.TreeFilterParams;
import forja.protocol.TreeFilterResult;
import forja.protocol.UsagesInParams;
import forja.protocol.UsagesInResult;
import forja.protocol.UsagesParams;
import forja.protocol.UsagesResult;
import java.util.concurrent.CompletableFuture;
import org.eclipse.lsp4j.jsonrpc.services.JsonNotification;
import org.eclipse.lsp4j.jsonrpc.services.JsonRequest;

/** The engine as seen from a test client. */
public interface EngineApi {
    @JsonRequest
    CompletableFuture<InitializeResult> initialize(InitializeParams params);

    @JsonRequest
    CompletableFuture<Object> shutdown();

    @JsonNotification
    void exit();

    @JsonRequest("project/open")
    CompletableFuture<OpenProjectResult> open(OpenProjectParams params);

    @JsonRequest("project/close")
    CompletableFuture<Object> closeProject();

    @JsonRequest("tree/children")
    CompletableFuture<TreeChildrenResult> children(TreeChildrenParams params);

    @JsonRequest("tree/filter")
    CompletableFuture<TreeFilterResult> filter(TreeFilterParams params);

    @JsonRequest("symbols/search")
    CompletableFuture<SymbolSearchResult> searchSymbols(SymbolSearchParams params);

    @JsonRequest("search/names")
    CompletableFuture<SymbolSearchResult> searchNames(forja.protocol.SearchNamesParams params);

    @JsonRequest("search/text")
    CompletableFuture<forja.protocol.SearchTextResult> searchText(
            forja.protocol.SearchTextParams params);

    @JsonRequest("resource/strings")
    CompletableFuture<forja.protocol.ResourceStringsResult> strings(
            forja.protocol.ResourceStringsParams params);

    @JsonRequest("apk/summary")
    CompletableFuture<forja.protocol.ApkSummaryResult> summary();

    @JsonRequest("class/code")
    CompletableFuture<ClassCodeResult> classCode(ClassCodeParams params);

    @JsonRequest("class/smali")
    CompletableFuture<ClassCodeResult> classSmali(ClassCodeParams params);

    @JsonRequest("method/calls")
    CompletableFuture<forja.protocol.MethodCallsResult> methodCalls(
            forja.protocol.MethodCallsParams params);

    @JsonRequest("class/calls")
    CompletableFuture<forja.protocol.ClassCallsResult> classCalls(
            forja.protocol.ClassCallsParams params);

    @JsonRequest("method/cfg")
    CompletableFuture<forja.protocol.MethodCfgResult> methodCfg(
            forja.protocol.MethodCfgParams params);

    @JsonRequest("method/signature")
    CompletableFuture<forja.protocol.MethodSignatureResult> methodSignature(
            forja.protocol.MethodSignatureParams params);

    @JsonRequest("note/anchor")
    CompletableFuture<forja.protocol.NoteAnchor> noteAnchor(forja.protocol.NoteAnchorParams params);

    @JsonRequest("note/places")
    CompletableFuture<forja.protocol.NotePlacesResult> notePlaces(
            forja.protocol.NotePlacesParams params);

    @JsonRequest("node/describe")
    CompletableFuture<forja.protocol.NodeDescribeResult> describe(
            forja.protocol.NodeDescribeParams params);

    @JsonRequest("node/rename")
    CompletableFuture<forja.protocol.NodeRenameResult> rename(
            forja.protocol.NodeRenameParams params);

    @JsonRequest("renames/set")
    CompletableFuture<forja.protocol.RenamesSetResult> setRenames(
            forja.protocol.RenamesSetParams params);

    @JsonRequest("renames/check")
    CompletableFuture<forja.protocol.RenamesCheckResult> checkRenames(
            forja.protocol.RenamesSetParams params);

    @JsonRequest("resource/content")
    CompletableFuture<forja.protocol.ResourceContentResult> resourceContent(
            forja.protocol.ResourceContentParams params);

    @JsonRequest("node/usages")
    CompletableFuture<UsagesResult> usages(UsagesParams params);

    @JsonRequest("node/usagesIn")
    CompletableFuture<UsagesInResult> usagesIn(UsagesInParams params);

    @JsonRequest("trace/start")
    CompletableFuture<forja.protocol.TraceResult> startTrace(
            forja.protocol.TraceStartParams params);

    @JsonRequest("trace/more")
    CompletableFuture<forja.protocol.TraceResult> continueTrace(forja.protocol.TraceParams params);

    @JsonRequest("trace/expand")
    CompletableFuture<forja.protocol.TraceResult> expandTrace(
            forja.protocol.TraceExpandParams params);

    @JsonRequest("trace/close")
    CompletableFuture<Void> closeTrace(forja.protocol.TraceParams params);

    @JsonRequest("trace/place")
    CompletableFuture<forja.protocol.TracePlaceResult> tracePlace(forja.protocol.TracePoint params);

    @JsonRequest("text/characters")
    CompletableFuture<forja.protocol.CharactersResult> characters(
            forja.protocol.CharactersParams params);

    @JsonRequest("test/count")
    CompletableFuture<Integer> count(TestService.CountParams params);

    @JsonRequest("test/overflow")
    CompletableFuture<Object> overflow();

    @JsonRequest("test/fail")
    CompletableFuture<Object> fail();
}
