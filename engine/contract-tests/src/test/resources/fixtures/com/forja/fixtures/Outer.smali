.class public Lcom/forja/fixtures/Outer;
.super Ljava/lang/Object;
.source "Outer.java"

.annotation system Ldalvik/annotation/MemberClasses;
    value = {
        Lcom/forja/fixtures/Outer$Inner;
    }
.end annotation

.method public constructor <init>()V
    .registers 1
    invoke-direct {p0}, Ljava/lang/Object;-><init>()V
    return-void
.end method

.method public static twice(I)I
    .registers 2
    .line 20
    new-instance v0, Lcom/forja/fixtures/Outer$Inner;
    invoke-direct {v0}, Lcom/forja/fixtures/Outer$Inner;-><init>()V
    invoke-virtual {v0, p0}, Lcom/forja/fixtures/Outer$Inner;->twice(I)I
    move-result v0
    return v0
.end method

.method public static task()Ljava/lang/Runnable;
    .registers 1
    .line 30
    new-instance v0, Lcom/forja/fixtures/Outer$1;
    invoke-direct {v0}, Lcom/forja/fixtures/Outer$1;-><init>()V
    return-object v0
.end method
