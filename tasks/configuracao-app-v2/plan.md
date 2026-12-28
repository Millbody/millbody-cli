# Configuração publicada de marca V2

Especificação aprovada. Bases consultadas em app-mobile d2422b6, backend 534119dc e millbody-cli 2fd349d. Este repositório executa T08, T09 e as validações de integração do CLI.

## 0. SCOPE

O Rails entrega uma configuração versionada para o build de uma marca e para a atualização remota do tema. Ambos leem os valores publicados do mesmo aplicativo e tema. Manter funcionais os binários instalados, as ferramentas antigas e o trabalho do Studio.

| Área | Escopo proposto |
| --- | --- |
| Rails | Acrescentar REST no Alderaan e campo tipado no GraphQL de alunos. Reusar as fontes AccountApp e account_app_theme.chosen_settings. |
| millbody-cli | Adaptar o build Expo em src/distribution/branding.js. Preservar comandos legados e perfis privados. |
| app-mobile | Android, iOS, web e pacotes web de TV e Tauri compartilham a leitura Expo. Validar app.config.ts, tv/scripts/prepare.cjs e desktop/tauri/src-tauri/generate-config.cjs com arquivo compatível. |
| Consumidores anteriores | Garantir que scripts/millbody.sh, legacy-app, o CLI 2.1.0 e tizen-dotnet/src/Millbody.Data/Content/MvpOperations.cs continuem funcionando pela V1. Migrar o cliente .NET para V2 depende da escolha de escopo. |

Fora do recorte inicial ficam escrever temas no Studio, alterar a persistência de chosen_settings, migrar contas em lote, alterar credenciais ou IDs publicados, criar serviço de numeração, publicar em lojas, eliminar branches e obsoletar a V1. As especificações studio-compatibilidade-legada e studio-integracao orientam regressões de publicação, mas não especificam este contrato.

## 1. REQUIREMENTS

- RF01. SchemaVersion inteiro 2 e revision opaca identificam contrato e conteúdo publicado. A versão de distribuição e o número de build são independentes. Campo opcional desconhecido pode ser ignorado. Estrutura obrigatória ausente, tipo inválido, conta divergente ou versão principal desconhecida impedem a aplicação.
- RF02. A projeção deve preservar identidade, cores, dimensões, fontes, rótulos, ícones, ordem, abas visíveis e ocultas, opções específicas de telas e Menu, conteúdo de compra e imagens. Inventariar antes do piloto cada campo lido, inclusive labels, icons e order quando presentes. Configuração de interface não autoriza acesso, não libera compra nem concede leitura de saúde.
- RF03. Preservar a tela de abertura e a primeira ocorrência visível dos aliases Menu e Profile. Distinguir ausência, nulo, vazio e false. Tratar true, "true" e a sentinela legada NAV_0_SHOW como visíveis, false e "false" como ocultos. Definir equivalência de demais sentinelas NAV_n_SHOW em fixtures. Bloquear na migração os valores ambíguos sem equivalência comprovada. Manter o tipo String de show na V1 e usar Boolean na V2.
- RF04. Proibir segredos e dados privados em toda a projeção, logs, relatórios e bundles, inclusive campos aninhados. Não encaminhar o token do Alderaan ao host de imagens. Permitir apenas HTTPS, hosts aprovados e formatos e tamanhos validados. Não reutilizar URL temporária vencida como identidade do ativo.
- RF05. A abertura offline mantém uma configuração válida da mesma marca. Resposta atrasada ou parcial, troca de conta, logout e mudança de ambiente não substituem a configuração corrente. Prever prazo da requisição e recuperação sem bloquear a abertura.
- RF06. Entregar a V2 com ativação e reversão por conta. Produzir evidências com duas marcas sintéticas e clientes novos e antigos. Uma ativação não pode afetar outra marca.

## 2. DESIGN

### Projeção Rails

Hoje o GET /api/alderaan/v1/:account/app e o campo account.app.settings usam lib/translator/account_app.rb. O tradutor também compõe android.key. Extrair ou compartilhar somente as regras públicas testadas, produzindo a V2 por lista positiva recursiva de campos e tipos. Não serializar o objeto V1 completo, dados brutos de chosen_settings ou rascunhos do Studio. Projetar os dados coerentes de uma única revisão. Gerar revision a partir da representação canônica dos valores compartilhados, excluindo URLs efêmeras. Para o build registrar também a identidade imutável ou digest dos ativos, validar a mesma revisão ao obter as imagens e rejeitar inconsistências. Uma revisão pode ser restaurada, logo não ordenar os identificadores como datas.

### REST de build

Proposta de GET /api/alderaan/v2/:account/app, com escopo administrativo do Alderaan e parâmetro de conta próprio da V2. O DefaultController atual consulta params[:v1_account]. Autenticar e autorizar antes de fornecer dados, verificar todos os vínculos e testar sem token, usuário comum, conta ausente, app ausente e acesso cruzado. Consolidar o manifesto dos ativos com a configuração para evitar inconsistências entre as duas chamadas V1. Exemplo sintético reduzido, com digests ilustrativos.

