# What two branches share: start -> a -> x, and start -> b -> x, y.
.class public Lcom/forja/trace/Shared;
.super Ljava/lang/Object;
.source "Shared.java"

.method public static start(Ljava/lang/String;)V
    .registers 1
    .param p0, "value"
    .end param
    invoke-static {p0}, Lcom/forja/trace/Shared;->a(Ljava/lang/String;)V
    invoke-static {p0}, Lcom/forja/trace/Shared;->b(Ljava/lang/String;)V
    return-void
.end method

.method public static a(Ljava/lang/String;)V
    .registers 1
    invoke-static {p0}, Lcom/forja/trace/Shared;->x(Ljava/lang/String;)V
    return-void
.end method

.method public static b(Ljava/lang/String;)V
    .registers 1
    invoke-static {p0}, Lcom/forja/trace/Shared;->x(Ljava/lang/String;)V
    invoke-static {p0}, Lcom/forja/trace/Shared;->y(Ljava/lang/String;)V
    return-void
.end method

.method public static x(Ljava/lang/String;)V
    .registers 1
    return-void
.end method

.method public static y(Ljava/lang/String;)V
    .registers 1
    return-void
.end method

# One use of the value leaves something out at two functions: here, and at the one of Android's.
.method public static shown(Landroid/widget/Button;)V
    .registers 2
    new-instance v0, Lcom/forja/trace/Click;
    invoke-direct {v0}, Lcom/forja/trace/Click;-><init>()V
    invoke-virtual {p0, v0}, Landroid/widget/Button;->setOnClickListener(Landroid/view/View$OnClickListener;)V
    invoke-static {p0}, Lcom/forja/trace/Shared;->after(Landroid/view/View;)V
    return-void
.end method

.method public static after(Landroid/view/View;)V
    .registers 1
    return-void
.end method
