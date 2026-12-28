import { createHash } from "node:crypto";
import { projectBrand } from "./configuration.js";
import { required } from "./tools.js";
import fs from "node:fs";
import path from "node:path";
import { ACCOUNT_REGEX } from "../git/accountBranch.js";

export function publicUrl(value) {
  const url = URL.parse(value);
  if (!url || url.protocol !== "https:" || url.username || url.password) {
    throw new Error("Endereço HTTPS inválido para a configuração da marca.");
  }
  return url;
}

async function request(ctx, url, authorized, bytesLimit) {
  const headers = authorized ? { Authorization: "Bearer " + ctx.env.EXPO_PUBLIC_ALDERAAN_TOKEN } : {};
  try {
    const signal = AbortSignal.any([ctx.signal, AbortSignal.timeout(60000)].filter(Boolean));
    const response = await ctx.fetch(url, { signal, headers, redirect: "error" });
    if (!response.ok) throw new Error();
    let total = 0;
    const chunks = [];
    for await (const chunk of response.body) {
      total += chunk.length;
      if (total > bytesLimit) throw new Error();
      chunks.push(chunk);
    }
    const data = Buffer.concat(chunks);
    return authorized ? JSON.parse(data.toString("utf8")) : data;
  } catch {
    throw new Error(authorized ? "Falha ao consultar o Alderaan. Verifique acesso e resposta." : "Falha no download da imagem.");
  }
}

function selectFields(source, keys) {
  return Object.fromEntries(keys.filter((key) => Object.hasOwn(source, key)).map((key) => [key, source[key]]));
}

function publicConfig({ account, platform, profile }, data, embedded) {
  if (data?.account !== account || typeof data.appLabel !== "string" || !data.appLabel.trim() ||
      (data[platform]?.appId || data.appId) !== profile.appId) {
    throw new Error("A conta ou o appId do Alderaan diverge do perfil.");
  }
  const config = {
    ...embedded,
    ...selectFields(data, ["account", "appId", "appLabel", "themeName", "appDescription", "appShortDescription",
      "disabledInappPurchase", "premiumModal"]),
    versionLabel: profile.version, versionNumber: profile.buildNumber,
    theme: selectFields(data.theme ?? {}, [
      "colors", "dimensions", "fontSize", "fontFamily", "labels", "icons", "order", "navigationTabs", "screen", "screens",
    ]),
    android: selectFields(data.android ?? {}, ["appId"]),
    ios: selectFields(data.ios ?? {}, ["appId"]),
  };
  const encoded = JSON.stringify(config, (key, value) => {
    if (/password|secret|token|credential|privateKey|apiKey|^__proto__$|^constructor$/i.test(key)) {
      throw new Error("Campo confidencial no conteúdo público da marca.");
    }
    return value;
  });
  return encoded;
}

export async function prepareBrand(ctx) {
  const { env, projectDir, account } = ctx;
  if (!env.EXPO_PUBLIC_ALDERAAN_TOKEN || !env.FA_TOKEN) {
    throw new Error("Defina EXPO_PUBLIC_ALDERAAN_TOKEN e FA_TOKEN no ambiente.");
  }
  const v2 = ctx.configurationVersion === 2;
  const base = publicUrl(v2 ? env.MILLBODY_ALDERAAN_V2_URL : env.EXPO_PUBLIC_ALDERAAN_URL);
  if (v2) required(/\/v2\/?$/.test(base.pathname), "Use MILLBODY_ALDERAAN_V2_URL com sufixo /v2.");
  const api = publicUrl(env.EXPO_PUBLIC_API_URL);
  if (base.search || base.hash || api.search || api.hash || /[\r\n$]/.test(env.EXPO_PUBLIC_API_URL)) {
    throw new Error("Use URLs públicas sem parâmetros, fragmentos ou interpolação.");
  }
  const endpoint = base.href.replace(/\/$/, "") + "/" + account + "/app";
  const load = () => request(ctx, endpoint, true, 2_000_000);
  const snapshot = ctx.snapshot ?? {};
  const data = v2 ? await (snapshot.brand ??= load()) : await load();
  const projection = v2 ? projectBrand(ctx, data) : { config: data };
  const config = publicConfig(ctx, projection.config, projection.embedded);
  fs.writeFileSync(path.join(projectDir, "millbody.json"), config);
  fs.writeFileSync(path.join(projectDir, "account.json"), JSON.stringify({ account }));
  fs.writeFileSync(path.join(projectDir, ".env.account"), `EXPO_PUBLIC_ACCOUNT=${account}\n`);
  fs.writeFileSync(path.join(projectDir, ".env"), `EXPO_PUBLIC_API_URL=${env.EXPO_PUBLIC_API_URL}\n`);
  const images = projection.images ?? await request(ctx, endpoint + "/images", true, 500_000);
  if (!Array.isArray(images) || images.length > 100) throw new Error("Lista de imagens inválida.");
  const dir = path.join(projectDir, "src/assets/images");
  fs.mkdirSync(dir, { recursive: true });
  const names = new Set();
  const assets = [];
  for (const entry of images) {
    const code = entry?.code;
    if (typeof code !== "string" || !ACCOUNT_REGEX.test(code) || names.has(code.toLowerCase())) {
      throw new Error("Código de imagem inválido ou duplicado.");
    }
    const url = publicUrl(entry.uri);
    if (v2) {
      required(ctx.assetHosts.includes(url.hostname) && !url.port && !url.hash, "Origem de imagem não autorizada no perfil.");
      required(typeof entry.sha256 === "string" && /^[a-f0-9]{64}$/.test(entry.sha256), "SHA-256 de imagem ausente ou inválido.");
    }
    const image = await request(ctx, url.href, false, 16_000_000);
    if (v2) {
      required(createHash("sha256").update(image).digest("hex") === entry.sha256, "Imagem V2 diverge da revisão publicada.");
      assets.push({ code, sha256: entry.sha256 });
    }
    if (image.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a") throw new Error("Imagem PNG inválida.");
    names.add(code.toLowerCase());
    fs.writeFileSync(path.join(dir, code + ".png"), image, { flag: "wx" });
  }
  if (!["icon", "splashscreen"].every((name) => fs.existsSync(path.join(dir, name + ".png")))) {
    throw new Error("Imagens icon e splashscreen são obrigatórias.");
  }
  if (v2) return { schemaVersion: 2, revision: data.revision, assets };
}
