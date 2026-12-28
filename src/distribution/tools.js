import fs from "node:fs";
import path from "node:path";
import { proc } from "../arch/proc.js";

export function required(condition, message) {
  if (!condition) throw new Error(message);
}

export function reference(ctx, field, isFile = true) {
  const name = ctx.profile[field];
  required(typeof name === "string" && /^[A-Z_][A-Z0-9_]*$/.test(name), "Referência inválida: " + field);
  if (ctx.dryRun) return;
  const value = ctx.env[name];
  required(typeof value === "string" && value.length > 0, "Defina " + name);
  if (isFile) {
    required(path.isAbsolute(value) && fs.statSync(value, { throwIfNoEntry: false })?.isFile(),
      "Indique arquivo absoluto existente em " + name);
  }
  return value;
}

function execute(file, args, options) {
  return new Promise((resolve, reject) => {
    const child = proc.spawn(file, args, { ...options, shell: false, stdio: ["ignore", "pipe", "pipe"] });
    const chunks = [];
    let size = 0;
    child.stderr.resume();
    child.stdout.on("data", chunk => {
      size += chunk.length;
      if (size <= 8 * 1024 * 1024) chunks.push(chunk);
    });
    child.on("error", reject);
    child.on("close", code => code === 0 ? resolve(Buffer.concat(chunks).toString()) : reject());
  });
}

export async function tool(ctx, file, args, extra = {}, cwd = ctx.tempDir) {
  const { tempDir, signal } = ctx;
  const names = ["HOME", "PATH", "JAVA_HOME", "ANDROID_HOME", "ANDROID_SDK_ROOT", "DEVELOPER_DIR",
    "USER", "LOGNAME", "NVM_BIN", "RUBY_ROOT", "GEM_HOME", "GEM_PATH"];
  const inherited = Object.fromEntries(names.filter(k => ctx.env[k]).map(k => [k, ctx.env[k]]));
  const env = { ...inherited, LANG: "en_US.UTF-8", TMPDIR: tempDir, CI: "1", ...extra };
  try {
    return await (ctx.run ?? execute)(file, args, { cwd, env, signal });
  } catch {
    signal?.throwIfAborted();
    throw new Error("Falha em " + path.basename(file) + ". Confira instalação, configuração e permissões.");
  }
}
