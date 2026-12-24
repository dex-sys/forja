.class public Lcom/forja/calls/Linked;
.super Ljava/lang/Object;

# The body of this lambda is linked at run time: no instruction names it.
.method public static make()Ljava/lang/Runnable;
    .registers 1
    invoke-custom {}, call_site_0("run", ()Ljava/lang/Runnable;, ()V, invoke-static@Lcom/forja/calls/Linked;->lambda$make$0()V, ()V)@Ljava/lang/invoke/LambdaMetafactory;->metafactory(Ljava/lang/invoke/MethodHandles$Lookup;Ljava/lang/String;Ljava/lang/invoke/MethodType;Ljava/lang/invoke/MethodType;Ljava/lang/invoke/MethodHandle;Ljava/lang/invoke/MethodType;)Ljava/lang/invoke/CallSite;
    move-result-object v0
    return-object v0
.end method

.method private static synthetic lambda$make$0()V
    .registers 0
    invoke-static {}, Lcom/forja/calls/Linked;->inside()V
    return-void
.end method

.method private static inside()V
    .registers 0
    return-void
.end method
