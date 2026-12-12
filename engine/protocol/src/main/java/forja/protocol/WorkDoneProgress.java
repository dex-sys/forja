package forja.protocol;

/**
 * Progress of a long-running task, shaped like LSP's {@code WorkDoneProgress}.
 *
 * @param kind {@code begin}, {@code report} or {@code end}
 * @param title task title, only in {@code begin}
 * @param message detail of the current step, optional
 * @param percentage 0–100, optional (absent when progress cannot be measured)
 */
public record WorkDoneProgress(String kind, String title, String message, Integer percentage) {

    public static final String BEGIN = "begin";
    public static final String REPORT = "report";
    public static final String END = "end";

    public static WorkDoneProgress begin(String title) {
        return new WorkDoneProgress(BEGIN, title, null, null);
    }

    public static WorkDoneProgress report(String message, Integer percentage) {
        if (percentage != null && (percentage < 0 || percentage > 100)) {
            throw new IllegalArgumentException("Percentage out of range: " + percentage);
        }
        return new WorkDoneProgress(REPORT, null, message, percentage);
    }

    public static WorkDoneProgress end(String message) {
        return new WorkDoneProgress(END, null, message, null);
    }
}
