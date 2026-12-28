import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { test } from "node:test";
import { brand, project, read, write } from "./helpers/distribution.js";
import { distribute } from "../src/distribution/pipeline.js";
import { prepareBrand } from "../src/distribution/branding.js";
import { configurationProfile, projectBrand } from "../src/distribution/configuration.js";

const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");
const sha256 = createHash("sha256").update(png).digest("hex");
const selection = { configurationVersion: 2, assetHosts: ["cdn.invalid"] };

function fixture(account) {
  const appId = "org.example." + account;
  return {
    schemaVersion: 2, account, revision: "rev-" + account,
    build: {
      appId, appLabel: "Marca " + account, ios: { appId: appId + ".ios" },
      android: { appId: appId + ".android", key: { keyPassword: "secret-value" } },
      assets: ["icon", "splashscreen"].map(code => ({ code, sha256, uri: "https://cdn.invalid/" + code + "?signed=secret-value" })),
    },
    runtime: {
      themeName: "base", theme: {
        colors: { primary: "#3355ff", token: "secret-value" }, dimensions: { borderRadius: 0, bannerHeight: 0.5 },
        fontSize: { h1: 20 }, fontFamily: null,
      },
      navigationTabs: [{ screen: "menu", show: false }, { screen: "profile", show: true, label: account, icon: "user" }],
      screens: { menu: { chartHide: false }, schedule: { publicListUsers: true }, wods: { columnList: "2" } },
      menuOptions: ["editProfile", "contact"], premiumModal: { title: "Plano", subtitle: null },
      disabledInappPurchase: false, appDescription: "", appShortDescription: "Teste",
    },
  };
}

function fake(ctx, data) {
  const calls = [];
  return {
    ...ctx, ...selection, calls, env: {
      EXPO_PUBLIC_ALDERAAN_TOKEN: "private-token", EXPO_PUBLIC_API_URL: "https://app.invalid", FA_TOKEN: "private-font",
      MILLBODY_ALDERAAN_V2_URL: "https://backend.invalid/api/alderaan/v2/",
    },
    fetch: async (url, options) => {
      calls.push(url);
      assert.equal(options.redirect, "error");
      if (url === "https://backend.invalid/api/alderaan/v2/" + data.account + "/app") {
        assert.equal(options.headers.Authorization, "Bearer private-token");
        return Response.json(data);
      }
      assert.deepEqual(options.headers, {});
      return new Response(png);
    },
  };
}

test("duas marcas em paralelo usam uma revisão por par de plataformas, sem segredos ou consulta V1", async t => {
  const repo = project(t);
  const before = repo.git("status", "--porcelain");
  await Promise.all(["demo", "pilot"].map(async account => {
    const { data, build, deps, snapshots, manifest, logs } = brand(repo, account);
    const rest = fixture(account);
    Object.assign(data, selection);
    for (const target of ["android", "ios"]) data[target].appId = rest.build[target].appId;
    write(build.profile, data);
    const { fetch, env, calls } = fake({}, rest);
    const options = { ...build, platform: "all" };
    const run = { ...deps, fetch, env: { ...deps.env, ...env } };
    await distribute({ ...options, dryRun: true }, run);
    assert.equal(calls.length, 0);
    await distribute(options, run);
    assert.equal(calls.length, 5);
    assert.equal(snapshots.length, 2);
    for (const { ctx, config, account: local } of snapshots) {
      const report = read(manifest(ctx.platform));
      assert.equal(local.account, account);
      assert.equal(report.configuration.revision, rest.revision);
      assert.equal(report.configuration.schemaVersion, 2);
      assert.equal(report.configuration.assets[0].sha256, sha256);
      assert.equal(config.revision, rest.revision);
      assert.equal(config.schemaVersion, 2);
      assert.equal(config[ctx.platform].appId, data[ctx.platform].appId);
      assert.equal(config.runtime.navigationTabs[1].label, account);
      assert.equal(config.theme.dimensions.borderRadius, 0);
      assert.deepEqual(config.theme.screen.menu.menuOptions, rest.runtime.menuOptions);
      assert.deepEqual(config.theme.navigationTabs.map(tab => tab.show), ["false", "true"]);
      assert.deepEqual(config.runtime.navigationTabs.map(tab => tab.show), [false, true]);
      assert.equal(config.theme.screens.wods.columnList, "2");
      assert.equal(config.disabledInappPurchase, false);
      assert.equal(config.appDescription, "");
      assert.doesNotMatch(JSON.stringify([report, config, logs]), /secret-value|private-token|private-font/);
    }
  }));
  assert.equal(repo.git("status", "--porcelain"), before);
});

