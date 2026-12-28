import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { distribute } from "../src/distribution/pipeline.js";
import { brand, hash, project, read, write } from "./helpers/distribution.js";

describe("Distribuição Expo por conta", () => {
  it("isola duas marcas concorrentes, inclusive com checkout sujo, arquivos locais e ambiente conflitante", async (t) => {
    const repo = project(t);
    const before = repo.git("status", "--porcelain");
    const brands = ["acme", "demo"].map((account) => brand(repo, account));
    const codes = await Promise.all(brands.map(({ build, deps }) => distribute(build, deps)));
    assert.deepEqual(codes, [0, 0]);
    assert.notEqual(brands[0].snapshots[0].ctx.tempDir, brands[1].snapshots[0].ctx.tempDir);
    for (const { snapshots, calls, build, manifest, logs, verified, common } of brands) {
      assert.equal(snapshots.length, 1);
      const { ctx, account, env, config, app, pkg, local, key, image } = snapshots[0];
      assert.equal(account.account, build.account);
      assert.ok(env.includes("EXPO_PUBLIC_ACCOUNT=" + build.account));
      assert.equal(config.account, build.account);
      assert.equal(config.appLabel, build.account);
      assert.equal(config.theme.colors.primary, "#333333");
      assert.equal(config.android?.key, undefined);
      assert.equal(key, false);
      assert.equal(local, false);
      assert.equal(image.readUInt32BE(0), 0x89504e47);
      assert.ok(app.includes(common.version) || pkg.version === common.version);
      assert.doesNotMatch(app, /Date\.now/);
      assert.ok(app.includes(String(common.buildNumber)));
      assert.equal(fs.existsSync(ctx.tempDir), false);
      const tools = calls.filter(({ file }) => file);
      assert.ok(tools.some(({ args }) => args.includes("prebuild")));
      for (const { args, options } of tools) {
        assert.notEqual(options.cwd, repo.projectDir);
        assert.notEqual(options.env.TMPDIR, process.env.TMPDIR);
        assert.equal(options.env.EXPO_PUBLIC_ALDERAAN_TOKEN, undefined);
        assert.equal(options.env.EXPO_PUBLIC_EXTRA, undefined);
        if (!args.includes("install")) assert.equal(options.env.FA_TOKEN, undefined);
      }
      for (const { target, options } of calls.filter(({ target }) => target)) {
        const authorization = new Headers(options?.headers).get("authorization");
        assert.equal(authorization, target.host === "assets.invalid" ? null : "Bearer private-auth-sentinel");
      }
      const report = read(manifest());
      const file = path.join(path.dirname(manifest()), report.artifact);
      assert.equal(report.artifact, path.basename(report.artifact));
      assert.equal(report.sha256, hash(file));
      assert.equal(report.account, build.account);
      assert.equal(report.platform, "android");
      assert.equal(report.commit, repo.commit);
      for (const [field, value] of Object.entries(common)) assert.equal(report[field], value);
      assert.equal(verified.length, 1);
      assert.doesNotMatch(JSON.stringify([config, report, logs]), /private-\w+-sentinel/);
    }
    assert.equal(repo.git("status", "--porcelain"), before);
    assert.equal(repo.git("branch", "--show-current"), "main");
    assert.equal(repo.git("rev-parse", "HEAD"), repo.commit);
    assert.equal(fs.readFileSync(repo.file("account.json"), "utf8"), "edição local");
    assert.equal(fs.existsSync(repo.file("millbody.json")), false);
  });

  it("gera as duas plataformas e conserva o pacote original ao repetir um número", async (t) => {
    const { build, deps, manifest, snapshots } = brand(project(t));
    assert.equal(await distribute({ ...build, platform: "all" }, deps), 0);
    assert.equal(snapshots.length, 2);
    assert.notEqual(snapshots[0].ctx.tempDir, snapshots[1].ctx.tempDir);
    assert.equal(path.extname(read(manifest("ios")).artifact), ".ipa");
    assert.equal(path.extname(read(manifest()).artifact), ".aab");
    const before = hash(manifest());
    await assert.rejects(distribute(build, deps));
    assert.equal(hash(manifest()), before);
  });

  it("não libera saída se a verificação nativa falhar e limpa a área temporária", async (t) => {
    const { build, deps, manifest, snapshots } = brand(project(t));
    deps.verifyNative = async () => { throw new Error("assinatura inválida"); };
    await assert.rejects(distribute(build, deps));
    assert.equal(snapshots.length, 1);
    assert.equal(fs.existsSync(snapshots[0].ctx.tempDir), false);
    assert.equal(fs.existsSync(manifest()), false);
  });

  it("conserva o sucesso parcial e permite recompilar só a outra plataforma", async (t) => {
    const { build, deps, manifest } = brand(project(t));
    const native = deps.buildNative;
    let first;
    deps.buildNative = async (ctx) => {
      if (first) throw new Error("segunda plataforma indisponível");
      first = ctx.platform;
      return native(ctx);
    };
    await assert.rejects(distribute({ ...build, platform: "all" }, deps));
    const second = first === "android" ? "ios" : "android";
    assert.equal(read(manifest(first)).platform, first);
    assert.equal(fs.existsSync(manifest(second)), false);
    assert.equal(await distribute({ ...build, platform: second }, { ...deps, buildNative: native }), 0);
    assert.equal(read(manifest(second)).platform, second);
  });

  it("simula build sem ferramentas, rede, credenciais nem mutações", async (t) => {
    const repo = project(t);
    const { build, deps, calls, snapshots, logs } = brand(repo);
    const before = repo.git("status", "--porcelain");
    assert.equal(await distribute({ ...build, platform: "all", dryRun: true }, { ...deps, env: repo.env }), 0);
    assert.equal(fs.existsSync(build.output), false);
    assert.deepEqual(calls, []);
    assert.deepEqual(snapshots, []);
    assert.match(logs.join(" "), /ios/i);
    assert.match(logs.join(" "), /android/i);
    assert.equal(repo.git("status", "--porcelain"), before);
  });

  it("recusa seletores e perfis inválidos antes de chamar ferramentas", async (t) => {
    const { build, data, deps, calls } = brand(project(t));
    for (const change of [
      { account: "../x" }, { account: "outra" }, { account: undefined },
      { profile: undefined }, { profile: build.profile + ".missing" },
      { platform: "tv" }, { platform: undefined },
    ]) {
      await assert.rejects(distribute({ ...build, ...change }, deps), JSON.stringify(change));
    }
    for (const profile of [
      null, {}, { ...data, android: null },
      ...[{ appId: "" }, { appId: "identificador inválido" }, { version: " " }, { buildNumber: -1 },
        { buildNumber: 1.1 }, { buildNumber: "123" }].map((change) => ({ ...data, android: { ...data.android, ...change } })),
    ]) {
      write(build.profile, profile);
      await assert.rejects(distribute(build, deps), JSON.stringify(profile));
    }
    fs.writeFileSync(build.profile, "{");
    await assert.rejects(distribute(build, deps));
    assert.deepEqual(calls, []);
  });

  for (const [label, change] of [
    ["conta divergente", ({ config }) => { config.account = "outra"; }],
    ["identificador divergente", ({ config }) => { config.appId = "com.example.outra"; }],
    ["URL sem TLS", ({ images }) => { images[0].uri = "http://assets.invalid/icon.png"; }],
    ["nome externo", ({ images }) => { images[0].code = "../../../escape"; }],
    ["ícone ausente", ({ images }) => images.shift()],
    ["imagem duplicada", ({ images }) => images.push(images[0])],
    ["erro de rede", ({ deps }) => { deps.fetch = async () => { throw new Error("private-auth-sentinel"); }; }],
    ["resposta HTTP inválida", ({ deps }) => { deps.fetch = async () => new Response("private-auth-sentinel", { status: 403 }); }],
    ["PNG inválido", ({ deps }) => {
      const request = deps.fetch;
      deps.fetch = (url, opts) => new URL(url).host === "assets.invalid" ? new Response("html") : request(url, opts);
    }],
  ]) {
    it("bloqueia " + label + " e não expõe credenciais", async (t) => {
      const fixture = brand(project(t));
      change(fixture);
      const { build, deps, snapshots, manifest, logs } = fixture;
      await assert.rejects(distribute(build, deps), (error) => {
        assert.doesNotMatch(error.message, /private-\w+-sentinel/);
        return true;
      });
      assert.deepEqual(snapshots, []);
      assert.equal(fs.existsSync(manifest()), false);
      assert.doesNotMatch(logs.join(" "), /private-\w+-sentinel/);
    });
  }

  it("reutiliza o pacote verificado sem recompilar e permite retomada após falha de envio", async (t) => {
    const { build, deps, submit, release, manifest, snapshots, verified, sent } = brand(project(t));
    await distribute(build, deps);
    const before = hash(manifest());
    const failed = async () => { throw new Error("falha simulada"); };
    await assert.rejects(distribute(submit, { ...deps, submitStore: failed }));
    assert.equal(hash(manifest()), before);
    assert.equal(await distribute(submit, deps), 0);
    assert.equal(await distribute(release, deps), 0);
    assert.deepEqual(sent.map(({ track }) => track), ["beta", "production"]);
    assert.ok(sent.every(({ artifact }) => hash(artifact) === read(manifest()).sha256));
    assert.equal(verified.length, 4);
    assert.equal(snapshots.length, 1);
  });

  it("impede troca de manifesto, conta ou arquivo antes de acionar verificação ou transporte", async (t) => {
    const { build, deps, submit, release, manifest, verified, sent } = brand(project(t));
    await distribute(build, deps);
    const report = read(manifest());
    for (const options of [
      { ...submit, track: "production" }, { ...release, track: "beta" },
      { ...release, confirm: undefined }, { ...release, confirm: "outra" },
      { ...submit, manifest: undefined }, { ...submit, platform: "all" },
    ]) await assert.rejects(distribute(options, deps));
    for (const change of [
      { account: "outra" }, { platform: "ios" }, { appId: "com.example.outra" },
      { version: "1.3.0" }, { buildNumber: 75 }, { artifact: "../falso.aab" }, { sha256: "0".repeat(64) },
    ]) {
      write(manifest(), { ...report, ...change });
      await assert.rejects(distribute(submit, deps));
    }
    write(manifest(), report);
    const artifact = path.join(path.dirname(manifest()), report.artifact);
    fs.appendFileSync(artifact, "alterado");
    await assert.rejects(distribute(submit, deps));
    fs.unlinkSync(artifact);
    await assert.rejects(distribute(submit, deps));
    assert.deepEqual(sent, []);
    assert.equal(verified.length, 1);
  });
});
