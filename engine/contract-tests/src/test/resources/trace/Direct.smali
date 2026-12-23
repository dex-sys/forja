# The value is `b` of start(): it goes to middle and end, and comes from first.
.class public Lcom/forja/trace/Direct;
.super Ljava/lang/Object;
.source "Direct.java"

.method public static first()V
    .registers 2
    const-string v0, "one"
    const-string v1, "two"
    invoke-static {v0, v1}, Lcom/forja/trace/Direct;->start(Ljava/lang/String;Ljava/lang/String;)V
    return-void
.end method

.method public static start(Ljava/lang/String;Ljava/lang/String;)V
    .registers 4
    const/4 v0, 0x7
    invoke-static {p1, v0}, Lcom/forja/trace/Direct;->middle(Ljava/lang/String;I)Ljava/lang/String;
    move-result-object v1
    # Called, but with the other parameter.
    invoke-static {p0}, Lcom/forja/trace/Direct;->unrelated(Ljava/lang/String;)V
    # Called with nothing.
    invoke-static {}, Lcom/forja/trace/Direct;->nothing()V
    invoke-static {v1}, Lcom/forja/trace/Direct;->last(Ljava/lang/String;)V
    return-void
.end method

.method public static middle(Ljava/lang/String;I)Ljava/lang/String;
    .registers 3
    # Called on the way with something else.
    invoke-static {p1}, Lcom/forja/trace/Direct;->count(I)V
    invoke-static {p0}, Lcom/forja/trace/Direct;->end(Ljava/lang/String;)Ljava/lang/String;
    move-result-object v0
    return-object v0
.end method

.method public static end(Ljava/lang/String;)Ljava/lang/String;
    .registers 1
    return-object p0
.end method

.method public static last(Ljava/lang/String;)V
    .registers 1
    return-void
.end method

.method public static count(I)V
    .registers 1
    return-void
.end method

.method public static nothing()V
    .registers 0
    return-void
.end method

.method public static unrelated(Ljava/lang/String;)V
    .registers 1
    invoke-static {p0}, Lcom/forja/trace/Direct;->last(Ljava/lang/String;)V
    return-void
.end method
