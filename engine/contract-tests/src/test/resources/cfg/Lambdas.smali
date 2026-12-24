# A lambda jadx writes inside the method that makes it, with a branch in each.
.class public Lcom/forja/cfg/Lambdas;
.super Ljava/lang/Object;

.method public static make(Z)Ljava/lang/Runnable;
    .registers 2
    if-eqz p0, :none
    invoke-custom {}, call_site_0("run", ()Ljava/lang/Runnable;, ()V, invoke-static@Lcom/forja/cfg/Lambdas;->lambda$make$0()V, ()V)@Ljava/lang/invoke/LambdaMetafactory;->metafactory(Ljava/lang/invoke/MethodHandles$Lookup;Ljava/lang/String;Ljava/lang/invoke/MethodType;Ljava/lang/invoke/MethodType;Ljava/lang/invoke/MethodHandle;Ljava/lang/invoke/MethodType;)Ljava/lang/invoke/CallSite;
    move-result-object v0
    return-object v0
    :none
    const/4 v0, 0x0
    return-object v0
.end method

.method private static synthetic lambda$make$0()V
    .registers 3
    invoke-static {}, Ljava/lang/System;->currentTimeMillis()J
    move-result-wide v0
    const-string v2, "before"
    invoke-static {v2}, Lcom/forja/cfg/Flow;->log(Ljava/lang/String;)V
    const-wide/16 v0, 0x0
    const-string v2, "inside"
    invoke-static {v2}, Lcom/forja/cfg/Flow;->log(Ljava/lang/String;)V
    return-void
.end method

# An anonymous class made inside the method: its methods have graphs of their own.
.method public static task(Z)Ljava/lang/Runnable;
    .registers 2
    if-eqz p0, :none
    new-instance v0, Lcom/forja/cfg/Lambdas$1;
    invoke-direct {v0}, Lcom/forja/cfg/Lambdas$1;-><init>()V
    return-object v0
    :none
    const/4 v0, 0x0
    return-object v0
.end method

.method public static external()Ljava/lang/Runnable;
    .registers 1
    new-instance v0, Lcom/forja/cfg/Lambdas$$ExternalSyntheticLambda0;
    invoke-direct {v0}, Lcom/forja/cfg/Lambdas$$ExternalSyntheticLambda0;-><init>()V
    return-object v0
.end method
