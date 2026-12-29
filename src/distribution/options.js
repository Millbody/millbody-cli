import { messagePushProfile } from "./message-push.js";
import fs from "node:fs";
import path from "node:path";
import { configurationProfile } from "./configuration.js";
import { walkUp } from "../arch/detect.js";
import { ACCOUNT_REGEX } from "../git/accountBranch.js";

export const distributionCommands = ["build", "submit", "release"];

const common = ["account", "platform", "profile", "arch", "project", "dry-run"];
const actionFlags = {
  build: ["output"],
  submit: ["manifest", "track"],
  release: ["manifest", "track", "confirm"],
};

export function distributionOptions(args) {
  const action = args._[0];
  const flags = new Set([...common, ...actionFlags[action]]);
  if (args._.length !== 1) throw new Error("Argumento posicional inesperado.");
  for (const key of Object.keys(args)) {
    if (key !== "_" && !flags.has(key.slice(2))) {
      throw new Error(`Opção inválida para ${action}: ${key}`);
    }
  }
  return Object.fromEntries(actionFlags[action].concat("platform", "profile")
    .map((key) => [key, args["--" + key]]));
}

export function distributionProject({ project, arch }) {
  if (arch !== undefined && arch !== "expo") throw new Error("Distribuição disponível somente em Expo.");
  const { dir } = walkUp(path.resolve(project || "."), (root) => {
    const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
    return pkg.dependencies?.expo && pkg.scripts?.millbody &&
      fs.existsSync(path.join(root, "app.config.ts"));
  });
  if (!dir) throw new Error("Use --project com o app Millbody Expo (app.config.ts e script millbody).");
  return dir;
}

export function readProfiles(options) {
  const { account, platform, template, track, projectDir, profile, manifest, confirm, dryRun } = options;
  const build = template === "build";
  if (!account || !ACCOUNT_REGEX.test(account)) throw new Error("Informe --account com uma conta válida.");
  if (!["ios", "android"].includes(platform) && !(build && platform === "all")) {
    throw new Error("Informe --platform ios ou android. all é exclusivo do build.");
  }
  if (!build) {
    const expected = template === "submit" ? "beta" : "production";
    if (track !== expected || !manifest) throw new Error(`Informe --manifest e --track ${expected}.`);
    if (template === "release" && (!dryRun || confirm !== undefined) && confirm !== account) {
      throw new Error("Produção exige --confirm com o código exato da conta.");
    }
  }
  let data;
  try {
    const source = fs.realpathSync(profile);
    const relative = path.relative(fs.realpathSync(projectDir), source);
    if (!relative.startsWith(".." + path.sep)) throw new Error();
    data = JSON.parse(fs.readFileSync(source, "utf8"));
  } catch {
    throw new Error("Use --profile com um JSON válido fora do projeto.");
  }
  if (data?.account !== account) throw new Error("Conta do perfil divergente.");
  const configuration = configurationProfile(data);
  return (platform === "all" ? ["android", "ios"] : [platform]).map((target) => {
    const item = data[target];
    if (!item || typeof item.appId !== "string" ||
      !/^[a-zA-Z][\w-]*(?:\.[a-zA-Z][\w-]*)+$/.test(item.appId) ||
      typeof item.version !== "string" || !/^\d+\.\d+\.\d+$/.test(item.version) ||
      !Number.isSafeInteger(item.buildNumber) || item.buildNumber <= 0 ||
      (target === "android" && item.buildNumber > 2100000000)) {
      throw new Error(`Confira appId, version (x.y.z) e buildNumber no perfil ${target}.`);
    }
    return { ...configuration, ...messagePushProfile(item, target, projectDir, build), platform: target, profile: item, account, track, dryRun: Boolean(dryRun) };
  });
}
