# Calls through an interface and a parent class.
.class public Lcom/forja/trace/Dispatch;
.super Ljava/lang/Object;
.source "Dispatch.java"

.method public static byPort(Lcom/forja/trace/Port;Ljava/lang/String;)V
    .registers 2
    invoke-interface {p0, p1}, Lcom/forja/trace/Port;->send(Ljava/lang/String;)V
    return-void
.end method

.method public static byParent(Lcom/forja/trace/Shape;Ljava/lang/String;)V
    .registers 3
    invoke-virtual {p0, p1}, Lcom/forja/trace/Shape;->draw(Ljava/lang/String;)Ljava/lang/String;
    move-result-object v0
    invoke-static {v0}, Lcom/forja/trace/Dispatch;->sink(Ljava/lang/String;)V
    return-void
.end method

# The object is made here: only Round's can answer.
.method public static byNew(Ljava/lang/String;)V
    .registers 3
    new-instance v0, Lcom/forja/trace/Round;
    invoke-direct {v0}, Lcom/forja/trace/Round;-><init>()V
    invoke-virtual {v0, p0}, Lcom/forja/trace/Shape;->draw(Ljava/lang/String;)Ljava/lang/String;
    return-void
.end method

.method public static sink(Ljava/lang/String;)V
    .registers 1
    return-void
.end method
