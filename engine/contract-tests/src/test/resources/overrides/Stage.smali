.class public Lcom/forja/play/Stage;
.super Ljava/lang/Object;

.method public static byInterface(Lcom/forja/play/Player;)V
    .registers 1
    invoke-interface {p0}, Lcom/forja/play/Player;->play()V
    return-void
.end method

.method public static byParent(Lcom/forja/play/Base;)V
    .registers 1
    invoke-virtual {p0}, Lcom/forja/play/Base;->play()V
    return-void
.end method

.method public static direct(Lcom/forja/play/Loud;)V
    .registers 1
    invoke-virtual {p0}, Lcom/forja/play/Loud;->play()V
    return-void
.end method

.method public static bySkippable(Lcom/forja/play/Skippable;)V
    .registers 1
    invoke-interface {p0}, Lcom/forja/play/Skippable;->play()V
    return-void
.end method

.method public static byGeneric(Lcom/forja/play/Handler;)V
    .registers 2
    const-string v0, "x"
    invoke-interface {p0, v0}, Lcom/forja/play/Handler;->handle(Ljava/lang/Object;)V
    return-void
.end method
