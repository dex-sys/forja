.class public Lcom/forja/calls/Zoo;
.super Ljava/lang/Object;

.method public static hear(Lcom/forja/calls/Animal;)V
    .registers 1
    invoke-virtual {p0}, Lcom/forja/calls/Animal;->speak()V
    return-void
.end method

.method public static rest(Lcom/forja/calls/Dog;)V
    .registers 1
    invoke-virtual {p0}, Lcom/forja/calls/Dog;->sleep()V
    return-void
.end method