test("V1 continua padrão, sem aceitar seletores V2 ambíguos", () => {
  assert.deepEqual(configurationProfile({}), { configurationVersion: 1 });
  for (const version of [null, "2", 3, false]) assert.throws(() => configurationProfile({ configurationVersion: version }));
  for (const hosts of [[], ["*.invalid"], ["cdn.invalid/foo"], ["https://cdn.invalid"], null]) {
    assert.throws(() => configurationProfile({ configurationVersion: 2, assetHosts: hosts }));
  }
});

test("preserva ausência, nulo e lista vazia e recusa tipos incompatíveis", () => {
  const rest = fixture("demo");
  const ctx = { account: "demo", platform: "ios", profile: rest.build.ios };
  const apply = runtime => projectBrand(ctx, { ...rest, runtime: { ...rest.runtime, ...runtime } }).embedded.runtime;
  const runtime = apply({ navigationTabs: null, screens: null, menuOptions: null, theme: { colors: null } });
  assert.equal(runtime.screens, null);
  assert.equal(runtime.navigationTabs, null);
  assert.equal(runtime.theme.colors, null);
  assert.deepEqual(apply({ navigationTabs: [] }).navigationTabs, []);
  for (const override of [
    { navigationTabs: [{ screen: "menu", show: "false" }] }, { navigationTabs: undefined },
    { disabledInappPurchase: "true" }, { menuOptions: undefined }, { menuOptions: [false] }, { theme: { dimensions: { imageSmall: "20" } } },
    { theme: {} , screens: { menu: { chartHide: 1 } } }, { screens: { wods: { columnList: 2 } } },
  ]) assert.throws(() => apply(override));
  for (const override of [{ schemaVersion: 3 }, { account: "other" }, { revision: "" }, { build: {} }]) {
    assert.throws(() => projectBrand(ctx, { ...rest, ...override }));
  }
  assert.throws(() => projectBrand({ ...ctx, platform: "android" }, rest), /appId/);
});

test("sem downgrade em caso de falha, marca desativada, origem inválida ou conteúdo alterado", async t => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "millbody-v2-"));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  const data = fixture("demo");
  const ctx = fake({ projectDir: folder, account: data.account, profile: data.build.android, platform: "android" }, data);
  for (const status of [401, 403, 404, 500]) {
    let count = 0;
    const fetch = async () => {
      count++;
      return Response.json({ code: "configuration_v2_disabled" }, { status });
    };
    await assert.rejects(prepareBrand({ ...ctx, fetch }), /Alderaan/);
    assert.equal(count, 1);
  }
  await assert.rejects(prepareBrand({ ...ctx, env: { ...ctx.env, MILLBODY_ALDERAAN_V2_URL: "https://backend.invalid/v1" } }), /v2/);
  for (const uri of ["http://cdn.invalid/image", "https://cdn.invalid.evil/image", "https://cdn.invalid:1234/"]) {
    data.build.assets[0].uri = uri;
    await assert.rejects(prepareBrand(ctx), /HTTPS|Origem/);
  }
  data.build.assets[0].uri = "https://cdn.invalid/icon";
  data.build.assets[0].sha256 = "invalid";
  await assert.rejects(prepareBrand(ctx), /SHA-256/);
  data.build.assets[0].sha256 = "a".repeat(64);
  await assert.rejects(prepareBrand(ctx), /diverge/);
  assert.equal(fs.existsSync(path.join(folder, "src/assets/images/icon.png")), false);
});
