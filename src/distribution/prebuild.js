import { stageMessagePush } from "./message-push.js";
import fs from "node:fs";
import path from "node:path";
import { prepareBrand } from "./branding.js";
import { execute, snapshot } from "./workspace.js";

function applyVersion(ctx) {
  const { projectDir, profile, platform } = ctx;
  const { version, buildNumber, appId, teamId } = profile;
  const configPath = path.join(projectDir, "app.config.ts");
  const config = fs.readFileSync(configPath, "utf8");
  const clock = /const buildNumber\s*=\s*Math\.floor\(Date\.now\(\)\s*\/\s*100000\);/;
  if (!clock.test(config) || !/version:\s*pkg\.version/.test(config)) {
    throw new Error("app.config.ts incompatível com o versionamento de distribuição.");
  }
  fs.writeFileSync(configPath, config.replace(clock, `const buildNumber = ${buildNumber};`));
  const pkgPath = path.join(projectDir, "package.json");
  const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
  fs.writeFileSync(pkgPath, JSON.stringify({ ...pkg, version }));
  const appPath = path.join(projectDir, "app.json");
  const app = JSON.parse(fs.readFileSync(appPath, "utf8"));
  app.expo.version = version;
  if (platform === "ios") {
    app.expo.ios = { ...app.expo.ios, appleTeamId: teamId, bundleIdentifier: appId, buildNumber: String(buildNumber) };
  } else {
    app.expo.android = { ...app.expo.android, package: appId, versionCode: buildNumber };
  }
  stageMessagePush(ctx, app.expo, config);
  fs.writeFileSync(appPath, JSON.stringify(app));
}

export async function prebuild(ctx) {
  await snapshot(ctx);
  const configuration = await prepareBrand(ctx);
  applyVersion(ctx);
  const { env, tempDir, account, projectDir: cwd, signal, run = execute } = ctx;
  const keep = ["PATH", "HOME", "LANG", "LC_ALL", "JAVA_HOME", "ANDROID_HOME", "ANDROID_SDK_ROOT", "DEVELOPER_DIR", "USER"];
  const safe = {
    ...Object.fromEntries(keep.filter((key) => env[key]).map((key) => [key, env[key]])),
    TMPDIR: tempDir, CI: "1", EXPO_NO_TELEMETRY: "1",
    EXPO_PUBLIC_ACCOUNT: account, EXPO_PUBLIC_API_URL: env.EXPO_PUBLIC_API_URL,
    YARN_CACHE_FOLDER: path.join(tempDir, "yarn-cache"),
    npm_config_cache: path.join(tempDir, "npm-cache"),
    GIT_CEILING_DIRECTORIES: tempDir,
  };
  fs.writeFileSync(path.join(cwd, ".npmrc"), [
    "@fortawesome:registry=https://npm.fontawesome.com/",
    "@awesome.me:registry=https://npm.fontawesome.com/",
    "//npm.fontawesome.com/:_authToken=\${FA_TOKEN}",
  ].join("\n"), { mode: 0o600 });
  try {
    await run("yarn", ["install", "--frozen-lockfile", "--non-interactive"], {
      cwd, env: { ...safe, FA_TOKEN: env.FA_TOKEN }, signal,
    });
  } finally {
    for (const file of [".npmrc", ".yarnrc.yml"]) fs.rmSync(path.join(cwd, file), { force: true });
  }
  await run("yarn", ["prebuild", "--clean", "--no-install", "--platform", ctx.platform], { cwd, env: safe, signal });
  if (ctx.platform === "ios") {
    await run("pod", ["install"], { cwd: path.join(cwd, "ios"), env: safe, signal });
  }
  return configuration;
}
