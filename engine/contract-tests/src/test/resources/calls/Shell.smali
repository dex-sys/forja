.class public Lcom/forja/calls/Shell;
.super Ljava/lang/Object;

.method public static code(Lcom/forja/calls/Codec;)V
    .registers 1
    invoke-interface {p0}, Lcom/forja/calls/Codec;->encode()V
    return-void
.end method

.method public static single(Lcom/forja/calls/Single;)V
    .registers 1
    invoke-interface {p0}, Lcom/forja/calls/Single;->go()V
    return-void
.end method

.method public static type(Lcom/forja/calls/Command;)V
    .registers 1
    invoke-interface {p0}, Lcom/forja/calls/Command;->run()V
    return-void
.end method
