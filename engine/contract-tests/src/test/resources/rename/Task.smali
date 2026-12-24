.class public Lcom/forja/rn/Task;
.super Ljava/lang/Object;
.implements Ljava/lang/Runnable;

.method public constructor <init>()V
    .registers 1
    invoke-direct {p0}, Ljava/lang/Object;-><init>()V
    return-void
.end method

.method public run()V
    .registers 1
    return-void
.end method

.method public toString()Ljava/lang/String;
    .registers 2
    const-string v0, "task"
    return-object v0
.end method
