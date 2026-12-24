# A lambda as D8 leaves it: jadx writes it inside Maker, and lists no class for it.
.class public final synthetic Lcom/forja/hidden/Maker$$ExternalSyntheticLambda0;
.super Ljava/lang/Object;
.implements Ljava/lang/Runnable;

.method public synthetic constructor <init>()V
    .registers 1
    invoke-direct {p0}, Ljava/lang/Object;-><init>()V
    return-void
.end method

.method public final run()V
    .registers 2
    sget v0, Lcom/forja/hidden/Worker;->turns:I
    invoke-static {}, Lcom/forja/hidden/Worker;->work()V
    sput v0, Lcom/forja/hidden/Worker;->turns:I
    return-void
.end method
