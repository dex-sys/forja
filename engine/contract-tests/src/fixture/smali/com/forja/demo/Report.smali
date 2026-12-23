# More usages of Greeter and MainActivity.
.class public Lcom/forja/demo/Report;
.super Ljava/lang/Object;
.source "Report.java"


.method public constructor <init>()V
    .registers 1
    invoke-direct {p0}, Ljava/lang/Object;-><init>()V
    return-void
.end method

.method public static run(Lcom/forja/demo/Greeter;)I
    .registers 3
    const-string v0, "report"
    invoke-virtual {p0, v0}, Lcom/forja/demo/Greeter;->greet(Ljava/lang/String;)Ljava/lang/String;
    const-string v0, "summary"
    invoke-virtual {p0, v0}, Lcom/forja/demo/Greeter;->greet(Ljava/lang/String;)Ljava/lang/String;
    new-instance v1, Lcom/forja/demo/MainActivity;
    invoke-direct {v1}, Lcom/forja/demo/MainActivity;-><init>()V
    invoke-virtual {v1}, Lcom/forja/demo/MainActivity;->onStart()V
    iget v0, p0, Lcom/forja/demo/Greeter;->count:I
    return v0
.end method
