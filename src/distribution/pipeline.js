import { readProfiles } from "./options.js";
import { checkTools, isolated, resolveCommit } from "./workspace.js";
import { prebuild } from "./prebuild.js";
import { destination, readBuild, saveBuild } from "./manifest.js";
import { buildNative, verifyNative, validateNativeProfile } from "./native.js";
import { submitStore, validateStoreProfile } from "./stores.js";

async function build(ctx, output, deps) {
  const directory = destination(ctx, output);
  if (ctx.dryRun) return ctx.log(`Destino: ${directory}`);
  await isolated(ctx, async (job) => {
    const configuration = await prebuild(job);
    const artifact = await (deps.buildNative ?? buildNative)(job);
    const signed = { ...job, artifact, configuration };
    await (deps.verifyNative ?? verifyNative)(signed);
    ctx.signal.throwIfAborted();
    const manifest = await saveBuild(signed, directory);
    ctx.log(`Manifesto: ${manifest}`);
  });
}

async function submit(ctx, manifest, deps) {
  const job = { ...ctx, ...await readBuild(ctx, manifest) };
  ctx.log(`Arquivo: ${job.artifact} • SHA-256 ${job.sha256}`);
  if (ctx.dryRun) return (deps.submitStore ?? submitStore)(job);
  await isolated(job, async (upload) => {
    await (deps.verifyNative ?? verifyNative)(upload);
    ctx.signal.throwIfAborted();
    await (deps.submitStore ?? submitStore)(upload);
  });
}

export async function distribute(options, deps = {}) {
  const { template, projectDir: source, output, manifest, dryRun } = options;
  const log = deps.log ?? console.log;
  if (template === "release") {
    log("Produção: após a aprovação, o Google Play pode publicar automaticamente se a publicação gerenciada estiver desativada.");
  }
  const targets = readProfiles(options);
  const controller = new AbortController();
  const stop = () => controller.abort(new Error("Distribuição cancelada."));
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  try {
    const signal = deps.signal ?? controller.signal;
    const commit = template === "build" ? await resolveCommit(source, signal) : undefined;
    const failures = [];
    const snapshot = {};
    for (const target of targets) {
      signal.throwIfAborted();
      const ctx = {
        ...target, source, commit, signal, log, snapshot, env: deps.env ?? process.env,
        fetch: deps.fetch ?? globalThis.fetch, run: deps.run,
      };
      const { account, platform, profile } = ctx;
      log(`${dryRun ? "Simulação " : ""}${template} ${account} ${platform} ${profile.appId} ${profile.version} (${profile.buildNumber}) ${commit ?? ctx.track}`);
      if (template === "build") {
        log(`Configuração de marca V${ctx.configurationVersion}`);
        const push = ctx.messagePush ? "perfil configurado, depende de autorização no servidor" :
          profile.messagePush?.enabled === false ? "desativado no perfil" : "pendente de configuração";
        log(`Mensagens push (${platform}) • ${push}`);
      }
      try {
        (deps.validateNativeProfile ?? validateNativeProfile)({ ...ctx, dryRun: ctx.dryRun || Boolean(ctx.track) });
        if (ctx.track) (deps.validateStoreProfile ?? validateStoreProfile)(ctx);
        if (!dryRun) await (deps.checkTools ?? checkTools)(ctx);
        if (template === "build") await build(ctx, output, deps);
        else await submit(ctx, manifest, deps);
        log(`${platform}: ${dryRun ? "simulação concluída" : "concluído"}`);
      } catch (error) {
        signal.throwIfAborted();
        failures.push(`${platform}: ${error.message}`);
      }
    }
    if (failures.length) throw new Error(failures.join("\n"));
    return 0;
  } finally {
    process.off("SIGINT", stop);
    process.off("SIGTERM", stop);
  }
}
