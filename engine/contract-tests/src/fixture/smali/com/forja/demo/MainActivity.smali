# The activity the manifest names.
.class public Lcom/forja/demo/MainActivity;
.super Lcom/forja/demo/BaseScreen;
.source "MainActivity.java"

.field private greeter:Lcom/forja/demo/Greeter;

.method public constructor <init>()V
    .registers 2
    invoke-direct {p0}, Lcom/forja/demo/BaseScreen;-><init>()V
    new-instance v0, Lcom/forja/demo/Greeter;
    invoke-direct {v0}, Lcom/forja/demo/Greeter;-><init>()V
    iput-object v0, p0, Lcom/forja/demo/MainActivity;->greeter:Lcom/forja/demo/Greeter;
    return-void
.end method

.method public onStart()V
    .registers 3
    iget-object v0, p0, Lcom/forja/demo/MainActivity;->greeter:Lcom/forja/demo/Greeter;
    const-string v1, "Forja"
    invoke-virtual {v0, v1}, Lcom/forja/demo/Greeter;->greet(Ljava/lang/String;)Ljava/lang/String;
    move-result-object v1
    # Named through MainActivity, declared in BaseScreen.
    invoke-virtual {p0, v1}, Lcom/forja/demo/MainActivity;->log(Ljava/lang/String;)V
    return-void
.end method
