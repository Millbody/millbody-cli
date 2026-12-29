import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { required } from "./tools.js";

function identity({ account, platform, profile }) {
  const { appId, version, buildNumber } = profile;
  return { account, platform, appId, version, buildNumber };
}

function filename(ctx) {
  const { account, platform, version, buildNumber } = identity(ctx);
  const suffix = platform === "ios" ? "ipa" : "aab";
  return `${account}-${version}-${buildNumber}.${suffix}`;
}

async function digest(file) {
  const hash = createHash("sha256");
  for await (const bytes of fs.createReadStream(file)) hash.update(bytes);
  return hash.digest("hex");
}

export function destination(ctx, output) {
  const base = path.resolve(output || path.join(os.homedir(), ".millbody", "builds"));
  let existing = base;
  while (!fs.existsSync(existing)) existing = path.dirname(existing);
  const resolved = path.resolve(fs.realpathSync(existing), path.relative(existing, base));
  const source = fs.realpathSync(ctx.source);
  const directory = path.join(resolved, ctx.account, ctx.platform, String(ctx.profile.buildNumber));
  required(!directory.startsWith(source + path.sep), "Escolha --output fora do projeto.");
  existing = resolved;
  for (const part of [ctx.account, ctx.platform]) {
    const entry = path.join(existing, part);
    required(!fs.lstatSync(entry, { throwIfNoEntry: false })?.isSymbolicLink(), "Link na saída inválido.");
    existing = entry;
  }
  required(!fs.existsSync(directory), "Build já existente. Reserve outro número ou reutilize o manifesto.");
  return directory;
}

export async function saveBuild(ctx, directory) {
  const file = filename(ctx);
  const target = path.join(directory, file);
  const manifest = path.join(directory, "manifest.json");
  const sha256 = await digest(ctx.artifact);
  fs.mkdirSync(path.dirname(directory), { recursive: true, mode: 0o700 });
  fs.mkdirSync(directory, { mode: 0o700 });
  try {
    fs.copyFileSync(ctx.artifact, target, fs.constants.COPYFILE_EXCL);
    required(await digest(target) === sha256, "Pacote modificado durante a cópia.");
    const report = { ...identity(ctx), pushDestination: ctx.pushDestination, commit: ctx.commit, artifact: file, sha256, configuration: ctx.configuration };
    fs.writeFileSync(manifest, JSON.stringify(report, null, 2) + "\n", { flag: "wx", mode: 0o600 });
    return manifest;
  } catch (error) {
    fs.rmSync(directory, { recursive: true, force: true });
    throw error;
  }
}

export async function readBuild(ctx, file) {
  let data;
  try {
    data = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    throw new Error("Manifesto ausente ou inválido.");
  }
  required(data?.pushDestination === ctx.pushDestination && Object.entries(identity(ctx)).every(([key, value]) => data?.[key] === value) &&
    /^[a-f0-9]{40}(?:[a-f0-9]{24})?$/.test(data.commit) && data.artifact === filename(ctx),
    "Manifesto incompatível com a conta, plataforma ou versão.");
  const root = path.dirname(fs.realpathSync(file));
  required(path.relative(fs.realpathSync(ctx.source), root).startsWith(".." + path.sep) ||
    path.relative(fs.realpathSync(ctx.source), root) === "..", "Use um manifesto fora do projeto.");
  const artifact = path.join(root, data.artifact);
  required(fs.lstatSync(artifact, { throwIfNoEntry: false })?.isFile() && await digest(artifact) === data.sha256,
    "Arquivo ausente ou SHA-256 divergente do manifesto.");
  return { artifact, sha256: data.sha256, commit: data.commit };
}
