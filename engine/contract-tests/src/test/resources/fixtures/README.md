# Contract fixtures

Smali written for Forja's contract suite (ADR-0005); same licence as the repository. jadx
compiles them to dex inside the tests (`jadx-smali-input`), so no Android SDK is needed.

| File | Covers |
|---|---|
| `Animal`, `Dog` | Inheritance and an abstract method; `Dog.greet` names a method and a field of `Animal` through `Dog`, and a class in a string, for the smali (S2-09) |
| `Outer`, `Outer$Inner`, `Outer$1` | A nested class (in the tree) and an anonymous one (not in the tree); `twice` and `task` carry source lines out of dex order, for the tree's member order |
| `Calc` | Overloads, and local variables |
| `Holder` | A qualified inner class name (`Outer.Inner`) used from another class |
| `Lambdas` | A lambda (`invoke-custom` + `LambdaMetafactory`) |
| `Config`, `Config$Level` | Static fields (a constant and a counter) and an inner enum whose values take an argument; its `$values()`, as javac writes it, is renamed by jadx when it decompiles the class (the tree keeps the name from loading) |
| `com/forja/other/Shape` | An interface in a sibling package (package compaction) |
| `Root` | A class in the default package |
