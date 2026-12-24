# Control flow shapes for method/cfg (S2-16). The addresses in the comments are code units.
.class public Lcom/forja/cfg/Flow;
.super Ljava/lang/Object;

.method public static straight(I)I
    .registers 2
    add-int/lit8 v0, p0, 0x1
    mul-int/lit8 v0, v0, 0x2
    return v0
.end method

.method public static ifElse(I)I
    .registers 2
    if-ltz p0, :negative
    const-string v0, "positive"
    invoke-static {v0}, Lcom/forja/cfg/Flow;->log(Ljava/lang/String;)V
    const/4 v0, 0x1
    goto :end
    :negative
    const-string v0, "negative"
    invoke-static {v0}, Lcom/forja/cfg/Flow;->log(Ljava/lang/String;)V
    const/4 v0, -0x1
    :end
    return v0
.end method

.method public static loop(I)I
    .registers 3
    const/4 v0, 0x0
    const/4 v1, 0x0
    :top
    if-ge v1, p0, :done
    invoke-static {v0, v1}, Lcom/forja/cfg/Flow;->add(II)I
    move-result v0
    add-int/lit8 v1, v1, 0x1
    goto :top
    :done
    return v0
.end method

.method public static nested(II)I
    .registers 5
    const/4 v0, 0x0
    const/4 v1, 0x0
    :outer
    if-ge v1, p0, :done
    const/4 v2, 0x0
    :inner
    if-ge v2, p1, :next
    add-int/lit8 v0, v0, 0x1
    add-int/lit8 v2, v2, 0x1
    goto :inner
    :next
    add-int/lit8 v1, v1, 0x1
    goto :outer
    :done
    return v0
.end method

.method public static packed(I)I
    .registers 2
    packed-switch p0, :table
    const/4 v0, -0x1
    return v0
    :one
    const/4 v0, 0x1
    return v0
    :other
    const/4 v0, 0x2
    return v0
    :table
    .packed-switch 0x9
        :one
        :other
        :one
        :one
    .end packed-switch
.end method

.method public static sparse(I)I
    .registers 2
    sparse-switch p0, :table
    const/4 v0, 0x0
    :fallback
    return v0
    :big
    const/16 v0, 0x64
    goto :fallback
    :small
    const/4 v0, 0x1
    goto :fallback
    :table
    .sparse-switch
        -0x5 -> :big
        0x2 -> :small
        0x64 -> :big
        0x3e8 -> :fallback
    .end sparse-switch
.end method

# Two types and a catch-all. The const/4 of the try is a block that cannot throw.
.method public static guarded(Ljava/lang/String;)I
    .registers 3
    :try_start
    invoke-virtual {p0}, Ljava/lang/String;->length()I
    move-result v0
    if-eqz v0, :zero
    div-int v0, v0, v0
    goto :out
    :zero
    const/4 v0, 0x5
    :out
    invoke-static {p0}, Lcom/forja/cfg/Flow;->log(Ljava/lang/String;)V
    :try_end
    .catch Ljava/io/IOException; {:try_start .. :try_end} :io
    .catch Ljava/lang/IllegalStateException; {:try_start .. :try_end} :state
    .catchall {:try_start .. :try_end} :any
    return v0
    :io
    const/4 v0, -0x1
    return v0
    :state
    const/4 v0, -0x2
    return v0
    :any
    move-exception v1
    throw v1
.end method

# Two types that share a handler are one edge.
.method public static shared(Ljava/lang/String;)V
    .registers 1
    :try_start
    invoke-static {p0}, Lcom/forja/cfg/Flow;->log(Ljava/lang/String;)V
    :try_end
    .catch Ljava/lang/IllegalStateException; {:try_start .. :try_end} :handler
    .catch Ljava/lang/IllegalArgumentException; {:try_start .. :try_end} :handler
    .catchall {:try_start .. :try_end} :handler
    :handler
    return-void
.end method

# Both ways of the if lead to the next instruction.
.method public static sameWay(I)I
    .registers 1
    if-eqz p0, :next
    :next
    return p0
.end method

# What follows the return and the goto is never run; it has a loop of its own.
.method public static dead()I
    .registers 1
    const/4 v0, 0x1
    return v0
    :spin
    add-int/lit8 v0, v0, 0x1
    if-eqz v0, :spin
    goto :spin
.end method

.method public static emptyVoid()V
    .registers 0
    return-void
.end method

.method public static over(I)I
    .registers 1
    return p0
.end method

.method public static over(Ljava/lang/String;)I
    .registers 2
    if-nez p0, :some
    const/4 v0, 0x0
    return v0
    :some
    invoke-virtual {p0}, Ljava/lang/String;->length()I
    move-result v0
    return v0
.end method

# Padding before the payload, data of an array, and what baksmali writes among the instructions.
.method public static data(I)[I
    .registers 3
    .param p0, "n"    # I
        .annotation runtime Ljava/lang/Deprecated;
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(I)[I"
        }
    .end annotation
    .prologue
    .line 7
    const/4 v0, 0x3
    new-array v0, v0, [I
    .local v0, "out":[I
    fill-array-data v0, :values
    .line 8
    const-string v1, "a \" # :no\n.line 1"
    .end local v0    # "out":[I
    .restart local v0    # "out":[I
    return-object v0
    nop
    :values
    .array-data 4
        0x1
        0x2
        0x3
    .end array-data
.end method

.method public static log(Ljava/lang/String;)V
    .registers 1
    return-void
.end method

.method public static add(II)I
    .registers 3
    add-int v0, p0, p1
    return v0
.end method

# A case that leads where the switch goes on.
.method public static caseIsDefault(I)V
    .registers 1
    packed-switch p0, :table
    :on
    return-void
    :table
    .packed-switch 0x0
        :on
    .end packed-switch
.end method

# The handler tries again: a loop through an exception.
.method public static retry(Ljava/lang/String;)V
    .registers 1
    :again
    :try_start
    invoke-static {p0}, Lcom/forja/cfg/Flow;->log(Ljava/lang/String;)V
    :try_end
    .catchall {:try_start .. :try_end} :handler
    return-void
    :handler
    goto :again
.end method

# Nothing in the try can throw: the handler is dead code.
.method public static quiet()V
    .registers 1
    :try_start
    const/4 v0, 0x0
    :try_end
    .catchall {:try_start .. :try_end} :handler
    return-void
    :handler
    return-void
.end method

# Dead code between two blocks that run.
.method public static skips()V
    .registers 1
    goto :over
    const/4 v0, 0x0
    :over
    return-void
.end method

.method public static rests()V
    .registers 0
    goto :over
    nop
    :over
    return-void
.end method
