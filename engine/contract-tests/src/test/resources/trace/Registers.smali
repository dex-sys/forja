# The register of the value is used again for something else.
.class public Lcom/forja/trace/Registers;
.super Ljava/lang/Object;
.source "Registers.java"

.method public static start(Ljava/lang/String;Z)V
    .registers 4
    move-object v0, p0
    if-eqz p1, :one
    invoke-static {v0}, Lcom/forja/trace/Registers;->first(Ljava/lang/String;)V
    const-string v0, "another"
    :one
    # Either the value or "another".
    invoke-static {v0}, Lcom/forja/trace/Registers;->second(Ljava/lang/String;)V
    const-string v0, "third"
    invoke-static {v0}, Lcom/forja/trace/Registers;->third(Ljava/lang/String;)V
    return-void
.end method

.method public static caught(Ljava/lang/String;)V
    .registers 2
    move-object v0, p0
    :try_start
    invoke-static {}, Lcom/forja/trace/Registers;->fresh()Ljava/lang/String;
    move-result-object v0
    :try_end
    .catch Ljava/lang/Exception; {:try_start .. :try_end} :handler
    invoke-static {v0}, Lcom/forja/trace/Registers;->first(Ljava/lang/String;)V
    return-void
    :handler
    # fresh() threw: it is still the value.
    invoke-static {v0}, Lcom/forja/trace/Registers;->second(Ljava/lang/String;)V
    return-void
.end method

.method public static fresh()Ljava/lang/String;
    .registers 1
    const-string v0, "fresh"
    return-object v0
.end method

.method public static first(Ljava/lang/String;)V
    .registers 1
    return-void
.end method

.method public static second(Ljava/lang/String;)V
    .registers 1
    return-void
.end method

.method public static third(Ljava/lang/String;)V
    .registers 1
    return-void
.end method
