# sink(twice(twice(x))): two calls to one function, one inside the other.
.class public Lcom/forja/trace/Nested;
.super Ljava/lang/Object;
.source "Nested.java"

.method public static start(Ljava/lang/String;)V
    .registers 2
    invoke-static {p0}, Lcom/forja/trace/Nested;->twice(Ljava/lang/String;)Ljava/lang/String;
    move-result-object v0
    invoke-static {v0}, Lcom/forja/trace/Nested;->twice(Ljava/lang/String;)Ljava/lang/String;
    move-result-object v0
    invoke-static {v0}, Lcom/forja/trace/Nested;->sink(Ljava/lang/String;)V
    return-void
.end method

.method public static twice(Ljava/lang/String;)Ljava/lang/String;
    .registers 1
    return-object p0
.end method

.method public static sink(Ljava/lang/String;)V
    .registers 1
    return-void
.end method
