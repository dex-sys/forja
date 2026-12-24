.class public Lcom/forja/rn/Locals;
.super Ljava/lang/Object;

.method public constructor <init>()V
    .registers 1
    invoke-direct {p0}, Ljava/lang/Object;-><init>()V
    return-void
.end method

.method public static sum(II)I
    .registers 5
    .param p0, "first"
    .param p1, "second"
    if-lez p0, :other
    add-int v0, p0, p1
    .local v0, "x":I
    invoke-static {v0}, Ljava/lang/Integer;->valueOf(I)Ljava/lang/Integer;
    invoke-static {v0}, Ljava/lang/Integer;->toString(I)Ljava/lang/String;
    return v0
    .end local v0
    :other
    mul-int v1, p0, p1
    .local v1, "x":I
    invoke-static {v1}, Ljava/lang/Integer;->valueOf(I)Ljava/lang/Integer;
    invoke-static {v1}, Ljava/lang/Integer;->toString(I)Ljava/lang/String;
    return v1
.end method

.method public wide(JI)J
    .registers 7
    int-to-long v0, p3
    add-long v0, v0, p1
    invoke-static {v0, v1}, Ljava/lang/Long;->toString(J)Ljava/lang/String;
    return-wide v0
.end method
