.class public Lcom/forja/fixtures/Calc;
.super Ljava/lang/Object;
.source "Calc.java"

.method public constructor <init>()V
    .registers 1
    invoke-direct {p0}, Ljava/lang/Object;-><init>()V
    return-void
.end method

.method public static add(II)I
    .registers 3
    add-int v0, p0, p1
    return v0
.end method

.method public static add(DD)D
    .registers 6
    add-double v0, p0, p2
    return-wide v0
.end method

.method public static add(Ljava/lang/String;Ljava/lang/String;)Ljava/lang/String;
    .registers 3
    invoke-virtual {p0, p1}, Ljava/lang/String;->concat(Ljava/lang/String;)Ljava/lang/String;
    move-result-object v0
    return-object v0
.end method

.method public static sum()Ljava/lang/String;
    .registers 3
    const/4 v0, 0x1
    const/4 v1, 0x2
    invoke-static {v0, v1}, Lcom/forja/fixtures/Calc;->add(II)I
    move-result v0
    invoke-static {v0}, Ljava/lang/String;->valueOf(I)Ljava/lang/String;
    move-result-object v0
    const-string v1, "!"
    invoke-static {v0, v1}, Lcom/forja/fixtures/Calc;->add(Ljava/lang/String;Ljava/lang/String;)Ljava/lang/String;
    move-result-object v0
    return-object v0
.end method

.method public static sumTo(I)I
    .registers 4
    const/4 v0, 0x0
    const/4 v1, 0x0
    :loop
    if-ge v1, p0, :done
    add-int/2addr v0, v1
    add-int/lit8 v1, v1, 0x1
    goto :loop
    :done
    return v0
.end method
