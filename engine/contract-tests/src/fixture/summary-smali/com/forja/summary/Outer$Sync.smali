# A class of the summary's fixture APK (S2-14).
.class public Lcom/forja/summary/Outer$Sync;
.super Landroid/app/Service;

.annotation system Ldalvik/annotation/EnclosingClass;
    value = Lcom/forja/summary/Outer;
.end annotation

.annotation system Ldalvik/annotation/InnerClass;
    accessFlags = 0x9
    name = "Sync"
.end annotation

.method public constructor <init>()V
    .registers 1
    invoke-direct {p0}, Landroid/app/Service;-><init>()V
    return-void
.end method
