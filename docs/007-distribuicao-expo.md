# 007 — Distribuição Expo por conta

## Resumo executivo

O CLI prepara builds móveis por conta a partir de um commit compartilhado, registra cada artefato e separa o envio beta da promoção para produção. Uma cópia privada de HEAD concentra configuração, recursos e projeto nativo. Isso permite migrar gradualmente as marcas que já usam o código comum e manter o checkout de desenvolvimento intacto. A validação incluiu a suíte do CLI, uma pré-compilação do app em ambas as plataformas e testes isolados de assinatura e transporte. Não houve envio real às lojas.

## Operação

O [guia de distribuição do README](../README.md#distribuição-expo-por-conta) inclui um perfil fictício, as ferramentas por plataforma, a sequência de comandos e a recuperação de um envio interrompido.

1. Confira o HEAD do app e a elegibilidade da marca. O fluxo preserva o identificador existente, mas não traz arquivos exclusivos de uma branch de cliente.
2. Crie o perfil fora da árvore do app, reserve os números por plataforma e configure as referências privadas. O build real exige credenciais do Alderaan e do registro de dependências. A simulação permite revisar a seleção sem rede nem credenciais.
3. Use `build` para obter um IPA ou AAB e um manifesto por plataforma. O manifesto vincula commit, conta, app, versão, número, nome do pacote e SHA-256. O diretório de saída deve ficar fora do checkout.
4. Use `submit` para a faixa interna do Google Play ou TestFlight. O envio à Apple pode terminar antes do processamento na loja. Aguarde o build válido antes de promover.
5. Use `release` com a confirmação específica da conta e o recibo beta do mesmo pacote. Confira a configuração de publicação gerenciada do Google Play. O fluxo Apple solicita revisão com liberação manual.

## Verificações

| Verificação | Resultado observado |
| --- | --- |
| `npm test` e `npm run test:coverage` | 529 aprovados, nenhuma falha e 8 TODO preexistentes. A cobertura JavaScript global atingiu 97,82% das linhas, 95,01% dos ramos e 98,00% das funções. |
| `bash test/smoke/smoke-install.sh` | Passou com instalação em prefixo temporário. O script confirmou que o postinstall tentou o setup. O setup interno registrou saída 1 no ambiente com ferramentas simuladas. |
| `build --dry-run` no app d2422b6 | O exemplo do README selecionou Android 287 e iOS 154. O estado Git do app permaneceu igual. |
| Preparação Expo de d2422b6 em diretórios isolados | O prebuild offline gerou Android com org.example.demo, versionCode 154 e versionName 3.2.1, além de Demo.xcodeproj e Podfile para iOS. Foram usados uma marca e um Alderaan simulados, dependências locais já instaladas e nenhuma execução de pod install. |
| Assinatura Android | Java 17 e jarsigner em arquivo de teste descartável. O verificador aceitou a assinatura esperada e recusou o arquivo sem assinatura ou alterado. |
| Fastlane 2.230.0 | Exercício local dos fluxos de teste e produção em Android e iOS com modelos reais, serviços e transporte simulados. |
| `ruby test/distribution_stores_test.rb` | Um teste e duas asserções passaram. O código 491 foi bloqueado antes do upload porque a produção já estava em 500. |

A revisão confirmou a preservação de rótulos, ícones e ordem das abas para duas marcas simultâneas. A verificação de versões Android examina todas as faixas antes de enviar uma beta.

## Limites de homologação

Permanecem pendentes uma compilação completa com instalação limpa, assinatura de distribuição da marca, uso de credenciais e recursos reais, homologação nos canais de teste e conferência nas lojas. O teste de assinatura usa uma amostra local. A cobertura do Node não mede Java ou Ruby. O CLI não reserva números entre máquinas. O operador ou a automação de entrega deve coordená-los e preservar os recibos.

A atualização não muda o comportamento de `create`, do projeto legacy ou dos comandos anteriores. Ela não cria um cofre, altera o backend, remove branches, publica o pacote npm ou distribui builds de TV.
