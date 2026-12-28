# Atualização de cross-spawn no CLI

## 0. Escopo
Correção pontual de dependência de desenvolvimento do ESLint. Aplicar a exceção de atualização simples do AGENTS.md. A branch parte de master 974bcaf e isola a edição local de yarn.lock.

## 1. Requisitos
Resolver cross-spawn 7.1.2 no npm e no Yarn, compatível com ^7.0.6 e acima do mínimo 7.1.1 informado no alerta. Preservar as demais versões e o pacote público. Nenhum script de instalação, publicação, push ou merge.

## 2. Design
O registro npm confirma que 7.1.2 é a versão mais recente dentro da série 7. As dependências which, path-key e shebang-command permanecem compatíveis. Atualizar os dois formatos do lock npm v2 e o seletor Yarn sem alterar o manifesto.

## 3. Tarefas
- [x] T1. Atualizar somente as entradas de cross-spawn nos dois lockfiles e verificar integridade no registro npm.
- [x] T2. Validar resolução, instalação sem scripts e testes do CLI. Conferir alterações e preservar a master.

## Resultado

O [aviso do GitHub](https://github.com/advisories/GHSA-w3gc-668g-rf8f) indica a correção na série 7 a partir de 7.1.1. O commit 5130556 atualizou apenas versão, URL e integridade para 7.1.2 nas entradas dos dois lockfiles. A instalação isolada com npm ci --ignore-scripts confirmou a resolução via ESLint. O teste do CLI passou com 529 aprovações, nenhuma falha e 8 TODO antigos. Outra instalação isolada com yarn install --frozen-lockfile --ignore-scripts confirmou 7.1.2. git diff --check passou e o diff local de yarn.lock da master permaneceu intacto.
