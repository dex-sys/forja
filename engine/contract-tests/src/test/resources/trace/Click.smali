# A listener, and a Runnable: only Android calls it.
.class public Lcom/forja/trace/Click;
.super Ljava/lang/Object;
.implements Landroid/view/View$OnClickListener;
.implements Ljava/lang/Runnable;
.source "Click.java"

.method public constructor <init>()V
    .registers 1
    invoke-direct {p0}, Ljava/lang/Object;-><init>()V
    return-void
.end method

.method public onClick(Landroid/view/View;)V
    .registers 2
    invoke-static {p1}, Lcom/forja/trace/Click;->sink(Ljava/lang/Object;)V
    return-void
.end method

.method public run()V
    .registers 1
    return-void
.end method

.method public static sink(Ljava/lang/Object;)V
    .registers 1
    return-void
.end method
