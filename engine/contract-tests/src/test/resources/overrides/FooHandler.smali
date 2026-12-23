.class public Lcom/forja/play/FooHandler;
.super Ljava/lang/Object;
.implements Lcom/forja/play/Handler;

.method public constructor <init>()V
    .registers 1
    invoke-direct {p0}, Ljava/lang/Object;-><init>()V
    return-void
.end method

.method public handle(Ljava/lang/String;)V
    .registers 2
    return-void
.end method

.method public bridge synthetic handle(Ljava/lang/Object;)V
    .registers 2
    check-cast p1, Ljava/lang/String;
    invoke-virtual {p0, p1}, Lcom/forja/play/FooHandler;->handle(Ljava/lang/String;)V
    return-void
.end method
