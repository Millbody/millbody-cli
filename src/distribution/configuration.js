import { required } from "./tools.js";

const record = value => value !== null && typeof value === "object" && !Array.isArray(value);
const string = value => typeof value === "string" && value.length <= 8192;
const text = value => string(value) && Boolean(value.trim());
const name = value => text(value) && value.length <= 128;
const bool = value => typeof value === "boolean";
const field = (value, check) => value == null || check(value);
const names = keys => keys.split(" ");
const colors = names("background body border neutral neutralLighten primary primaryText secondary tertiary text");
const dimensions = names("bannerHeight borderRadius imageLarge imageSmall marginDefault");
const fontSizes = names("h1 h2 h3 h4 small text");
const screens = names("anthropometric courses completions favorites menu records schedule social timer wodList wodListDate wods");
const options = names("bannerCode bannerDimension columnList marginDefault navEnabled programFilter");
const controls = names("bannerHide hideModalPremium");
const extra = { menu: names("chartHide followupHide followupActionHide plansShow"), schedule: ["publicListUsers"] };

function fields(data, keys, check) {
  required(record(data), "Objeto inválido na configuração V2.");
  const result = {};
  for (const key of keys) {
    if (!Object.hasOwn(data, key)) continue;
    required(field(data[key], check), "Tipo de campo inválido na configuração V2.");
    result[key] = data[key];
  }
  return result;
}

function themeOf(theme) {
  const result = fields(theme, ["fontFamily"], string);
  for (const [key, keys, check] of [
    ["colors", colors, string], ["dimensions", dimensions, Number.isFinite], ["fontSize", fontSizes, Number.isFinite],
  ]) {
    if (Object.hasOwn(theme, key)) result[key] = theme[key] === null ? null : fields(theme[key], keys, check);
  }
  return result;
}

function screensOf(data) {
  if (data === null) return null;
  const result = fields(data, screens, record);
  for (const [name, item] of Object.entries(result)) {
    if (item) result[name] = { ...fields(item, options, string), ...fields(item, controls.concat(extra[name] ?? []), bool) };
  }
  return result;
}

function runtimeOf(data) {
  required(record(data) && record(data.theme) && Object.hasOwn(data, "screens") &&
    bool(data.disabledInappPurchase) &&
    (data.navigationTabs === null || (Array.isArray(data.navigationTabs) && data.navigationTabs.length <= 100)) &&
    (data.menuOptions === null || (Array.isArray(data.menuOptions) && data.menuOptions.length <= 256 && data.menuOptions.every(name))), "Runtime V2 inválido.");
  const navigationTabs = data.navigationTabs?.map(tab => {
    required(record(tab) && name(tab.screen) && bool(tab.show), "Aba V2 inválida.");
    return { ...fields(tab, ["screen", "label", "icon"], string), show: tab.show };
  }) ?? null;
  return {
    ...fields(data, ["themeName", "appDescription", "appShortDescription"], string),
    theme: themeOf(data.theme), navigationTabs, screens: screensOf(data.screens),
    menuOptions: data.menuOptions ?? null, disabledInappPurchase: data.disabledInappPurchase,
    premiumModal: data.premiumModal == null ? null : fields(data.premiumModal, ["title", "subtitle", "description"], string),
  };
}

export function configurationProfile(data) {
  const version = Object.hasOwn(data, "configurationVersion") ? data.configurationVersion : 1;
  required(version === 1 || version === 2, "configurationVersion aceita somente 1 ou 2.");
  if (version === 1) return { configurationVersion: 1 };
  required(Array.isArray(data.assetHosts) && data.assetHosts.length && data.assetHosts.every(host =>
    text(host) && /^[a-z0-9.-]+$/i.test(host) && URL.parse("https://" + host)?.hostname === host.toLowerCase()),
  "Informe os hosts HTTPS permitidos em assetHosts no perfil V2.");
  return { configurationVersion: 2, assetHosts: data.assetHosts.map(host => host.toLowerCase()) };
}

export function projectBrand(ctx, data) {
  required(data?.schemaVersion === 2 && text(data.revision) && data.revision.length <= 256 &&
    data.account === ctx.account && record(data.build), "Conta, revisão ou contrato V2 inválido.");
  const { build, revision, account } = data;
  required(text(build.appId) && text(build.appLabel) && Array.isArray(build.assets), "Build V2 incompleto.");
  const identity = { appId: build.appId, appLabel: build.appLabel };
  for (const key of ["ios", "android"]) {
    const value = build[key]?.appId ?? build.appId;
    required(field(build[key], record) && text(value), "Identificador V2 inválido.");
    identity[key] = { appId: value };
  }
  required(identity[ctx.platform].appId === ctx.profile.appId, "appId V2 diverge do perfil.");
  const runtime = runtimeOf(data.runtime);
  const theme = {
    ...runtime.theme,
    navigationTabs: runtime.navigationTabs?.map(tab => ({ ...tab, show: String(tab.show) })) ?? null,
    screens: runtime.screens, screen: { menu: { menuOptions: runtime.menuOptions } },
  };
  const { themeName, appDescription, appShortDescription, disabledInappPurchase, premiumModal } = runtime;
  const config = { ...identity, account, theme, themeName, appDescription, appShortDescription, disabledInappPurchase, premiumModal };
  return { config, images: build.assets, embedded: { schemaVersion: 2, revision, runtime } };
}
