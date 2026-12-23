# Android has the value and a listener: it may hand one to the other.
.class public Lcom/forja/trace/Callback;
.super Ljava/lang/Object;
.source "Callback.java"

.method public static attach(Landroid/widget/Button;)V
    .registers 2
    new-instance v0, Lcom/forja/trace/Click;
    invoke-direct {v0}, Lcom/forja/trace/Click;-><init>()V
    invoke-virtual {p0, v0}, Landroid/widget/Button;->setOnClickListener(Landroid/view/View$OnClickListener;)V
    return-void
.end method

# The listener is the value: its onClick runs on it.
.method public static listen(Landroid/view/View;Lcom/forja/trace/Click;)V
    .registers 2
    invoke-virtual {p0, p1}, Landroid/view/View;->setOnClickListener(Landroid/view/View$OnClickListener;)V
    return-void
.end method

# postDelayed runs run(), which takes nothing: the delay goes nowhere.
.method public static later(Landroid/os/Handler;J)V
    .registers 4
    new-instance v0, Lcom/forja/trace/Click;
    invoke-direct {v0}, Lcom/forja/trace/Click;-><init>()V
    invoke-virtual {p0, v0, p1, p2}, Landroid/os/Handler;->postDelayed(Ljava/lang/Runnable;J)Z
    return-void
.end method
