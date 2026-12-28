const expoCommands = [
  {
    name: "build-ios",
    aliases: [],
    archs: ["expo"],
    summary: "Gera o build de release iOS (expo)",
    usage: "millbody build-ios --arch expo --project <caminho>",
    description:
      "Executa o pipeline de build iOS do app-mobile via yarn predeploy:ios. Disponível somente no modo expo.",
    flags: [],
    examples: ["millbody build-ios --arch expo --project ./app-mobile"],
    prerequisites: [
      "Xcode instalado",
      "yarn instalado",
      "Projeto expo em --project",
    ],
    external: ["yarn predeploy:ios"],
    sideEffects: [],
    interactive: false,
  },
  {
    name: "web",
    aliases: [],
    archs: ["expo"],
    summary: "Sobe o servidor web do app-mobile (expo start --web)",
    usage: "millbody web --arch expo --project <caminho>",
    description:
      "Inicia o servidor Expo para a plataforma web via yarn web. Disponível somente no modo expo.",
    flags: [],
    examples: ["millbody web --arch expo --project ./app-mobile"],
    prerequisites: ["yarn instalado", "Projeto expo em --project"],
    external: ["yarn web"],
    sideEffects: [],
    interactive: false,
  },
  {
    name: "connect-alderaan",
    aliases: [],
    archs: ["expo"],
    summary: "Atualiza millbody.json da API Alderaan sem rebuild completo (expo)",
    usage: "millbody connect-alderaan --arch expo --project <caminho>",
    description:
      "Executa yarn connect-alderaan no app-mobile: atualiza millbody.json a partir da API Alderaan sem disparar o pipeline completo de rebuild. Operação idempotente. Disponível somente no modo expo.",
    flags: [],
    examples: ["millbody connect-alderaan --arch expo --project ./app-mobile"],
    prerequisites: ["yarn instalado", "Projeto expo em --project"],
    external: ["yarn connect-alderaan"],
    sideEffects: ["Atualiza millbody.json no projeto"],
    interactive: false,
  },
];

export default expoCommands;

for (const [name, summary, track] of [
  ["build", "Gera IPA ou AAB assinado em cópia isolada do commit HEAD"],
  ["submit", "Envia um pacote verificado ao TestFlight ou teste interno do Play", "beta"],
  ["release", "Promove a versão beta selecionada para revisão de produção", "production"],
]) {
  const example = "millbody " + name + " --account arka --profile ~/arka.json --platform android" +
    (track ? " --manifest ./manifest.json --track " + track : "") +
    (name === "release" ? " --confirm arka" : "");
  expoCommands.push({
    name, aliases: [], archs: ["expo"], summary,
    usage: example.replaceAll("arka", "<conta>"),
    description: summary + ". Não altera a branch ativa. Use --dry-run para conferir a seleção.",
    flags: [
      { flags: "--account", description: "Código da marca." },
      { flags: "--profile", description: "Perfil JSON privado fora do projeto." },
      { flags: "--platform", description: track ? "ios ou android." : "ios, android ou all." },
      { flags: "--dry-run", description: "Valida o plano localmente sem gerar ou enviar arquivos." },
      ...(track ? [
        { flags: "--manifest", description: "Caminho do manifest.json de build." },
        { flags: "--track", description: track },
      ] : [{ flags: "--output", description: "Diretório de saída. Padrão ~/.millbody/builds." }]),
      ...(name === "release" ? [{ flags: "--confirm", description: "Repita o código da conta para autorizar produção." }] : []),
    ],
    examples: [example + " --dry-run"],
    prerequisites: [track ? "Fastlane e acesso à loja" : "Git, Yarn e ferramentas nativas da plataforma"],
    external: [track ? "Fastlane" : "Alderaan, Expo e Gradle ou Xcode"],
    sideEffects: [track ? "Altera o estado do aplicativo na loja." : "Cria pacote assinado e manifesto."],
    interactive: false,
  });
}
