import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { prepareBrand, publicUrl } from "../src/distribution/branding.js";
import { checkTools, execute, isolated, resolveCommit, snapshot } from "../src/distribution/workspace.js";
import { prebuild } from "../src/distribution/prebuild.js";
import { proc } from "../src/arch/proc.js";
import { brand, project } from "./helpers/distribution.js";

function prepared(t) {
  const repo = project(t);
  const { deps, data, config, calls } = brand(repo);
  const ctx = {
    source: repo.projectDir, commit: repo.commit, account: data.account, platform: "android",
    profile: data.android, ...deps,
  };
  return { ctx, repo, config, calls };
}

describe("Área temporária de distribuição", () => {
  it("rejeita URLs não públicas ou com credenciais", () => {
    for (const url of ["http://example.invalid", "https://user:pass@example.invalid", "inválido", undefined]) {
      assert.throws(() => publicUrl(url), /HTTPS/);
    }
  });

  it("não consulta a rede sem configuração válida", async (t) => {
    const { ctx, calls } = prepared(t);
    for (const env of [
      { FA_TOKEN: "" },
      { EXPO_PUBLIC_ALDERAAN_TOKEN: "" },
      { EXPO_PUBLIC_API_URL: "https://api.invalid/$nome" },
      { EXPO_PUBLIC_API_URL: "https://api.invalid/\nOUTRA=1" },
      { EXPO_PUBLIC_ALDERAAN_URL: "https://api.invalid/?q=private" },
    ]) await assert.rejects(prepareBrand({ ...ctx, env: { ...ctx.env, ...env } }));
    assert.deepEqual(calls, []);
  });

  it("não permite credenciais aninhadas em dados públicos", async (t) => {
    const { ctx, config } = prepared(t);
    config.theme.screens = [{ apiKey: "private-assets-sentinel" }];
    await assert.rejects(isolated(ctx, prepareBrand), /confidencial/i);
  });

  it("rejeita imagens malformadas e excessivas antes de baixar arquivos", async (t) => {
    const { ctx, calls } = prepared(t);
    for (const invalid of [null, Array(101).fill({})]) {
      await assert.rejects(isolated({
        ...ctx, fetch: (url, opts) => url.endsWith("/images") ? Response.json(invalid) : ctx.fetch(url, opts),
      }, prepareBrand), /imagens/i);
    }
    assert.ok(calls.every(({ target }) => target.host === "alderaan.invalid"));
  });

  it("rejeita a pasta interna do repositório e um commit com link simbólico", async (t) => {
    const { ctx, repo } = prepared(t);
    await assert.rejects(resolveCommit(repo.file("src")), /raiz/);
    fs.symlinkSync(repo.file("account.json"), repo.file("atalho"));
    repo.git("add", "atalho");
    repo.git("commit", "-m", "Incluo atalho");
    const commit = await resolveCommit(repo.projectDir);
    await assert.rejects(isolated({ ...ctx, commit }, snapshot), /link/i);
    assert.equal(fs.readFileSync(repo.file("account.json"), "utf8"), "edição local");
  });

  it("recusa configuração Expo incompatível antes de instalar dependências", async (t) => {
    const { ctx, repo, calls } = prepared(t);
    fs.writeFileSync(repo.file("app.config.ts"), "export default {};");
    repo.git("add", "app.config.ts");
    repo.git("commit", "-m", "Altero a estratégia de versionamento");
    const commit = await resolveCommit(repo.projectDir);
    await assert.rejects(isolated({ ...ctx, commit }, prebuild), /app.config.ts/);
    assert.ok(!calls.some(({ file }) => file === "yarn"));
  });

  it("limpa configurações privadas do Yarn mesmo se a instalação falhar", async (t) => {
    const { ctx } = prepared(t);
    let root;
    ctx.run = async (_, args, { cwd, env }) => {
      assert.ok(args.includes("install"));
      assert.equal(env.FA_TOKEN, ctx.env.FA_TOKEN);
      fs.writeFileSync(path.join(cwd, ".yarnrc.yml"), env.FA_TOKEN);
      throw new Error("instalação interrompida");
    };
    await isolated(ctx, async (job) => {
      root = job.tempDir;
      await assert.rejects(prebuild(job), /interrompida/);
      for (const file of [".npmrc", ".yarnrc.yml"]) {
        assert.equal(fs.existsSync(path.join(job.projectDir, file)), false);
      }
    });
    assert.equal(fs.existsSync(root), false);
  });

  it("propaga cancelamento e não expõe o stderr das ferramentas", async () => {
    const controller = new AbortController();
    controller.abort(new Error("cancelado"));
    await assert.rejects(resolveCommit(process.cwd(), controller.signal), /cancelado/);
    await assert.rejects(execute(process.execPath, ["-e", "console.error('private-sentinel'); process.exit(1)"], {
      cwd: process.cwd(), env: {},
    }), (error) => {
      assert.doesNotMatch(error.message, /private-sentinel/);
      return true;
    });
  });

  it("separa requisitos de build e envio por plataforma sem instalar ferramentas", async (t) => {
    const repo = project(t);
    const env = { PATH: repo.root, MILLBODY_SYSTEM_BIN_PATHS: "", ANDROID_HOME: repo.root };
    t.mock.method(proc, "execFile", (file, args, opts, done) => {
      if (file === "xcode-select") return done(null, repo.root);
      if (file === "java") return done(null, "", 'openjdk version "17.0"');
      return done(new Error("ausente"));
    });
    await assert.rejects(checkTools({ platform: "android", env }), /java/);
    for (const name of ["java", "bundletool", "jarsigner", "tar", "codesign", "plutil", "unzip", "xcodebuild"]) {
      fs.writeFileSync(path.join(repo.root, name), "", { mode: 0o700 });
    }
    await assert.rejects(checkTools({ platform: "android", env }), /corepack/);
    await assert.rejects(checkTools({ platform: "ios", env }), /cocoapods/);
    for (const tool of ["git", "yarn", "pod"]) fs.writeFileSync(path.join(repo.root, tool), "");
    for (const platform of ["android", "ios"]) {
      await checkTools({ platform, env });
      await assert.rejects(checkTools({ platform, env, track: "beta" }), /fastlane/);
    }
    fs.writeFileSync(path.join(repo.root, "fastlane"), "");
    await checkTools({ platform: "android", env, track: "beta" });
    await checkTools({ platform: "ios", env, track: "production" });
  });
});
