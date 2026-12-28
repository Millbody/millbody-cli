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

function publicConfig({ account, platform, profile }, data) {
  if (data?.account !== account || typeof data.appLabel !== "string" || !data.appLabel.trim() ||
      (data[platform]?.appId || data.appId) !== profile.appId) {
    throw new Error("A conta ou o appId do Alderaan diverge do perfil.");
  }
  const config = {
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
  const base = publicUrl(env.EXPO_PUBLIC_ALDERAAN_URL);
  const api = publicUrl(env.EXPO_PUBLIC_API_URL);
  if (base.search || base.hash || api.search || api.hash || /[\r\n$]/.test(env.EXPO_PUBLIC_API_URL)) {
    throw new Error("Use URLs públicas sem parâmetros, fragmentos ou interpolação.");
  }
  const endpoint = base.href.replace(/\/$/, "") + "/" + account + "/app";
  const config = publicConfig(ctx, await request(ctx, endpoint, true, 2_000_000));
  fs.writeFileSync(path.join(projectDir, "millbody.json"), config);
  fs.writeFileSync(path.join(projectDir, "account.json"), JSON.stringify({ account }));
  fs.writeFileSync(path.join(projectDir, ".env.account"), `EXPO_PUBLIC_ACCOUNT=${account}\n`);
  fs.writeFileSync(path.join(projectDir, ".env"), `EXPO_PUBLIC_API_URL=${env.EXPO_PUBLIC_API_URL}\n`);
  const images = await request(ctx, endpoint + "/images", true, 500_000);
  if (!Array.isArray(images) || images.length > 100) throw new Error("Lista de imagens inválida.");
  const dir = path.join(projectDir, "src/assets/images");
  fs.mkdirSync(dir, { recursive: true });
  const names = new Set();
  for (const entry of images) {
    const code = entry?.code;
    if (typeof code !== "string" || !ACCOUNT_REGEX.test(code) || names.has(code.toLowerCase())) {
      throw new Error("Código de imagem inválido ou duplicado.");
    }
    const image = await request(ctx, publicUrl(entry.uri).href, false, 16_000_000);
    if (image.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a") throw new Error("Imagem PNG inválida.");
    names.add(code.toLowerCase());
    fs.writeFileSync(path.join(dir, code + ".png"), image, { flag: "wx" });
  }
  if (!["icon", "splashscreen"].every((name) => fs.existsSync(path.join(dir, name + ".png")))) {
    throw new Error("Imagens icon e splashscreen são obrigatórias.");
  }
}
