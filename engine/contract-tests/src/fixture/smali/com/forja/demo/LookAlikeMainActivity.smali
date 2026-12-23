# MainActivity with a Cyrillic A (U+0410): a look-alike class.
.class public Lcom/forja/demo/MainАctivity;
.super Ljava/lang/Object;
.source "MainАctivity.java"


.method public constructor <init>()V
    .registers 1
    invoke-direct {p0}, Ljava/lang/Object;-><init>()V
    return-void
.end method

.method public collect(Lcom/forja/demo/Greeter;)Ljava/lang/String;
    .registers 3
    const-string v0, "device"
    invoke-virtual {p1, v0}, Lcom/forja/demo/Greeter;->greet(Ljava/lang/String;)Ljava/lang/String;
    move-result-object v0
    return-object v0
.end method
