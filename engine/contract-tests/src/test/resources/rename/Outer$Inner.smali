.class public Lcom/forja/rn/Outer$Inner;
.super Ljava/lang/Object;
.annotation system Ldalvik/annotation/EnclosingClass;
    value = Lcom/forja/rn/Outer;
.end annotation

.annotation system Ldalvik/annotation/InnerClass;
    accessFlags = 0x1
    name = "Inner"
.end annotation

.field final synthetic this$0:Lcom/forja/rn/Outer;

.method public constructor <init>(Lcom/forja/rn/Outer;)V
    .registers 2
    iput-object p1, p0, Lcom/forja/rn/Outer$Inner;->this$0:Lcom/forja/rn/Outer;
    invoke-direct {p0}, Ljava/lang/Object;-><init>()V
    return-void
.end method

.method public read()I
    .registers 2
    iget-object v0, p0, Lcom/forja/rn/Outer$Inner;->this$0:Lcom/forja/rn/Outer;
    invoke-static {v0}, Lcom/forja/rn/Outer;->access$000(Lcom/forja/rn/Outer;)I
    move-result v0
    return v0
.end method
