# The methods the flow graph's end-to-end tests draw (S2-17): an if that jumps to its else, a loop,
# a switch, a try, and one with no code. Built into forja-flow.apk (see build.gradle.kts).
.class public abstract Lcom/forja/flow/Shapes;
.super Ljava/lang/Object;

.field public count:I

.method public constructor <init>()V
    .registers 1
    invoke-direct {p0}, Ljava/lang/Object;-><init>()V
    return-void
.end method

# The bytecode jumps to the else: its condition is the opposite of the Java one.
.method public static choose(I)V
    .registers 1
    if-ltz p0, :negative
    invoke-static {}, Lcom/forja/flow/Shapes;->yes()V
    goto :end
    :negative
    invoke-static {}, Lcom/forja/flow/Shapes;->no()V
    :end
    invoke-static {}, Lcom/forja/flow/Shapes;->after()V
    return-void
.end method

.method public static sum([I)I
    .registers 5
    const/4 v0, 0x0
    const/4 v1, 0x0
    :top
    array-length v2, p0
    if-ge v1, v2, :done
    aget v2, p0, v1
    if-lez v2, :skip
    add-int/2addr v0, v2
    goto :next
    :skip
    invoke-static {}, Lcom/forja/flow/Shapes;->no()V
    :next
    add-int/lit8 v1, v1, 0x1
    goto :top
    :done
    return v0
.end method

.method public static pick(I)Ljava/lang/String;
    .registers 2
    packed-switch p0, :table
    const-string v0, "other"
    return-object v0
    :one
    const-string v0, "one"
    return-object v0
    :two
    const-string v0, "two"
    return-object v0
    :three
    const-string v0, "three"
    return-object v0
    :table
    .packed-switch 0x1
        :one
        :two
        :three
    .end packed-switch
.end method

.method public static parse(Ljava/lang/String;)I
    .registers 2
    :try_start
    invoke-static {p0}, Ljava/lang/Integer;->parseInt(Ljava/lang/String;)I
    move-result v0
    :try_end
    .catch Ljava/lang/NumberFormatException; {:try_start .. :try_end} :bad
    return v0
    :bad
    invoke-static {}, Lcom/forja/flow/Shapes;->no()V
    const/4 v0, -0x1
    return v0
.end method

.method public abstract later()V
.end method

.method public static yes()V
    .registers 0
    return-void
.end method

.method public static no()V
    .registers 0
    return-void
.end method

.method public static after()V
    .registers 0
    return-void
.end method
