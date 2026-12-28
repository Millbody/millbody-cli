import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import os from "node:os";
import fs from "node:fs";
import { createHash } from "node:crypto";
import { buildNative, verifyNative, validateNativeProfile } from "../src/distribution/native.js";
import { submitStore, validateStoreProfile } from "../src/distribution/stores.js";
import { tool } from "../src/distribution/tools.js";

function fixture(t, platform = "android") {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "millbody-sandbox-native test-"));
  t.after(() => fs.rmSync(tempDir, { recursive: true, force: true }));
  const file = name => path.join(tempDir, name);
  const profile = {
    appId: "org.example.demo", version: "1.0.1", buildNumber: 36,
    teamId: "ABCD123456", scheme: "Demo App", keyAlias: "demo", certificateSha256: "f".repeat(64),
    keystoreEnv: "SIGN", keyPasswordEnv: "KEY", storePasswordEnv: "PASSWORD", playKeyEnv: "PLAY", ascKeyEnv: "ASC"
  };
  const artifact = file(platform === "android" ? "demo.aab" : "demo.ipa");
  const env = { PATH: process.env.PATH, SIGN: file("key"), PLAY: file("play"), ASC: file("asc"),
    PASSWORD: "private-store", KEY: "private-key", EXPO_PUBLIC_ALDERAAN_TOKEN: "hidden-token" };
  for (const name of [artifact, env.SIGN, env.PLAY, env.ASC]) fs.writeFileSync(name, "fixture");
  const calls = [];
  const run = async (bin, args, options) => {
    calls.push({ bin, args, ...options });
    if (bin === "unzip") fs.mkdirSync(path.join(args.at(-1), "Payload/Demo.app"), { recursive: true });
    if (bin === "bundletool" || bin === "plutil") {
      const key = bin === "plutil" ? args[1] : args.at(-1).split("@")[1];
      return { package: profile.appId, "android:versionCode": "36", "android:versionName": "1.0.1",
        CFBundleIdentifier: profile.appId, CFBundleShortVersionString: "1.0.1", CFBundleVersion: "36" }[key];
    }
    return "";
  };
  const sha256 = createHash("sha256").update("fixture").digest("hex");
  return { tempDir, env, calls, run, profile, platform, artifact, file, projectDir: tempDir, sha256,
    track: "beta", account: "demo" };
}

test("perfis rejeitam argumentos, credenciais ausentes e caminhos relativos", t => {
  const ctx = fixture(t);
  assert.throws(() => validateStoreProfile({ ...ctx, platform: "tv" }));
  assert.throws(() => validateNativeProfile({ ...ctx, env: {} }), /SIGN/);
  assert.throws(() => validateNativeProfile({ ...ctx, env: { SIGN: "relativo" } }), /absoluto/);
  validateNativeProfile({ ...ctx, env: {}, dryRun: true });
  for (const [field, bad] of Object.entries({ keyAlias: "-x", certificateSha256: "3", keyPasswordEnv: "$PASS" })) {
    assert.throws(() => validateNativeProfile({ ...ctx, profile: { ...ctx.profile, [field]: bad } }));
  }
  ctx.platform = "ios";
  for (const field of ["scheme", "teamId"]) {
    assert.throws(() => validateNativeProfile({ ...ctx, profile: { ...ctx.profile, [field]: "" } }));
  }
});

test("Gradle não recebe chaves e jarsigner usa variáveis privadas", async t => {
  const ctx = fixture(t);
  const folder = ctx.file("android/app/build/outputs/bundle/release");
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, "release.aab"), "");
  assert.equal(await buildNative(ctx), ctx.file("signed.aab"));
  const [gradle, signer] = ctx.calls;
  assert.equal(gradle.args.at(-1), ":app:bundleRelease");
  assert.doesNotMatch(JSON.stringify(gradle), /private-|hidden-token/);
  assert.equal(signer.env.MB_KEY_PASS, ctx.env.KEY);
  assert.doesNotMatch(JSON.stringify(signer.args), /private-/);
  await verifyNative(ctx);
  assert.equal(ctx.calls[2].args.at(-1), ctx.profile.certificateSha256);
  ctx.profile.buildNumber++;
  await assert.rejects(verifyNative(ctx), /diverge/);
});

test("iOS exporta o archive da equipe sem upload e exige assinatura e identidade", async t => {
  const ctx = fixture(t, "ios");
  fs.mkdirSync(ctx.file("ios/Demo.xcworkspace"), { recursive: true });
  fs.mkdirSync(ctx.file("export"));
  fs.writeFileSync(ctx.artifact = ctx.file("export/Demo.ipa"), "");
  assert.equal(await buildNative(ctx), ctx.artifact);
  assert.match(fs.readFileSync(ctx.file("ExportOptions.plist"), "utf8"), /<string>export<\/string>/);
  assert.ok(ctx.calls[0].args.includes("DEVELOPMENT_TEAM=" + ctx.profile.teamId));
  await verifyNative(ctx);
  assert.match(ctx.calls.find(c => c.bin === "codesign").args.join(" "), /ABCD123456/);
  assert.doesNotMatch(JSON.stringify(ctx.calls), /private-|hidden-token/);
  ctx.profile.version = "2.0.0";
  await assert.rejects(verifyNative(ctx), /diverge/);
});

for (const platform of ["ios", "android"]) {
  test(platform + " promove o mesmo pacote testado, uma única vez", async t => {
    const ctx = fixture(t, platform);
    const prod = { ...ctx, track: "production" };
    await assert.rejects(submitStore(prod), /recibo/);
    await submitStore({ ...ctx, dryRun: true, env: {} });
    assert.equal(ctx.calls.length, 0);
    await submitStore(ctx);
    await assert.rejects(submitStore(ctx), /existente/);
    const receipt = fs.readFileSync(ctx.artifact + ".beta.json", "utf8");
    assert.doesNotMatch(receipt, /private-|hidden-token/);
    assert.equal(JSON.parse(receipt).sha256, ctx.sha256);
    await assert.rejects(submitStore({ ...prod, account: "other" }), /recibo/);
    await submitStore(prod);
    assert.deepEqual(ctx.calls.filter(c => c.args[0] === "distribute").map(c => c.env.MB_TRACK), ["beta", "production"]);
    assert.equal(ctx.calls.at(-1).env.MB_KEY, platform === "ios" ? ctx.env.ASC : ctx.env.PLAY);
    await assert.rejects(submitStore(prod), /existente/);
  });
}

test("envio incerto preserva o artefato, não expõe chaves e bloqueia reenvio", async t => {
  const ctx = fixture(t);
  ctx.run = async (_, args) => { if (args[0] === "distribute") throw new Error("private-key"); };
  await assert.rejects(submitStore(ctx), e => /pending/.test(e.message) && !/private-key/.test(e.message));
  await assert.rejects(submitStore(ctx), /ambíguo/);
  assert.ok(fs.existsSync(ctx.artifact));
});

test("executor real usa argumentos separados, captura stdout e omite stderr na falha", async t => {
  const ctx = { ...fixture(t), run: undefined };
  assert.equal(await tool(ctx, process.execPath, ["-e", "process.stdout.write('ok')"]), "ok");
  await assert.rejects(tool(ctx, process.execPath, ["-e", "process.exit(3)"]), /Falha/);
  await assert.rejects(tool(ctx, "millbody-nao-existe", []), /Falha/);
});
