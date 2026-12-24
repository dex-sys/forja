.class public final Lcom/forja/trace/Accessed$Inner;
.super Ljava/lang/Object;

.annotation system Ldalvik/annotation/EnclosingClass;
    value = Lcom/forja/trace/Accessed;
.end annotation

.field final synthetic this$0:Lcom/forja/trace/Accessed;

.method public constructor <init>(Lcom/forja/trace/Accessed;)V
    .registers 2
    iput-object p1, p0, Lcom/forja/trace/Accessed$Inner;->this$0:Lcom/forja/trace/Accessed;
    invoke-direct {p0}, Ljava/lang/Object;-><init>()V
    return-void
.end method

.method public built()Ljava/lang/String;
    .registers 2
    iget-object v0, p0, Lcom/forja/trace/Accessed$Inner;->this$0:Lcom/forja/trace/Accessed;
    invoke-static {v0}, Lcom/forja/trace/Accessed;->access$build(Lcom/forja/trace/Accessed;)Ljava/lang/String;
    move-result-object v0
    return-object v0
.end method

.method public kept()Ljava/lang/String;
    .registers 2
    iget-object v0, p0, Lcom/forja/trace/Accessed$Inner;->this$0:Lcom/forja/trace/Accessed;
    invoke-static {v0}, Lcom/forja/trace/Accessed;->access$getData$p(Lcom/forja/trace/Accessed;)Ljava/lang/String;
    move-result-object v0
    return-object v0
.end method
