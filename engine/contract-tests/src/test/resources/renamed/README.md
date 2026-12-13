# Renamed package fixture

`a/do/Thing.smali`: a class in a package whose name is a Java keyword. jadx renames the package
(its alias is no longer `a.do`), while Forja's tree shows the raw name. Opened on its own by
`FilterContractTest`, so it does not change the counts of the main fixtures.
