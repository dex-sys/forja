# Called from several classes; its field is used here and in Report.
.class public Lcom/forja/demo/Greeter;
.super Ljava/lang/Object;
.source "Greeter.java"

.field public count:I

.method public constructor <init>()V
    .registers 1
    invoke-direct {p0}, Ljava/lang/Object;-><init>()V
    return-void
.end method

.method public greet(Ljava/lang/String;)Ljava/lang/String;
    .registers 3
    iget v0, p0, Lcom/forja/demo/Greeter;->count:I
    add-int/lit8 v0, v0, 0x1
    iput v0, p0, Lcom/forja/demo/Greeter;->count:I
    const-string v0, "Hello, "
    invoke-virtual {v0, p1}, Ljava/lang/String;->concat(Ljava/lang/String;)Ljava/lang/String;
    move-result-object v0
    return-object v0
.end method

.method public static brand()Ljava/lang/String;
    .registers 1
    # A zero width space hides inside: it reads as "paypal".
    const-string v0, "pay\u200bpal"
    return-object v0
.end method
