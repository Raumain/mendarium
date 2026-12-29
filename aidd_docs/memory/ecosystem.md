# Ecosystem

```mermaid
flowchart LR
  Agent([Agent])
  Vcs["GitHub · vcs.md"]
  Deploy["Dokploy · human only"]
  Agent -- cli --> Vcs
  Vcs -- "push" --> Deploy
```
