# Callbacks of Java, of a library that comes with the app, and a lambda linked at run time.
.class public Lcom/forja/trace/Listeners;
.super Ljava/lang/Object;
.source "Listeners.java"
.implements Ljava/util/function/Consumer;
.implements Landroid/content/SharedPreferences$OnSharedPreferenceChangeListener;

.method public constructor <init>()V
    .registers 1
    invoke-direct {p0}, Ljava/lang/Object;-><init>()V
    return-void
.end method

.method public static each(Ljava/util/Optional;Landroid/content/SharedPreferences;)V
    .registers 3
    new-instance v0, Lcom/forja/trace/Listeners;
    invoke-direct {v0}, Lcom/forja/trace/Listeners;-><init>()V
    invoke-virtual {p0, v0}, Ljava/util/Optional;->ifPresent(Ljava/util/function/Consumer;)V
    invoke-interface {p1, v0}, Landroid/content/SharedPreferences;->registerOnSharedPreferenceChangeListener(Landroid/content/SharedPreferences$OnSharedPreferenceChangeListener;)V
    return-void
.end method

.method public accept(Ljava/lang/Object;)V
    .registers 2
    return-void
.end method

.method public onSharedPreferenceChanged(Landroid/content/SharedPreferences;Ljava/lang/String;)V
    .registers 3
    return-void
.end method

.method public static give(Ljava/lang/String;)V
    .registers 2
    new-instance v0, Lcom/forja/trace/Ours;
    invoke-direct {v0}, Lcom/forja/trace/Ours;-><init>()V
    invoke-static {p0, v0}, Lio/reactivex/Flow;->give(Ljava/lang/String;Lio/reactivex/FlowSubscriber;)V
    return-void
.end method

.method public static wait(Landroid/os/Handler;Ljava/lang/Runnable;J)V
    .registers 4
    invoke-virtual {p0, p1, p2, p3}, Landroid/os/Handler;->postDelayed(Ljava/lang/Runnable;J)Z
    return-void
.end method

.method public static lambda(Landroid/widget/Button;)V
    .registers 2
    invoke-custom {}, call_site_0("onClick", ()Landroid/view/View$OnClickListener;, (Landroid/view/View;)V, invoke-static@Lcom/forja/trace/Listeners;->clicked(Landroid/view/View;)V, (Landroid/view/View;)V)@Ljava/lang/invoke/LambdaMetafactory;->metafactory(Ljava/lang/invoke/MethodHandles$Lookup;Ljava/lang/String;Ljava/lang/invoke/MethodType;Ljava/lang/invoke/MethodType;Ljava/lang/invoke/MethodHandle;Ljava/lang/invoke/MethodType;)Ljava/lang/invoke/CallSite;
    move-result-object v0
    invoke-virtual {p0, v0}, Landroid/widget/Button;->setOnClickListener(Landroid/view/View$OnClickListener;)V
    return-void
.end method

.method private static clicked(Landroid/view/View;)V
    .registers 1
    return-void
.end method

.method public static forget(Landroid/content/SharedPreferences;Landroid/text/Spannable;I)V
    .registers 4
    new-instance v0, Lcom/forja/trace/Listeners;
    invoke-direct {v0}, Lcom/forja/trace/Listeners;-><init>()V
    invoke-interface {p0, v0}, Landroid/content/SharedPreferences;->unregisterOnSharedPreferenceChangeListener(Landroid/content/SharedPreferences$OnSharedPreferenceChangeListener;)V
    invoke-static {p1, p2}, Landroid/text/Selection;->setSelection(Landroid/text/Spannable;I)V
    return-void
.end method
