.class public Lcom/forja/fixtures/Holder;
.super Ljava/lang/Object;
.source "Holder.java"

.field private final inner:Lcom/forja/fixtures/Outer$Inner;

.method public constructor <init>()V
    .registers 2
    invoke-direct {p0}, Ljava/lang/Object;-><init>()V
    new-instance v0, Lcom/forja/fixtures/Outer$Inner;
    invoke-direct {v0}, Lcom/forja/fixtures/Outer$Inner;-><init>()V
    iput-object v0, p0, Lcom/forja/fixtures/Holder;->inner:Lcom/forja/fixtures/Outer$Inner;
    return-void
.end method

.method public inner()Lcom/forja/fixtures/Outer$Inner;
    .registers 2
    iget-object v0, p0, Lcom/forja/fixtures/Holder;->inner:Lcom/forja/fixtures/Outer$Inner;
    return-object v0
.end method
