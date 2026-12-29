# A field that only its constructor gives a value, a method with Kotlin's default arguments, and
# one that overrides its parent's.
.class public Lcom/forja/accessor/Till;
.super Lcom/forja/accessor/Shop;

.field public total:I

.method public constructor <init>()V
    .registers 2
    invoke-direct {p0}, Lcom/forja/accessor/Shop;-><init>()V
    const/16 v0, 0x2a
    iput v0, p0, Lcom/forja/accessor/Till;->total:I
    return-void
.end method

.method public open()V
    .registers 1
    invoke-static {}, Ljava/lang/System;->runFinalization()V
    return-void
.end method

.method public pay(I)V
    .registers 2
    invoke-static {p1}, Ljava/lang/System;->exit(I)V
    return-void
.end method

.method public static synthetic pay$default(Lcom/forja/accessor/Till;IILjava/lang/Object;)V
    .registers 5
    and-int/lit8 v0, p2, 0x1
    if-eqz v0, :given
    const/4 p1, 0x5
    :given
    invoke-virtual {p0, p1}, Lcom/forja/accessor/Till;->pay(I)V
    return-void
.end method