```json
{
  "schemaVersion": 2,
  "revision": "r-demo-17",
  "account": "demo",
  "build": {
    "appLabel": "Demo",
    "appId": "org.example.demo",
    "ios": {"appId": "org.example.demo"},
    "android": {"appId": "org.example.demo"},
    "assets": [
      {"code": "icon", "uri": "https://assets.example.invalid/icon.png", "sha256": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"},
      {"code": "splashscreen", "uri": "https://assets.example.invalid/splash.png", "sha256": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"}
    ]
  },
  "runtime": {
    "theme": {"colors": {"primary": "#006BF3"}, "fontFamily": "Inter"},
    "navigationTabs": [{"screen": "menu", "label": "Menu", "icon": "user", "show": true}],
    "screens": {},
    "disabledInappPurchase": false
  }
}
```

Auditar se há digests disponíveis para todos os ativos. Se for necessária persistência nova, voltar à especificação antes de migrar dados. Não calcular hashes baixando imagens a cada consulta do app. O código da conta e os IDs específicos de plataforma prevalecem sobre o ID comum e devem coincidir com o perfil. Sem substituição automática se divergirem. Versão e número ficam no perfil externo da distribuição. Nenhum campo de runtime altera a identidade do binário.

### GraphQL de execução

Acrescentar configurationV2 em Types::AccountAppType, com campos tipados e seleção independente da consulta V1. Limitar a conta ao context[:account] da query existente, respeitando o acesso anterior ao login. Reutilizar tipos de cores, dimensões e telas quando semanticamente equivalentes. Criar um tipo próprio para navigationTabs com show booleano. Exemplo de seleção reduzida.

```graphql
query AppConfigurationV2 {
  account {
    code
    app {
      configurationV2 {
        schemaVersion
        revision
        account
        runtime {
          theme { colors { primary } fontFamily }
          navigationTabs { screen label icon show }
          disabledInappPurchase
        }
      }
    }
  }
}
```

O campo não expõe build, assets privados nem parâmetros de administração. A seleção completa deve incluir todas as telas suportadas e somente dados de marca. Para o mesmo estado publicado, conferir a equivalência da seleção GraphQL com a parcela correspondente do REST. Evitar registrar URLs, tokens ou conteúdo integral ao diagnosticar uma resposta inválida.

### Adaptadores e compatibilidade

| V2 | Saída compatível |
| --- | --- |
| account, build.appLabel, build.appId, build.ios.appId, build.android.appId | Campos correspondentes em millbody.json, account.json e .env.account consistentes com a marca. |
| build.assets | Recursos locais de src/assets/images, nomes únicos e normalizados. Downloads obrigatórios de icon e splashscreen. Conferir demais imagens usadas pela marca. |
| runtime.theme, runtime.navigationTabs, runtime.screens | theme e theme.navigationTabs, theme.screens e a projeção compatível de theme.screen.menu.menuOptions. No app, projetar em account.app.settings. Converter show ao tipo exigido pelo consumidor. |
| runtime.disabledInappPurchase, runtime.premiumModal, textos e imagens publicados | Campos equivalentes do aplicativo. Preservar caminhos de leitura e semântica da versão instalada. |
| Perfil de distribuição externo | versionLabel e versionNumber do arquivo local. Chaves e senhas somente no estágio de assinatura. |

O CLI novo valida com esquema versionado, normaliza e continua gerando millbody.json compatível em sua cópia privada. Não substituir globalmente EXPO_PUBLIC_ALDERAAN_URL, que pode incluir /v1. Definir base V2 independente. A execução antiga de yarn millbody usa connect-alderaan.cjs, download-images.cjs e o plugin withAndroidSigning que depende de android.key. Preservá-la em V1, sem replicar o segredo na V2 nem aceitar assinatura debug como alternativa. Garantir APK/AAB e IPA com identidade da conta correta nas verificações de build já existentes.

No app, usar um adaptador com Zod e um único responsável pela configuração ativa. Em src/core/theme/theme.use-case.ts, substituir a leitura global theme-cache:v1 por chave segregada por ambiente, conta e versão de esquema. Não migrar cache de origem incerta. Em cada geração de sessão, iniciar com a configuração embarcada validada, promover cache válido da mesma marca e depois a resposta remota válida mais recente. Não deixar uma leitura assíncrona antiga sobrescrever a rede. Invalidar solicitações pendentes na troca de marca ou sessão. Separar chaves Apollo ou usar consulta sem cache para o novo campo. Tratar GET_ACCOUNT_THEME, GET_ACCOUNT_DEFERRED, ACCOUNT_QUERY no layout das abas e outros setAccount como escritores concorrentes. Dados complementares tardios não alteram a configuração ativa. Não misturar seções de revisões distintas.

