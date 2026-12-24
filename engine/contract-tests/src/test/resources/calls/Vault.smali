.class public Lcom/forja/calls/Vault;
.super Ljava/lang/Object;

.method static constructor <clinit>()V
    .registers 1
    invoke-static {}, Lcom/forja/calls/Crypto;->prepare()V
    return-void
.end method

.method public constructor <init>()V
    .registers 1
    invoke-direct {p0}, Ljava/lang/Object;-><init>()V
    invoke-direct {p0}, Lcom/forja/calls/Vault;->setUp()V
    return-void
.end method

.method private setUp()V
    .registers 2
    const-string v0, "key"
    invoke-static {v0}, Lcom/forja/calls/Crypto;->encrypt(Ljava/lang/String;)Ljava/lang/String;
    return-void
.end method

.method public open(Ljava/lang/String;)V
    .registers 3
    invoke-virtual {p0, p1}, Lcom/forja/calls/Vault;->check(Ljava/lang/String;)Z
    invoke-static {p1}, Lcom/forja/calls/Crypto;->encrypt(Ljava/lang/String;)Ljava/lang/String;
    invoke-static {p1}, Lcom/forja/calls/Crypto;->encrypt(Ljava/lang/String;)Ljava/lang/String;
    invoke-virtual {p0, p1}, Lcom/forja/calls/Vault;->log(Ljava/lang/String;)V
    const/4 v0, 3
    invoke-virtual {p0, v0}, Lcom/forja/calls/Vault;->count(I)I
    return-void
.end method

.method public check(Ljava/lang/String;)Z
    .registers 3
    const-string v0, "secret"
    invoke-virtual {p1, v0}, Ljava/lang/String;->equals(Ljava/lang/Object;)Z
    move-result v1
    return v1
.end method

.method public count(I)I
    .registers 3
    if-lez p1, :done
    add-int/lit8 v0, p1, -1
    invoke-virtual {p0, v0}, Lcom/forja/calls/Vault;->count(I)I
    :done
    return p1
.end method

.method public ping(I)V
    .registers 2
    invoke-virtual {p0, p1}, Lcom/forja/calls/Vault;->pong(I)V
    return-void
.end method

.method public pong(I)V
    .registers 2
    invoke-virtual {p0, p1}, Lcom/forja/calls/Vault;->ping(I)V
    return-void
.end method

.method public log(Ljava/lang/String;)V
    .registers 3
    invoke-virtual {p1}, Ljava/lang/String;->length()I
    move-result v0
    invoke-virtual {p0, v0}, Lcom/forja/calls/Vault;->log(I)V
    return-void
.end method

.method public log(I)V
    .registers 2
    return-void
.end method

.method public getName()Ljava/lang/String;
    .registers 2
    const-string v0, "vault"
    return-object v0
.end method

.method public native nativeHash()I
.end method

.method public byName(Ljava/lang/reflect/Method;)V
    .registers 3
    const/4 v0, 0
    invoke-virtual {p1, p0, v0}, Ljava/lang/reflect/Method;->invoke(Ljava/lang/Object;[Ljava/lang/Object;)Ljava/lang/Object;
    return-void
.end method

.method public send()V
    .registers 3
    new-instance v0, Lokhttp3/Client;
    invoke-direct {v0}, Lokhttp3/Client;-><init>()V
    invoke-virtual {v0}, Lokhttp3/Client;->send()V
    return-void
.end method

.method public toString()Ljava/lang/String;
    .registers 2
    invoke-virtual {p0}, Lcom/forja/calls/Vault;->getName()Ljava/lang/String;
    move-result-object v0
    return-object v0
.end method
