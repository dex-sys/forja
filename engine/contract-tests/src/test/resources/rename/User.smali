.class public Lcom/forja/rn/User;
.super Ljava/lang/Object;

.method public constructor <init>()V
    .registers 1
    invoke-direct {p0}, Ljava/lang/Object;-><init>()V
    return-void
.end method

.method public go(Lcom/forja/rn/Sub;)I
    .registers 3
    invoke-virtual {p1}, Lcom/forja/rn/Sub;->a()V
    const/4 v0, 0x5
    invoke-virtual {p1, v0}, Lcom/forja/rn/Sub;->a(I)V
    iget v0, p1, Lcom/forja/rn/Sub;->f:I
    return v0
.end method
