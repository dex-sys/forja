package forja.server;

import forja.protocol.CharacterName;
import forja.protocol.CharactersParams;
import forja.protocol.CharactersResult;
import forja.protocol.ErrorCodes;
import forja.protocol.Methods;
import java.util.List;
import java.util.concurrent.CompletableFuture;
import org.eclipse.lsp4j.jsonrpc.services.JsonRequest;

/** What needs no open project: {@code text/characters} (S2-21). */
public final class TextService {

    static final int MAX_CODE_POINTS = 64;

    private final Tasks tasks;

    public TextService(Tasks tasks) {
        this.tasks = tasks;
    }

    @JsonRequest(Methods.TEXT_CHARACTERS)
    public CompletableFuture<CharactersResult> characters(CharactersParams params) {
        List<Integer> points = params == null ? null : params.codePoints();
        if (points == null
                || points.isEmpty()
                || points.size() > MAX_CODE_POINTS
                || !points.stream().allMatch(p -> p != null && Character.isValidCodePoint(p))) {
            return CompletableFuture.failedFuture(
                    Lifecycle.error(
                            ErrorCodes.INVALID_PARAMS,
                            "text/characters needs 1 to " + MAX_CODE_POINTS + " code points."));
        }
        return tasks.submit(
                "Character names",
                null,
                ctx ->
                        new CharactersResult(
                                points.stream()
                                        .map(p -> new CharacterName(p, nameOf(p)))
                                        .toList()));
    }

    private static String nameOf(int codePoint) {
        String name = Character.getName(codePoint);
        return name == null ? "UNASSIGNED" : name;
    }
}
