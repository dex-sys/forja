.class public Lcom/forja/trace/Round;
.super Lcom/forja/trace/Shape;

.method public constructor <init>()V
    .registers 1
    invoke-direct {p0}, Lcom/forja/trace/Shape;-><init>()V
    return-void
.end method

.method public draw(Ljava/lang/String;)Ljava/lang/String;
    .registers 3
    invoke-super {p0, p1}, Lcom/forja/trace/Shape;->draw(Ljava/lang/String;)Ljava/lang/String;
    move-result-object v0
    return-object v0
.end method
