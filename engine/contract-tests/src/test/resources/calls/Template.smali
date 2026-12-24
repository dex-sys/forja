.class public abstract Lcom/forja/calls/Template;
.super Ljava/lang/Object;

.method public constructor <init>()V
    .registers 1
    invoke-direct {p0}, Ljava/lang/Object;-><init>()V
    return-void
.end method

.method public work()V
    .registers 1
    invoke-virtual {p0}, Lcom/forja/calls/Template;->step()V
    return-void
.end method

.method protected abstract step()V
.end method
