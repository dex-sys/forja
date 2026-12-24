# As the classes D8 adds for lambdas: jadx writes it where it is made and leaves it out of the
# tree, the smali of who makes it still has it.
.class public final synthetic Lcom/forja/cfg/Lambdas$$ExternalSyntheticLambda0;
.super Ljava/lang/Object;

.implements Ljava/lang/Runnable;

.method public synthetic constructor <init>()V
    .registers 1
    invoke-direct {p0}, Ljava/lang/Object;-><init>()V
    return-void
.end method

.method public final run()V
    .registers 2
    const-string v0, "external"
    invoke-static {v0}, Lcom/forja/cfg/Flow;->log(Ljava/lang/String;)V
    return-void
.end method