### Implantação e reversão

| Cenário | Resposta esperada |
| --- | --- |
| Cliente V1 e Rails com V2 | REST V1, imagens e query settings inalterados. Comparar fixtures por consumidor. |
| Cliente novo e Rails anterior ou conta fora do piloto | Usar modo V1 declarado. No app, só tentar consulta V1 separada diante da ausência inequívoca do campo V2 ou desativação explícita. CLI seleciona V1 explicitamente, sem inferir suporte por um 404 de conta. |
| Ambos V2 ativos | Mesma configuração publicada e identidade em duas marcas. Atualizar tema e telas sem trocar IDs nem assinar novamente. |
| Falha de rede, timeout, formato desconhecido ou recurso inválido | App conserva última configuração válida da marca ou a embarcada. Build interrompe sem materializar pacote parcial. Limitar tentativas. |
| 401, 403 ou conta divergente | Sem downgrade nem troca de conta. Descartar resposta, respeitar fluxo de autenticação e impedir build. |
| Reversão | Suspender ativação V2 da conta, invalidar cache afetado, restaurar a projeção V1 e verificar a última versão estável. Preservar histórico e revalidar outra marca não afetada. |

Primeiro disponibilizar o servidor e provas de paridade sem ativação geral. Em seguida validar uma conta piloto e outra como controle, clientes antigos, reversão e expansão gradual. Sem migração de dados ou alteração de produção nesta etapa.

## 3. TASKS

Itens de até 30 minutos, subdivididos por grupo de campos ou destino quando necessário. Iniciar apenas após aprovação do contrato.

- [ ] T01 LOW Mapear as fontes e leituras V1 de identidade, tema, imagens, abas e telas por consumidor.
- [ ] T02 MEDIUM Definir esquema, compatibilidade, sinal de desativação e fixtures sintéticas de duas marcas.
- [ ] T03 MEDIUM Validar origem de revisão e digests e levantar limitações de recursos legados.
- [ ] T04 MEDIUM Projetar identidade e tema publicados sem credenciais e testar paridade V1.
- [ ] T05 MEDIUM Projetar navegação, telas e Menu. Verificar aliases, índices esparsos e sentinelas.
- [ ] T06 MEDIUM Expor REST administrativo e validar status, ativo, identidade e isolamento.
- [ ] T07 MEDIUM Expor tipos e consulta GraphQL. Comparar resultados via specs dos dois contratos.
- [x] T08 MEDIUM Adaptar a seleção de versão no CLI e validar perfil, ativos e manifesto por conta.
- [x] T09 MEDIUM Produzir arquivo local compatível. Testar isolamento em paralelo e rejeição de segredos.
- [ ] T10 MEDIUM Normalizar V2 no app e garantir a leitura V1 independente.
- [ ] T11 MEDIUM Integrar cache, concorrência, troca de sessão e dados diferidos em testes Jest.
- [ ] T12 MEDIUM Integrar store e abas. Cobrir todos os destinos registrados, inclusive Menu, Profile, Desafios, Chat e Healthy e rotas desconhecidas.
- [ ] T13 MEDIUM Validar Expo Android e iOS por marca e conferir saídas de prebuild e identidade.
- [ ] T14 MEDIUM Comparar web, Tauri e manifests Tizen e webOS. Validar D-pad, foco, Enter e Voltar em 1920×1080 via yarn tv:preview.
- [ ] T15 MEDIUM Testar V1 no .NET e ferramentas legadas, comparar antes e depois da publicação e reversão do Studio.
- [x] T16 LOW Documentar matriz de compatibilidade, evidências, limitações e reversão em cada repositório.

## Análise dual

A revisão de riscos destacou a inclusão de credenciais no tradutor V1, o parâmetro de rota específico, a concorrência entre cache e consultas e a possibilidade de misturar revisões de ativos. As mitigações estão na projeção por lista positiva, validação de conta, identidade dos ativos e prioridade de leitura. A revisão de reuso identificou os tipos de tema GraphQL, tabNavigation, prepareBrand e os testes do Studio em spec/services/millbody_studio/theme_spec.rb e spec/requests/admin/millbody_screens_spec.rb. Reutilizar cada peça apenas onde a semântica for equivalente.

## Decisões aprovadas

O plano integrado está em app-mobile. Nesta cópia os itens marcados representam a entrega do CLI. A V2 é explícita por perfil e mantém versões de loja independentes. O backend fornece a configuração administrativa REST e o app consome a projeção pública pelo GraphQL. O cliente .NET segue em V1. Procedimento e reversão no README. A suíte npm run test:coverage passou com 533 testes e 8 TODO. A conta sintética demo gerou millbody.json a partir da resposta Rails com igualdade de runtime e revisão no Zod do app. Sem distribuição às lojas.
