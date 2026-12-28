import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { cli, parseArgumentsIntoOptions } from "../src/cli.js";
import { distributionProject, readProfiles } from "../src/distribution/options.js";
import { makeExpoHandlers } from "../src/arch/expoCommands.js";
import { findCommand, renderCommandHelp } from "../src/help.js";
import { brand, project, write } from "./helpers/distribution.js";

const argv = (...args) => ["node", "bin/millbody", ...args];

describe("CLI de distribuição Expo", () => {
  for (const action of ["build", "submit", "release"]) {
    it("registra " + action + " em Expo e documenta as opções específicas", () => {
      assert.deepEqual(findCommand(action).archs, ["expo"]);
      assert.equal(typeof makeExpoHandlers()[action], "function");
      const text = renderCommandHelp(action);
      for (const flag of ["--account", "--platform", "--profile", "--dry-run"]) assert.ok(text.includes(flag));
      assert.ok(text.includes(action === "build" ? "--output" : "--manifest"));
      if (action === "release") assert.ok(text.includes("--confirm"));
    });
  }

  it("preserva seletores e caminhos com espaços", () => {
    const args = parseArgumentsIntoOptions(argv(
      "release", "--arch", "expo", "-p", "./app teste", "-a", "demo", "--platform=ios",
      "--profile", "../perfis privados/demo.json", "--manifest", "./build/manifest.json",
      "-t", "production", "--confirm", "demo",
    ));
    assert.equal(args.arch, "expo");
    assert.equal(args.project, "./app teste");
    assert.equal(args.profile, "../perfis privados/demo.json");
    assert.equal(args.account, "demo");
    assert.equal(args.platform, "ios");
    assert.equal(args.manifest, "./build/manifest.json");
    assert.equal(args.track, "production");
    assert.equal(args.confirm, "demo");
  });

  for (const args of [
    ["build", "--account", "demo", "-a", "outra"],
    ["build", "--platform=ios", "--platform", "android"],
    ["release", "--track", "beta", "-t", "production"],
    ["submit", "--manifest", "a.json", "--manifest=b.json"],
    ["release", "--confirm", "demo", "--confirm", "outra"],
    ["build", "--all"], ["build", "--track", "prod"], ["submit", "--output", "out"],
    ["release", "--yes"], ["submit", "--confirm", "demo"], ["build", "outra"],
    ["create", "--profile", "demo.json"], ["start", "--platform", "all"],
  ]) {
    it("recusa " + args.join(" "), () => {
      assert.throws(() => parseArgumentsIntoOptions(argv(...args)), /opção|argumento/i);
    });
  }

  it("resolve subdiretório em clone limpo apenas para distribuição, sem trocar o diretório ativo", async (t) => {
    const repo = project(t);
    const current = process.cwd();
    const folder = repo.file("src");
    assert.equal(distributionProject({ project: folder }), repo.projectDir);
    assert.throws(() => distributionProject({ project: folder, arch: "legacy" }), /Expo/);
    assert.throws(() => distributionProject({ project: repo.root }), /project/);
    const received = [];
    const previous = process.exitCode;
    t.after(() => { process.exitCode = previous; });
    await cli(argv("build", "--project", folder, "--output", "destino"), {}, {
      expoHandlers: { build: (options) => { received.push(options); return 0; } },
    });
    assert.equal(process.cwd(), current);
    assert.equal(received[0].projectDir, repo.projectDir);
    assert.equal(received[0].output, "destino");
  });

  it("exige um perfil externo mesmo se um link simbólico apontar para o checkout", (t) => {
    const repo = project(t);
    const { build, data } = brand(repo);
    const inner = repo.file("perfil.json");
    const outer = path.join(repo.root, "atalho.json");
    write(inner, data);
    fs.symlinkSync(inner, outer);
    for (const profile of [inner, outer]) assert.throws(() => readProfiles({ ...build, profile }), /profile/);
    data.android.buildNumber = 2100000001;
    write(build.profile, data);
    assert.throws(() => readProfiles(build), /buildNumber/);
    const ios = readProfiles({ ...build, platform: "ios" });
    assert.equal(ios[0].profile.teamId, data.ios.teamId);
  });

  it("permite simular produção sem confirmação, mas rejeita código divergente", (t) => {
    const { release } = brand(project(t));
    const simulate = { ...release, dryRun: true, confirm: undefined };
    assert.equal(readProfiles(simulate)[0].dryRun, true);
    assert.throws(() => readProfiles({ ...simulate, confirm: "outra" }), /confirm/);
  });

  it("executa o binário em clone sem millbody.json, sem chaves e sem tocar no projeto", (t) => {
    const repo = project(t);
    const { build } = brand(repo);
    const before = repo.git("status", "--porcelain");
    const result = repo.execute("build", "--profile", build.profile, "--account", build.account,
      "--platform", "all", "--dry-run", "--output", build.output);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /android/i);
    assert.match(result.stdout, /ios/i);
    assert.equal(repo.git("status", "--porcelain"), before);
    assert.equal(fs.existsSync(repo.file("millbody.json")), false);
    assert.equal(fs.existsSync(build.output), false);
  });
});
