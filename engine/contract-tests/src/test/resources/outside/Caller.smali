# Each function calls one that a class outside the APK declares, by a class of the APK.
.class public Lcom/forja/outside/Caller;
.super Ljava/lang/Object;

.method public static job(Lcom/forja/outside/Job;)V
    .registers 4
    const/4 v0, 0x0
    invoke-interface {p0}, Lcom/forja/outside/Job;->run()V
    return-void
.end method

.method public static night(Lcom/forja/outside/NightJob;)V
    .registers 4
    const/4 v0, 0x0
    invoke-interface {p0}, Lcom/forja/outside/NightJob;->run()V
    return-void
.end method

.method public static half(Lcom/forja/outside/HalfJob;)V
    .registers 4
    const/4 v0, 0x0
    invoke-virtual {p0}, Lcom/forja/outside/HalfJob;->run()V
    return-void
.end method

.method public static screen(Lcom/forja/outside/JobScreen;)V
    .registers 4
    const/4 v0, 0x0
    invoke-virtual {p0}, Lcom/forja/outside/JobScreen;->run()V
    return-void
.end method

.method public static title(Lcom/forja/outside/JobScreen;)V
    .registers 4
    const/4 v0, 0x0
    invoke-virtual {p0}, Lcom/forja/outside/JobScreen;->finish()V
    return-void
.end method

.method public static trust(Lcom/forja/outside/Trust;)V
    .registers 4
    const/4 v0, 0x0
    invoke-interface {p0, v0, v0}, Lcom/forja/outside/Trust;->checkServerTrusted([Ljava/security/cert/X509Certificate;Ljava/lang/String;)V
    return-void
.end method

.method public static hash(Lcom/forja/outside/Job;)V
    .registers 4
    const/4 v0, 0x0
    invoke-interface {p0}, Lcom/forja/outside/Job;->hashCode()I
    return-void
.end method

.method public static hook(Lcom/forja/outside/Hooked;)V
    .registers 4
    const/4 v0, 0x0
    invoke-interface {p0}, Lcom/forja/outside/Hooked;->fire()V
    return-void
.end method

.method public static lost(Lcom/forja/outside/Lost;)V
    .registers 4
    const/4 v0, 0x0
    invoke-interface {p0}, Lcom/forja/outside/Lost;->gone()V
    return-void
.end method

.method public static plain(Ljava/lang/Runnable;)V
    .registers 4
    const/4 v0, 0x0
    invoke-interface {p0}, Ljava/lang/Runnable;->run()V
    return-void
.end method
