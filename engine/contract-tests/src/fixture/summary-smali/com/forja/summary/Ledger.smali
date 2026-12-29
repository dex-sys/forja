# A constructor that is written, and a class that calls it by a super() that is not (#100).
.class public Lcom/forja/summary/Ledger;
.super Ljava/lang/Object;

.field public total:I

.method public constructor <init>()V
    .registers 2
    invoke-direct {p0}, Ljava/lang/Object;-><init>()V
    const/16 v0, 0x2a
    iput v0, p0, Lcom/forja/summary/Ledger;->total:I
    invoke-static {}, Ljava/lang/System;->gc()V
    return-void
.end method
