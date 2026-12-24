.class public Lcom/forja/rn/Indirect;
.super Ljava/lang/Object;

.method public constructor <init>()V
    .registers 1
    invoke-direct {p0}, Ljava/lang/Object;-><init>()V
    return-void
.end method

.method public static go()V
    .registers 1
    invoke-static {}, Lcom/forja/rn/Maker;->make()Lcom/forja/rn/Base;
    move-result-object v0
    invoke-virtual {v0}, Lcom/forja/rn/Base;->other()V
    invoke-virtual {v0}, Lcom/forja/rn/Base;->other()V
    return-void
.end method
