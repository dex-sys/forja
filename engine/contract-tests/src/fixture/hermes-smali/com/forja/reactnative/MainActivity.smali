# A React Native app's activity, for the fixture APKs with a JavaScript bundle (S3-14).
.class public Lcom/forja/reactnative/MainActivity;
.super Lcom/facebook/react/ReactActivity;

.method public constructor <init>()V
    .registers 1
    invoke-direct {p0}, Lcom/facebook/react/ReactActivity;-><init>()V
    return-void
.end method

.method protected getMainComponentName()Ljava/lang/String;
    .registers 2
    const-string v0, "Vault"
    return-object v0
.end method
