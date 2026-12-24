.class public Lcom/forja/calls/Rank;
.super Ljava/lang/Object;
.implements Ljava/lang/Comparable;

.method public constructor <init>()V
    .registers 1
    invoke-direct {p0}, Ljava/lang/Object;-><init>()V
    return-void
.end method

.method public compareTo(Lcom/forja/calls/Rank;)I
    .registers 3
    const/4 v0, 0
    return v0
.end method

.method public bridge synthetic compareTo(Ljava/lang/Object;)I
    .registers 3
    check-cast p1, Lcom/forja/calls/Rank;
    invoke-virtual {p0, p1}, Lcom/forja/calls/Rank;->compareTo(Lcom/forja/calls/Rank;)I
    move-result v0
    return v0
.end method
