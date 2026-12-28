# Distribuição Expo por conta no Millbody CLI

Escopo aprovado pelo usuário. Base do CLI em master d52f083.

## 0. SCOPE

Atualizar exclusivamente millbody-cli. Oferecer ao app Expo um caminho de build e distribuição móvel por conta independente das branches accounts/*. Preservar os comandos da arquitetura legacy e o caminho antigo das marcas ainda não migradas. Alterações restritas a src/cli.js, registro, handlers Expo, módulos novos sob src, documentação, testes e metadados se necessário.

A parte móvel inclui IPA e AAB assinados, envio para teste e submissão de produção mediante comando explícito. Não ativar ou publicar nada durante o desenvolvimento. Backend, Studio, Alderaan, migração de chaves, alterações persistentes no app, publicação npm, builds de TV e exclusão de branches exigem frentes próprias. Uma conta com personalizações exclusivas pendentes deve continuar no fluxo anterior.

## 1. REQUIREMENTS

- build --account <slug> --platform ios|android|all gera artefatos. all significa iOS e Android neste recorte. Um cliente por execução. Rejeitar seletores conflitantes, duplicados, argumentos inválidos e marcas sem perfil. Status por plataforma e saída não zero em falha. Lotes de contas ficam para uma extensão posterior.
- submit --account <slug> --track beta envia o artefato selecionado ao TestFlight ou à faixa interna do Play. release --account <slug> --track production submete para revisão sob confirmação explícita. No Google Play, a liberação após aprovação depende da configuração de publicação gerenciada da conta. Exibir essa consequência antes de confirmar. Nenhuma promoção implícita. Exigir identificação inequívoca do manifesto de build e da plataforma, confirmação de produção e simulação --dry-run sem mutação, rede ou credenciais.
- Cada conta usa o app ID de cada plataforma, destino da loja, versão, número de build e referências privadas de assinatura preexistentes. Sem gerar chave substituta, misturar contas, gravar segredo no pacote, relatório ou log. Validar identificadores no pacote antes do envio. Rejeitar versões repetidas, artefatos trocados, ausentes, adulterados ou não assinados.
- Não alterar checkout, arquivos, branches, índice, caches de terceiros ou ambiente do desenvolvedor. Testar com checkout sujo, caminhos com espaços, cancelamento e falhas de serviços. Diagnóstico com ação recomendada e sem expor dados de autenticação.

## 2. DESIGN

- Reutilizar detecção Expo, registro, ajuda, validação da conta, proc e injeção dos executores. Trabalhar com argumentos separados e shell desabilitado. Incluir verificação das ferramentas por plataforma, sem instalações automáticas adicionais.
- Materializar apenas um commit confiável e identificado do app em diretório privado por conta e plataforma. Isolar configuração, TMPDIR, dependências, caches e saída. Obter millbody.json e assets validados do Alderaan na área temporária. Não executar o script global de limpeza sobre o projeto. O app atual calcula buildNumber pelo relógio. Aplicar os valores reservados na configuração gerada do build isolado e conferir os metadados finais.
- Usar perfis externos ao Git com referências de credenciais por conta e números explícitos até existir serviço central. Gradle bundleRelease e Xcode archive/export, com Fastlane para transporte. Validar assinatura, plataforma e conta esperada. Exportar artefato e manifesto sem segredos por criação exclusiva com commit, versão, número, conta, plataforma, identificador e SHA-256. Preservar saída em caso de falha no envio.
- Separar preparação, assinatura, verificação e envio. Não autorizar múltiplos destinos de produção por engano. Testes herméticos com processos simulados, Git real local e dados fictícios. Homologação real requer ferramentas nativas, credenciais e autorização específica.

## 3. TASKS

Cada item estimado em até 30 minutos e verificável isoladamente.

- [x] T1 LOW. Registrar comandos, ajuda, seletores, validação e dry-run.
- [x] T2 MEDIUM. Validar inventário, perfil de marca e referências externas.
- [x] T3 MEDIUM. Criar snapshot por commit, isolar diretórios e limpar com segurança.
- [x] T4 MEDIUM. Resolver configuração Alderaan e recursos da marca com validação.
- [x] T5 MEDIUM. Aplicar a versão e o número reservados no prebuild isolado.
- [x] T6 MEDIUM. Integrar assinatura Android e construção AAB.
- [x] T7 MEDIUM. Integrar assinatura iOS e exportação IPA.
- [x] T8 MEDIUM. Verificar identidade e assinatura dos pacotes e persistir manifesto.
- [x] T9 MEDIUM. Implementar envio beta e submissão protegida no Play.
- [x] T10 MEDIUM. Implementar envio beta e submissão protegida na Apple.
- [x] T11 MEDIUM. Cobrir execução nas duas plataformas, retomada e falha parcial.
- [x] T12 MEDIUM. Testes de domínio, erros, regressões legacy e ajuda.
- [x] T13 MEDIUM. Integração com Git local e ferramentas falsas para duas contas.
- [x] T14 MEDIUM. Validar instalação empacotada, npm test e npm run test:coverage.
- [x] T15 LOW. Documentar operação e pendências externas em README e docs.

## Análise dual

**Riscos e mitigação**

- O app importa millbody.json em src/old/modernStyle/constants.js e o plugin withAndroidSigning lê android.key. Produzir o JSON empacotável por lista de campos públicos, mantendo credenciais fora dele. Aplicar assinatura separadamente no projeto gerado, impedir assinatura debug e validar certificado final contra perfil. Não herdar token Alderaan no Metro, imprimir erro Axios completo nem repassar segredo a subprocessos alheios. Injetar sentinelas falsas nos testes e verificar logs, manifesto e pacote.
- hasExpoMarker requer millbody.json, ausente num clone limpo. Para os comandos novos aceitar o conjunto de marcadores específicos do app Expo sem exigir o arquivo gerado. No diretório isolado sobrescrever .env.account e account.json, impedir precedência de variáveis herdadas e isolar TMPDIR. Evitar scripts de limpeza compartilhada. Testar dois processos simultâneos e um projeto consumidor com alterações locais.
- Os números de build explícitos devem ser reservados pelo operador ou CI por conta e plataforma. Checar a loja antes de enviar. Se já enviado em beta, promover apenas aquele build específico, sem upload duplicado. Consultar o estado remoto após timeout antes de repetir, bloqueando resultado ambíguo. Sem serviço central não garantir reserva distribuída.

**Reuso e ganho**

- Preservar create e demais fluxos existentes. Registrar comandos Expo em src/commands/registry/expo.js e makeExpoHandlers, aproveitando ajuda automática. Validar ferramentas apenas para o destino e estágio escolhidos com evaluateRequirements. Reutilizar findProjectRoot e ACCOUNT_REGEX onde aplicável.
- Usar installProcMock, mockFetch e expoProject em test/helpers/world.js. O mesmo manifesto serve para simulação, submissão, promoção e retomada sem recompilar. Confirmar que os fixtures não exigem acesso externo.

## Decisões aprovadas

1. Entregar a distribuição Expo móvel de uma conta por execução, com build assinado IPA ou AAB, opção para ambas as plataformas e envio explícito. Lotes de contas e TV ficam para etapas futuras.
2. Preservar create, os comandos atuais e a arquitetura legacy. As marcas migradas adotam build --account em área temporária sem troca de branch. A detecção específica permite um clone do app sem millbody.json.
3. Usar --profile com arquivo JSON privado que associa a conta a perfis android e ios. Cada plataforma informa appId, version e buildNumber. Os nomes das variáveis de ambiente referenciam material privado externo. O app isolado recebe a configuração pública e a versão daquela distribuição.
4. Gerar Android sem android.key no JSON público e assinar o bundle por jarsigner fora do Gradle. No iOS usar equipe local com provisionamento automático do Xcode. Verificar a identidade antes de gravar o artefato.
5. Enviar somente o pacote selecionado por --manifest, uma plataforma por vez. A promoção de produção exige confirmação expressa e o recibo de envio beta do mesmo arquivo. Conferir a situação de publicação gerenciada no Google Play.

## Contrato entre módulos

- A coordenação fornece conta, plataforma, diretório de projeto isolado, diretório temporário privado, perfil da plataforma, ambiente original, indicador de simulação, estágio e arquivo quando aplicável. O ambiente original nunca é herdado indiscriminadamente por ferramentas externas.
- O adaptador nativo gera o artefato em área privada e verifica pacote e assinatura. O adaptador de lojas faz transporte e promoção. Cada adaptador valida os dados correspondentes ao estágio. O orquestrador verifica o manifesto e o hash antes de chamar o verificador nativo.
- O uso conjunto de adaptadores injetáveis e testes herméticos permite validar a integração sem chaves de clientes.

## Resultado de QA

Aprovado para entrega local do CLI 2.1.0. A revisão identificou e confirmou a correção de duas lacunas. Os campos labels, icons e order do tema são preservados por conta. O envio beta Android rejeita códigos ultrapassados em qualquer faixa. O [registro de entrega](../../docs/007-distribuicao-expo.md) inclui os testes, o prebuild do app e os limites da homologação. Não houve envio nem publicação.
