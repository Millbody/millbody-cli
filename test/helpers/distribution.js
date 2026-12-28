import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { makeHermeticEnv } from "./gitRepo.js";

const bin = fileURLToPath(new URL("../../bin/millbody", import.meta.url));
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");
export const read = (file) => JSON.parse(fs.readFileSync(file, "utf8"));
export const write = (file, data) => fs.writeFileSync(file, JSON.stringify(data), { mode: 0o600 });
export const hash = (file) => createHash("sha256").update(fs.readFileSync(file)).digest("hex");

export function project(t) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "millbody-sandbox-distribution-")));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const projectDir = path.join(root, "app com espaços");
  const output = path.join(root, "out");
  const env = makeHermeticEnv(root);
  const git = (...args) => execFileSync("git", args, { cwd: projectDir, env, encoding: "utf8" }).trim();
  const file = (name) => path.join(projectDir, name);
  fs.mkdirSync(projectDir);
  git("init", "-b", "main");
  write(file("package.json"), {
    name: "millbody-app", version: "1.0.0", scripts: { millbody: "bash scripts/millbody.sh" },
    dependencies: { expo: "~58.0.0" },
  });
  write(file("app.json"), { expo: { name: "Millbody" } });
  fs.writeFileSync(file("yarn.lock"), "");
  fs.writeFileSync(file("app.config.ts"), [
    "const buildNumber = Math.floor(Date.now() / 100000);",
    "export default ({config}) => ({",
    "  version: pkg.version,",
    "  ios: {buildNumber: String(buildNumber)}, android: {versionCode: buildNumber}",
    "});",
  ].join("\n"));
  fs.writeFileSync(file(".env.account"), "EXPO_PUBLIC_ACCOUNT=original\n");
  write(file("account.json"), { account: "original" });
  for (const script of ["scripts/millbody.sh", "src/millbody/connect-alderaan.cjs", "src/custom/android/old.keystore"]) {
    fs.mkdirSync(path.dirname(file(script)), { recursive: true });
    fs.writeFileSync(file(script), "");
  }
  git("add", ".");
  git("commit", "-m", "Base isolada");
  const commit = git("rev-parse", "HEAD");
  fs.writeFileSync(file("account.json"), "edição local");
  fs.writeFileSync(file("local.txt"), "arquivo sem rastreamento");
  const execute = (...args) => spawnSync(process.execPath, [bin, ...args], {
    cwd: projectDir, env, encoding: "utf8", timeout: 15000,
  });
  return { root, projectDir, output, commit, env, git, file, execute };
}

export function brand(repo, account = "acme") {
  const { root, projectDir, output } = repo;
  const profile = path.join(root, account + ".json");
  const common = { appId: "com.example." + account, version: "3.5.1", buildNumber: 74 };
  const data = {
    account,
    android: {
      ...common, keystoreEnv: "KEYSTORE_PATH", storePasswordEnv: "STORE_PASS", keyAlias: "signing",
      keyPasswordEnv: "KEY_PASS", certificateSha256: "a".repeat(64), playKeyEnv: "PLAY_PATH",
    },
    ios: { ...common, teamId: "ABCDE12345", scheme: "Example", ascKeyEnv: "ASC_PATH" },
  };
  write(profile, data);
  const build = { template: "build", account, projectDir, platform: "android", output, profile };
  const manifest = (platform = "android") => path.join(output, account, platform, "74", "manifest.json");
  const submit = { template: "submit", track: "beta", account, projectDir, platform: "android", profile, manifest: manifest() };
  const release = { ...submit, template: "release", track: "production", confirm: account };
  const logs = [];
  const calls = [];
  const snapshots = [];
  const verified = [];
  const sent = [];
  const config = {
    account, appId: common.appId, appLabel: account,
    theme: { colors: { primary: "#333333" } },
    android: { key: { storePassword: "private-signing-sentinel" } },
    internal: "private-internal-sentinel",
  };
  const images = ["icon", "splashscreen", "bg-login"].map((code) => ({ code, uri: "https://assets.invalid/" + code + ".png" }));
  const deps = {
    env: {
      ...repo.env, EXPO_PUBLIC_ALDERAAN_URL: "https://alderaan.invalid",
      EXPO_PUBLIC_ALDERAAN_TOKEN: "private-auth-sentinel", EXPO_PUBLIC_API_URL: "https://api.invalid",
      FA_TOKEN: "private-font-sentinel", EXPO_PUBLIC_ACCOUNT: "wrong", EXPO_PUBLIC_EXTRA: "private-extra-sentinel",
    },
    log: (...args) => logs.push(args.join(" ")),
    fetch: async (url, options) => {
      const target = new URL(url);
      calls.push({ target, options });
      if (target.host === "assets.invalid") return new Response(png, { headers: { "Content-Type": "image/png" } });
      if (target.pathname === "/" + account + "/app") return Response.json(config);
      if (target.pathname === "/" + account + "/app/images") return Response.json(images);
      throw new Error("URL inesperada");
    },
    run: async (file, args, options) => {
      calls.push({ file, args, options });
      return "";
    },
    async checkTools() {},
    validateNativeProfile() {},
    validateStoreProfile() {},
    buildNative: async (ctx) => {
      const source = (file) => path.join(ctx.projectDir, file);
      const artifact = source(ctx.platform === "android" ? "signed.aab" : "signed.ipa");
      const snapshot = {
        ctx, account: read(source("account.json")), env: fs.readFileSync(source(".env.account"), "utf8"),
        config: read(source("millbody.json")), app: fs.readFileSync(source("app.config.ts"), "utf8"),
        pkg: read(source("package.json")), local: fs.existsSync(source("local.txt")),
        key: fs.existsSync(source("src/custom/android/old.keystore")),
        image: fs.readFileSync(source("src/assets/images/icon.png")),
      };
      snapshots.push(snapshot);
      fs.writeFileSync(artifact, ctx.account + ":" + ctx.platform);
      return artifact;
    },
    verifyNative: async (ctx) => verified.push(ctx.artifact),
    submitStore: async (ctx) => sent.push(ctx),
  };
  return { build, manifest, submit, release, deps, config, data, common, images, logs, calls, snapshots, verified, sent };
}
