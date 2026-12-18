import { execFile, execFileSync, spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import path from "node:path";
import tls from "node:tls";
import type { LogLevel, TikTokState } from "../../src/types/zaiq";

/**
 * TikTok-обход без VPN-аккаунтов и ручной настройки.
 *
 * Как работает:
 *  1. Загружает публичные списки бесплатных прокси-конфигураций (VLESS/VMess/Trojan).
 *  2. Параллельно проверяет кандидатов через локальный Xray: выход должен быть не из РФ,
 *     а TikTok — отвечать кодом 200. Первые рабочие серверы попадают в пул.
 *  3. Запускает Xray с балансировщиком (leastPing + observatory) на локальном HTTP-порту.
 *  4. Поднимает локальный PAC-сервер и прописывает AutoConfigURL в настройках Windows:
 *     только домены TikTok идут через локальный прокси, остальной трафик — напрямую.
 *  5. Следит за доступностью и при потере соединения автоматически подбирает новый сервер.
 *
 * Все изменения системного прокси откатываются при выключении и выходе из Zaiq.
 */

const REG_INTERNET_SETTINGS = "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings";
const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/151.0.0.0 Safari/537.36";

const BATCH_SIZE = 80;
const TRACE_CONCURRENCY = 60;
const TIKTOK_PROBE_CONCURRENCY = 16;
// Достаточно одного проверенного сервера, чтобы сразу подключиться;
// остальные рабочие из того же пакета попадут в резервный пул.
const TARGET_POOL = 1;
const DISCOVERY_BUDGET_MS = 42_000;
const HEALTH_INTERVAL_MS = 5_000;
const HEALTH_FAIL_LIMIT = 2;
const CACHE_TTL_MS = 12 * 60 * 60 * 1000;
const MAX_CACHE_NODES = 10;
const MAX_SOURCE_BYTES = 6 * 1024 * 1024;

const TIKTOK_DOMAINS: readonly string[] = [
  "tiktok.com",
  "tiktokv.com",
  "tiktokv.us",
  "tiktokv.eu",
  "tiktokcdn.com",
  "tiktokcdn-us.com",
  "tiktokcdn-eu.com",
  "tiktokcdn-in.com",
  "tiktokrow-cdn.com",
  "tiktokstaticb.com",
  "tiktokapis.com",
  "tiktokvapp.com",
  "tiktokshop.com",
  "tiktokglobalshop.com",
  "tiktokmusic.me",
  "tiktokw.us",
  "tiktokw.eu",
  "tiktokd.net",
  "tiktokd.org",
  "ttwstatic.com",
  "ttlstatic.com",
  "ttlivecdn.com",
  "muscdn.com",
  "musical.ly",
  "tik-tokapi.com",
  "tiktok.ru",
  "byteoversea.com",
  "byteoversea.net",
  "byteintl.com",
  "byteintl.net",
  "byteintlapi.com",
  "byteintlstatic.com",
  "ibytedtos.com",
  "ibyteimg.com",
];

/** Быстрые источники с регулярно проверяемыми конфигурациями — проверяются первыми. */
const PRIMARY_SOURCES: readonly string[] = [
  "https://raw.githubusercontent.com/0xRadikal/Free-v2ray-Configs/main/top100.txt",
  "https://raw.githubusercontent.com/0xRadikal/Free-v2ray-Configs/main/verified/configs.txt",
  "https://raw.githubusercontent.com/igareck/vpn-configs-for-russia/main/BLACK_VLESS_RUS.txt",
  "https://raw.githubusercontent.com/igareck/vpn-configs-for-russia/main/BLACK_VLESS_RUS_mobile.txt",
  "https://raw.githubusercontent.com/MhdiTaheri/V2rayCollector/main/sub/vless",
  "https://raw.githubusercontent.com/MhdiTaheri/V2rayCollector/main/sub/trojan",
  "https://raw.githubusercontent.com/peasoft/NoMoreWalls/master/list_raw.txt",
  "https://raw.githubusercontent.com/ripaojiedian/freenode/main/sub",
  "https://raw.githubusercontent.com/Pawdroid/Free-servers/main/sub",
  "https://raw.githubusercontent.com/freefq/free/master/v2",
];

/** Дополнительные источники — подключаются, если быстрые не дали результата. */
const FALLBACK_SOURCES: readonly string[] = [
  "https://raw.githubusercontent.com/0xRadikal/Free-v2ray-Configs/main/fast/configs.txt",
  "https://raw.githubusercontent.com/igareck/vpn-configs-for-russia/main/BLACK_SS+All_RUS.txt",
  "https://raw.githubusercontent.com/ermaozi/get_subscribe/main/subscribe/v2ray.txt",
  "https://raw.githubusercontent.com/ts-sf/fly/main/v2",
  "https://raw.githubusercontent.com/roosterkid/openproxylist/main/V2RAY_BASE64.txt",
  "https://raw.githubusercontent.com/mahdibland/ShadowsocksAggregator/master/Eternity.txt",
  "https://raw.githubusercontent.com/MhdiTaheri/V2rayCollector/main/sub/vmess",
  "https://raw.githubusercontent.com/ALIILAPRO/v2rayNG-Config/main/sub.txt",
];

/**
 * Встроенные «запасные» Reality-серверы (из публичных списков): проверяются первыми,
 * чтобы первое подключение занимало секунды, а не десятки секунд. Если они мертвы,
 * приложение автоматически переходит к свежим спискам.
 */
const BOOTSTRAP_URIS: readonly string[] = [
  "vless://652c1a22-1b2a-42f0-8b01-16de5ca99da3@82.153.62.170:52014?security=reality&type=tcp&sni=cloudflare.com&fp=chrome&flow=xtls-rprx-vision&sid=d4b7e8c1a9f2b3e5&pbk=JUkCK2CiHZ92Em3r49FEwQ8HXflDOnPXYWnrSmDG22s&encryption=none#bootstrap-de",
  "vless://652c1a22-1b2a-42f0-8b01-16de5ca99da3@82.23.165.25:52014?security=reality&type=tcp&sni=cloudflare.com&fp=random&flow=xtls-rprx-vision&sid=d4b7e8c1a9f2b3e5&pbk=JUkCK2CiHZ92Em3r49FEwQ8HXflDOnPXYWnrSmDG22s#bootstrap-nl",
  "vless://652c1a22-1b2a-42f0-8b01-16de5ca99da3@178.93.91.7:52014?security=reality&type=tcp&sni=cloudflare.com&fp=chrome&flow=xtls-rprx-vision&sid=d4b7e8c1a9f2b3e5&pbk=JUkCK2CiHZ92Em3r49FEwQ8HXflDOnPXYWnrSmDG22s&encryption=none#bootstrap-fr",
  "vless://652c1a22-1b2a-42f0-8b01-16de5ca99da3@87.83.1.25:52014?security=reality&type=tcp&sni=cloudflare.com&fp=chrome&flow=xtls-rprx-vision&sid=d4b7e8c1a9f2b3e5&pbk=JUkCK2CiHZ92Em3r49FEwQ8HXflDOnPXYWnrSmDG22s&encryption=none#bootstrap-gb",
  "vless://652c1a22-1b2a-42f0-8b01-16de5ca99da3@82.153.233.70:52014?&security=reality&flow=xtls-rprx-vision&pbk=JUkCK2CiHZ92Em3r49FEwQ8HXflDOnPXYWnrSmDG22s&sid=d4b7e8c1a9f2b3e5&fp=random&sni=cloudflare.com&type=tcp&headerType=none&host=cloudflare.com&path=%2F#bootstrap-ch",
  "vless://1cb82b51-4949-4f59-93b7-d51052454c9a@4263735de24626gem.garluma.ir:3391?fp=chrome&headerType=none&security=reality&alpn=h2&type=tcp&sid=9791feaccc1ca4d8&encryption=none&pbk=UOa0v_JpSPRPMO6ABMM7tIir-GclotOVfnbI2WqJGVE&spx=%2F&sni=www.hetzner.com#bootstrap-de2",
  "vless://652c1a22-1b2a-42f0-8b01-16de5ca99da3@45.43.192.70:52014?&security=reality&flow=xtls-rprx-vision&pbk=JUkCK2CiHZ92Em3r49FEwQ8HXflDOnPXYWnrSmDG22s&sid=d4b7e8c1a9f2b3e5&fp=random&sni=cloudflare.com&type=tcp&headerType=none&host=cloudflare.com&path=%2F#bootstrap-us1",
  "vless://652c1a22-1b2a-42f0-8b01-16de5ca99da3@176.116.34.16:52014?&security=reality&flow=xtls-rprx-vision&pbk=JUkCK2CiHZ92Em3r49FEwQ8HXflDOnPXYWnrSmDG22s&sid=d4b7e8c1a9f2b3e5&fp=random&sni=cloudflare.com&type=tcp&headerType=none&host=cloudflare.com&path=%2F#bootstrap-us2",
];

const COUNTRY_NAMES: Record<string, string> = {
  DE: "Германия",
  NL: "Нидерланды",
  US: "США",
  GB: "Великобритания",
  PL: "Польша",
  FR: "Франция",
  FI: "Финляндия",
  SE: "Швеция",
  CH: "Швейцария",
  AT: "Австрия",
  IT: "Италия",
  ES: "Испания",
  CA: "Канада",
  JP: "Япония",
  SG: "Сингапур",
  TR: "Турция",
  KZ: "Казахстан",
  UA: "Украина",
  CZ: "Чехия",
  RO: "Румыния",
  LT: "Литва",
  LV: "Латвия",
  EE: "Эстония",
  NO: "Норвегия",
  DK: "Дания",
  BE: "Бельгия",
  IE: "Ирландия",
  PT: "Португалия",
  GR: "Греция",
  BG: "Болгария",
  HU: "Венгрия",
  HK: "Гонконг",
  KR: "Южная Корея",
  IN: "Индия",
  BR: "Бразилия",
  AU: "Австралия",
  IL: "Израиль",
  AE: "ОАЭ",
  MD: "Молдова",
  RS: "Сербия",
  SK: "Словакия",
  SI: "Словения",
  HR: "Хорватия",
  MX: "Мексика",
  AR: "Аргентина",
  CL: "Чили",
  ID: "Индонезия",
  VN: "Вьетнам",
  TH: "Таиланд",
  MY: "Малайзия",
  PH: "Филиппины",
  TW: "Тайвань",
};

type NodeScheme = "vless" | "vmess" | "trojan" | "ss";
type NodeNet = "tcp" | "ws" | "grpc" | "xhttp";
type NodeSecurity = "none" | "tls" | "reality";

interface ParsedNode {
  uri: string;
  scheme: NodeScheme;
  name: string;
  host: string;
  port: number;
  uuid: string;
  password: string;
  method: string;
  net: NodeNet;
  security: NodeSecurity;
  sni: string;
  fingerprint: string;
  publicKey: string;
  shortId: string;
  spiderX: string;
  flow: string;
  wsPath: string;
  wsHost: string;
  grpcService: string;
  alterId: number;
  vmessSecurity: string;
}

interface CachedNode {
  uri: string;
  name: string;
  host: string;
  port: number;
  country: string;
  colo: string;
  ip: string;
  /** Время ответа TikTok через сервер, мс (используется для выбора лучшего). */
  latencyMs: number;
  /** Сетевой пинг до сервера (TCP RTT), мс — показывается в интерфейсе. */
  pingMs?: number;
  seenAt: number;
}

interface PersistedTiktok {
  enabled: boolean;
  appliedPacUrl: string | null;
  previousAutoConfigUrl: string | null;
  nodes: CachedNode[];
}

interface ProxyRequestResult {
  ok: boolean;
  ms: number;
  data: string;
  error: string | null;
}

export interface TikTokBypassOptions {
  projectRoot: string;
  onLog: (level: LogLevel, message: string) => void;
  onState: (state: TikTokState) => void;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function offState(): TikTokState {
  return {
    phase: "off",
    enabled: false,
    country: null,
    countryName: null,
    latencyMs: null,
    poolSize: 0,
    checked: 0,
    error: null,
    updatedAt: new Date().toISOString(),
  };
}

function countryName(code: string): string {
  return COUNTRY_NAMES[code.toUpperCase()] ?? code.toUpperCase();
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function killProcess(proc: ChildProcess | null): void {
  if (proc === null) return;
  try {
    proc.kill();
  } catch {
    // Процесс уже завершён.
  }
}

function decodeBase64Loose(text: string): string {
  try {
    const normalized = text.replace(/-/g, "+").replace(/_/g, "/").replace(/\s+/g, "");
    return Buffer.from(normalized, "base64").toString("utf8");
  } catch {
    return "";
  }
}

function decodeHtmlEntities(text: string): string {
  return text.replace(/&amp;/g, "&").replace(/&#38;/g, "&");
}

function extractUris(text: string): string[] {
  let data = text;
  if (!data.includes("://")) {
    const decoded = decodeBase64Loose(data);
    if (decoded.includes("://")) data = decoded;
  }
  data = decodeHtmlEntities(data);
  const result: string[] = [];
  const re = /(?:vless|vmess|trojan|ss):\/\/[^\s"'<>]+/g;
  let match: RegExpExecArray | null = null;
  while ((match = re.exec(data)) !== null) {
    const uri = match[0];
    if (uri) result.push(uri);
  }
  return result;
}

function asNet(value: string): NodeNet | null {
  const lower = value.trim().toLowerCase();
  if (lower === "tcp" || lower === "ws" || lower === "grpc" || lower === "xhttp") return lower;
  if (lower === "httpupgrade" || lower === "splithttp") return "xhttp";
  return null;
}

function asSecurity(value: string, fallback: NodeSecurity): NodeSecurity | null {
  const lower = value.trim().toLowerCase();
  if (lower === "") return fallback;
  if (lower === "none" || lower === "tls" || lower === "reality") return lower;
  return null;
}

function parseUrlNode(cleaned: string, scheme: "vless" | "trojan"): ParsedNode | null {
  try {
    const url = new URL(cleaned);
    const host = url.hostname;
    const port = Number(url.port || "443");
    if (!host || !Number.isInteger(port) || port <= 0 || port > 65535) return null;
    let username = "";
    try {
      username = decodeURIComponent(url.username);
    } catch {
      username = url.username;
    }
    if (!username) return null;
    const params = Object.fromEntries(url.searchParams.entries());
    const net = asNet(params["type"] ?? params["net"] ?? "tcp");
    if (net === null) return null;
    const security = asSecurity(params["security"] ?? "", scheme === "trojan" ? "tls" : "none");
    if (security === null) return null;
    const publicKey = params["pbk"] ?? "";
    if (security === "reality" && publicKey.length === 0) return null;
    const sni = params["sni"] ?? params["peer"] ?? host;
    const flowRaw = params["flow"] ?? "";
    const flow =
      scheme === "vless" &&
      net === "tcp" &&
      (flowRaw === "xtls-rprx-vision" || flowRaw === "xtls-rprx-vision-udp443")
        ? flowRaw
        : "";
    let name = "";
    try {
      name = decodeURIComponent((url.hash || "").slice(1));
    } catch {
      name = (url.hash || "").slice(1);
    }
    return {
      uri: cleaned,
      scheme,
      name,
      host,
      port,
      uuid: username,
      password: username,
      method: "",
      net,
      security,
      sni,
      fingerprint: params["fp"] && params["fp"].length > 0 ? params["fp"] : "chrome",
      publicKey,
      shortId: params["sid"] ?? "",
      spiderX: params["spx"] ?? "",
      flow,
      wsPath: params["path"] && params["path"].length > 0 ? params["path"] : "/",
      wsHost: params["host"] && params["host"].length > 0 ? params["host"] : host,
      grpcService: params["serviceName"] ?? "",
      alterId: 0,
      vmessSecurity: "auto",
    };
  } catch {
    return null;
  }
}

function parseVmess(cleaned: string): ParsedNode | null {
  const payload = decodeBase64Loose(cleaned.slice("vmess://".length));
  if (!payload) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(payload);
  } catch {
    return null;
  }
  if (!isRecord(parsed)) return null;
  const host = typeof parsed["add"] === "string" ? parsed["add"].trim() : "";
  const port = Number(parsed["port"]);
  const id = typeof parsed["id"] === "string" ? parsed["id"].trim() : "";
  if (!host || !id || !Number.isInteger(port) || port <= 0 || port > 65535) return null;
  const net = asNet(typeof parsed["net"] === "string" ? parsed["net"] : "tcp");
  if (net === null) return null;
  const tlsOn = typeof parsed["tls"] === "string" && parsed["tls"].toLowerCase() === "tls";
  const hostHeader = typeof parsed["host"] === "string" ? parsed["host"] : "";
  const sniRaw = typeof parsed["sni"] === "string" ? parsed["sni"] : "";
  const pathRaw = typeof parsed["path"] === "string" ? parsed["path"] : "";
  const fpRaw = typeof parsed["fp"] === "string" ? parsed["fp"] : "";
  const scyRaw = typeof parsed["scy"] === "string" ? parsed["scy"] : "";
  return {
    uri: cleaned,
    scheme: "vmess",
    name: typeof parsed["ps"] === "string" ? parsed["ps"] : "",
    host,
    port,
    uuid: id,
    password: "",
    method: "",
    net,
    security: tlsOn ? "tls" : "none",
    sni: sniRaw.length > 0 ? sniRaw : hostHeader.length > 0 ? hostHeader : host,
    fingerprint: fpRaw.length > 0 ? fpRaw : "chrome",
    publicKey: "",
    shortId: "",
    spiderX: "",
    flow: "",
    wsPath: pathRaw.length > 0 ? pathRaw : "/",
    wsHost: hostHeader.length > 0 ? hostHeader : host,
    grpcService: pathRaw,
    alterId: Number(parsed["aid"] ?? 0) || 0,
    vmessSecurity: scyRaw.length > 0 ? scyRaw : "auto",
  };
}

function parseSs(cleaned: string): ParsedNode | null {
  const withoutScheme = cleaned.slice("ss://".length);
  const hashIndex = withoutScheme.indexOf("#");
  const namePart = hashIndex >= 0 ? withoutScheme.slice(hashIndex + 1) : "";
  const main = hashIndex >= 0 ? withoutScheme.slice(0, hashIndex) : withoutScheme;
  const queryIndex = main.indexOf("?");
  const body = queryIndex >= 0 ? main.slice(0, queryIndex) : main;
  const atIndex = body.lastIndexOf("@");
  if (atIndex <= 0) return null;
  const userPart = body.slice(0, atIndex);
  const hostPart = body.slice(atIndex + 1);
  const colonIndex = hostPart.lastIndexOf(":");
  if (colonIndex <= 0) return null;
  const host = hostPart.slice(0, colonIndex).replace(/^\[|\]$/g, "");
  const port = Number(hostPart.slice(colonIndex + 1));
  if (!host || !Number.isInteger(port) || port <= 0 || port > 65535) return null;
  let method = "";
  let password = "";
  let decodedUser = userPart;
  try {
    decodedUser = decodeURIComponent(userPart);
  } catch {
    decodedUser = userPart;
  }
  if (decodedUser.includes(":")) {
    const idx = decodedUser.indexOf(":");
    method = decodedUser.slice(0, idx);
    password = decodedUser.slice(idx + 1);
  } else {
    const decoded = decodeBase64Loose(decodedUser);
    const idx = decoded.indexOf(":");
    if (idx <= 0) return null;
    method = decoded.slice(0, idx);
    password = decoded.slice(idx + 1);
  }
  if (!method || !password) return null;
  let name = "";
  try {
    name = decodeURIComponent(namePart);
  } catch {
    name = namePart;
  }
  return {
    uri: cleaned,
    scheme: "ss",
    name,
    host,
    port,
    uuid: "",
    password,
    method,
    net: "tcp",
    security: "none",
    sni: "",
    fingerprint: "",
    publicKey: "",
    shortId: "",
    spiderX: "",
    flow: "",
    wsPath: "/",
    wsHost: host,
    grpcService: "",
    alterId: 0,
    vmessSecurity: "auto",
  };
}

function parseNode(rawUri: string): ParsedNode | null {
  const cleaned = decodeHtmlEntities(rawUri).trim();
  const schemeMatch = /^([a-z0-9+.-]+):\/\//i.exec(cleaned);
  if (schemeMatch === null) return null;
  const scheme = (schemeMatch[1] ?? "").toLowerCase();
  if (scheme === "vless" || scheme === "trojan") return parseUrlNode(cleaned, scheme);
  if (scheme === "vmess") return parseVmess(cleaned);
  if (scheme === "ss") return parseSs(cleaned);
  return null;
}

function nodeKey(node: ParsedNode): string {
  return `${node.host.toLowerCase()}|${String(node.port)}|${node.uuid}|${node.password}`;
}

function buildStreamSettings(node: ParsedNode): Record<string, unknown> | null {
  if (node.scheme === "ss") return { network: "tcp" };
  const stream: Record<string, unknown> = { network: node.net };
  if (node.net === "ws") {
    stream["wsSettings"] = { path: node.wsPath, headers: { Host: node.wsHost } };
  } else if (node.net === "grpc") {
    stream["grpcSettings"] = { serviceName: node.grpcService };
  } else if (node.net === "xhttp") {
    stream["xhttpSettings"] = { path: node.wsPath, host: node.wsHost, mode: "auto" };
  }
  if (node.security === "reality") {
    if (!node.publicKey) return null;
    stream["security"] = "reality";
    stream["realitySettings"] = {
      serverName: node.sni,
      fingerprint: node.fingerprint || "chrome",
      publicKey: node.publicKey,
      shortId: node.shortId,
      spiderX: node.spiderX,
      show: false,
    };
  } else if (node.security === "tls") {
    stream["security"] = "tls";
    stream["tlsSettings"] = {
      serverName: node.sni,
      fingerprint: node.fingerprint || "chrome",
      allowInsecure: false,
    };
  } else {
    stream["security"] = "none";
  }
  return stream;
}

function buildOutbound(node: ParsedNode, tag: string): Record<string, unknown> | null {
  const stream = buildStreamSettings(node);
  if (stream === null) return null;
  if (node.scheme === "vless") {
    const user: Record<string, unknown> = { id: node.uuid, encryption: "none" };
    if (node.flow) user["flow"] = node.flow;
    return {
      tag,
      protocol: "vless",
      settings: { vnext: [{ address: node.host, port: node.port, users: [user] }] },
      streamSettings: stream,
    };
  }
  if (node.scheme === "vmess") {
    return {
      tag,
      protocol: "vmess",
      settings: {
        vnext: [
          {
            address: node.host,
            port: node.port,
            users: [{ id: node.uuid, alterId: node.alterId, security: node.vmessSecurity }],
          },
        ],
      },
      streamSettings: stream,
    };
  }
  if (node.scheme === "trojan") {
    return {
      tag,
      protocol: "trojan",
      settings: { servers: [{ address: node.host, port: node.port, password: node.password }] },
      streamSettings: stream,
    };
  }
  return {
    tag,
    protocol: "shadowsocks",
    settings: {
      servers: [{ address: node.host, port: node.port, method: node.method, password: node.password }],
    },
    streamSettings: { network: "tcp" },
  };
}

function buildProxyConfig(nodes: readonly ParsedNode[], port: number): Record<string, unknown> | null {
  const outbounds: Record<string, unknown>[] = [];
  let index = 0;
  for (const node of nodes) {
    const outbound = buildOutbound(node, `proxy-${String(index)}`);
    if (outbound === null) continue;
    outbounds.push(outbound);
    index += 1;
  }
  if (outbounds.length === 0) return null;
  outbounds.push({ tag: "direct", protocol: "freedom" });
  return {
    log: { loglevel: "warning" },
    inbounds: [
      {
        tag: "http",
        listen: "127.0.0.1",
        port,
        protocol: "http",
        settings: {},
      },
    ],
    outbounds,
    observatory: {
      subjectSelector: ["proxy-"],
      probeUrl: "https://www.cloudflare.com/cdn-cgi/trace",
      probeInterval: "12s",
      enableConcurrency: true,
    },
    routing: {
      balancers: [
        {
          tag: "balancer",
          selector: ["proxy-"],
          strategy: { type: "leastPing" },
        },
      ],
      rules: [{ type: "field", inboundTag: ["http"], balancerTag: "balancer" }],
    },
  };
}

function traceField(text: string, field: string): string {
  const match = new RegExp(`^${field}=(.+)$`, "m").exec(text);
  return match !== null && match[1] !== undefined ? match[1].trim() : "";
}

function parseHttpStatus(data: string): number {
  const match = /^HTTP\/1\.[01] (\d{3})/.exec(data);
  return match !== null && match[1] !== undefined ? Number(match[1]) : 0;
}

function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = address !== null && typeof address === "object" ? address.port : 0;
      server.close(() => {
        if (port > 0) resolve(port);
        else reject(new Error("Не удалось выделить локальный порт"));
      });
    });
  });
}

function waitTcp(port: number, timeoutMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    const startedAt = Date.now();
    const attempt = (): void => {
      const socket = net.connect(port, "127.0.0.1");
      let finished = false;
      socket.once("connect", () => {
        finished = true;
        socket.destroy();
        resolve(true);
      });
      socket.once("error", () => {
        socket.destroy();
        if (finished) return;
        if (Date.now() - startedAt >= timeoutMs) resolve(false);
        else setTimeout(attempt, 60);
      });
    };
    attempt();
  });
}

function httpsGetText(url: string, timeoutMs: number, redirectsLeft = 2): Promise<string> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const fail = (error: Error): void => {
      if (settled) return;
      settled = true;
      reject(error);
    };
    const done = (value: string): void => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    const req = https.get(
      url,
      {
        headers: { "User-Agent": "v2rayN/6.0", Accept: "*/*" },
        timeout: timeoutMs,
      },
      (res) => {
        const status = res.statusCode ?? 0;
        if (
          (status === 301 || status === 302 || status === 303 || status === 307 || status === 308) &&
          typeof res.headers.location === "string" &&
          redirectsLeft > 0
        ) {
          res.resume();
          const nextUrl = new URL(res.headers.location, url).toString();
          httpsGetText(nextUrl, timeoutMs, redirectsLeft - 1).then(done, (error: unknown) =>
            fail(error instanceof Error ? error : new Error(String(error))),
          );
          return;
        }
        if (status < 200 || status >= 300) {
          res.resume();
          fail(new Error(`HTTP ${String(status)}`));
          return;
        }
        let size = 0;
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > MAX_SOURCE_BYTES) {
            req.destroy();
            fail(new Error("Слишком большой ответ источника"));
            return;
          }
          chunks.push(chunk);
        });
        res.on("end", () => {
          done(Buffer.concat(chunks).toString("utf8"));
        });
        res.on("error", (error) => fail(error));
      },
    );
    req.on("timeout", () => {
      req.destroy(new Error("Таймаут загрузки списка серверов"));
    });
    req.on("error", (error) => fail(error));
  });
}

/**
 * HTTPS-запрос через локальный HTTP-прокси (Xray inbound): CONNECT + TLS.
 * Возвращает статус/тело; при waitBody=false завершается сразу после заголовков.
 */
function connectRequest(
  proxyPort: number,
  hostname: string,
  requestPath: string,
  timeoutMs: number,
  userAgent: string,
  waitBody: boolean,
): Promise<ProxyRequestResult> {
  return new Promise((resolve) => {
    const startedAt = Date.now();
    let finished = false;
    let req: http.ClientRequest | null = null;
    let tlsSocket: tls.TLSSocket | null = null;
    let timer: NodeJS.Timeout | null = null;

    const finish = (result: ProxyRequestResult): void => {
      if (finished) return;
      finished = true;
      if (timer !== null) clearTimeout(timer);
      try {
        req?.destroy();
      } catch {
        // Игнорируем ошибки закрытия.
      }
      try {
        tlsSocket?.destroy();
      } catch {
        // Игнорируем ошибки закрытия.
      }
      resolve(result);
    };

    timer = setTimeout(() => {
      finish({ ok: false, ms: Date.now() - startedAt, data: "", error: "timeout" });
    }, timeoutMs);

    req = http.request({
      host: "127.0.0.1",
      port: proxyPort,
      method: "CONNECT",
      path: `${hostname}:443`,
      headers: { Host: `${hostname}:443`, "Proxy-Connection": "keep-alive" },
    });
    req.once("connect", (response, socket) => {
      if (response.statusCode !== 200) {
        socket.destroy();
        finish({ ok: false, ms: Date.now() - startedAt, data: "", error: `CONNECT ${String(response.statusCode)}` });
        return;
      }
      tlsSocket = tls.connect({ socket, servername: hostname, rejectUnauthorized: false }, () => {
        tlsSocket?.write(
          `GET ${requestPath} HTTP/1.1\r\nHost: ${hostname}\r\nUser-Agent: ${userAgent}\r\nAccept: */*\r\nAccept-Language: ru-RU,ru;q=0.9,en;q=0.8\r\nConnection: close\r\n\r\n`,
        );
      });
      let data = "";
      tlsSocket.on("data", (chunk: Buffer) => {
        data += chunk.toString("utf8");
        if (!waitBody) {
          if (data.includes("\r\n\r\n") || data.length >= 512) {
            finish({ ok: true, ms: Date.now() - startedAt, data, error: null });
          }
        } else if (data.length > 65_536) {
          finish({ ok: true, ms: Date.now() - startedAt, data, error: null });
        }
      });
      tlsSocket.on("end", () => {
        finish({ ok: true, ms: Date.now() - startedAt, data, error: null });
      });
      tlsSocket.on("close", () => {
        finish({ ok: true, ms: Date.now() - startedAt, data, error: null });
      });
      tlsSocket.on("error", (error) => {
        finish({ ok: false, ms: Date.now() - startedAt, data, error: error.message });
      });
    });
    req.once("error", (error) => {
      finish({ ok: false, ms: Date.now() - startedAt, data: "", error: error.message });
    });
    req.end();
  });
}

function makePac(port: number | null): string {
  if (port === null) return 'function FindProxyForURL(url, host) { return "DIRECT"; }\n';
  const domains = JSON.stringify(TIKTOK_DOMAINS);
  return [
    `var ZAIQ_TIKTOK_DOMAINS = ${domains};`,
    "function FindProxyForURL(url, host) {",
    "  host = String(host || '').toLowerCase();",
    "  for (var i = 0; i < ZAIQ_TIKTOK_DOMAINS.length; i++) {",
    "    var d = ZAIQ_TIKTOK_DOMAINS[i];",
    "    if (host === d || (host.length > d.length && host.slice(host.length - d.length - 1) === '.' + d)) {",
    `      return "PROXY 127.0.0.1:${String(port)}";`,
    "    }",
    "  }",
    '  return "DIRECT";',
    "}",
    "",
  ].join("\n");
}

function nodePriority(node: ParsedNode): number {
  const name = node.name.toLowerCase();
  const known =
    name.includes("freakconfig") || name.includes("configv2rayng") || name.includes("vmessprotocol");
  if (node.security === "reality" && node.net === "tcp") return known ? 0 : 1;
  if (node.scheme === "vless" || node.scheme === "trojan") {
    if (node.net === "tcp" || node.net === "ws") return known ? 2 : 3;
  }
  if (node.net === "ws" || node.net === "tcp") return 4;
  return 5;
}

/**
 * Порядок проверки: сначала группы Reality/TCP с одинаковыми ключами (это зеркала
 * одного провайдера — если группа живая, рабочие серверы находятся за пару секунд),
 * крупные группы первыми; затем остальные кандидаты по приоритету протокола.
 */
function orderCandidates(candidates: ParsedNode[]): ParsedNode[] {
  const groups = new Map<string, ParsedNode[]>();
  const rest: ParsedNode[] = [];
  for (const node of candidates) {
    if (node.scheme === "vless" && node.security === "reality" && node.net === "tcp" && node.publicKey) {
      const key = `r|${node.publicKey}|${node.shortId}|${node.uuid}`;
      const bucket = groups.get(key);
      if (bucket) bucket.push(node);
      else groups.set(key, [node]);
    } else {
      rest.push(node);
    }
  }
  const ordered: ParsedNode[] = [];
  const grouped = [...groups.values()].sort((a, b) => b.length - a.length);
  for (const group of grouped) {
    shuffle(group);
    ordered.push(...group);
  }
  const buckets = new Map<number, ParsedNode[]>();
  for (const node of rest) {
    const priority = nodePriority(node);
    const bucket = buckets.get(priority);
    if (bucket) bucket.push(node);
    else buckets.set(priority, [node]);
  }
  for (const priority of [0, 1, 2, 3, 4, 5]) {
    const bucket = buckets.get(priority);
    if (bucket === undefined) continue;
    shuffle(bucket);
    ordered.push(...bucket);
  }
  return ordered;
}

function shuffle<T>(items: T[]): void {
  for (let i = items.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const a = items[i];
    const b = items[j];
    if (a !== undefined && b !== undefined) {
      items[i] = b;
      items[j] = a;
    }
  }
}

function isNodeExpired(node: CachedNode): boolean {
  return Date.now() - node.seenAt > CACHE_TTL_MS;
}

function measureTcpRtt(host: string, port: number, timeoutMs: number): Promise<number | null> {
  return new Promise((resolve) => {
    const startedAt = Date.now();
    let settled = false;
    const socket = net.connect(port, host);
    const finish = (value: number | null): void => {
      if (settled) return;
      settled = true;
      try {
        socket.destroy();
      } catch {
        // Сокет уже закрыт.
      }
      resolve(value);
    };
    const timer = setTimeout(() => finish(null), timeoutMs);
    socket.once("connect", () => {
      clearTimeout(timer);
      finish(Date.now() - startedAt);
    });
    socket.once("error", () => {
      clearTimeout(timer);
      finish(null);
    });
  });
}

export class TikTokBypass {
  private readonly xrayPath: string;
  private readonly stateFile: string;
  private readonly runtimeDir: string;
  private readonly onLog: TikTokBypassOptions["onLog"];
  private readonly onState: TikTokBypassOptions["onState"];

  private state: TikTokState = offState();
  private persisted: PersistedTiktok = {
    enabled: false,
    appliedPacUrl: null,
    previousAutoConfigUrl: null,
    nodes: [],
  };

  private generation = 0;
  private cancelled = false;
  private enableTask: Promise<TikTokState> | null = null;
  private reconnecting = false;
  private activeGen = 0;

  private xrayProcess: ChildProcess | null = null;
  private probeProcesses = new Set<ChildProcess>();
  private probeSeq = 0;

  private pacServer: http.Server | null = null;
  private pacPort: number | null = null;
  private httpPort: number | null = null;

  private healthTimer: NodeJS.Timeout | null = null;
  private healthBusy = false;
  private healthFailures = 0;

  constructor(options: TikTokBypassOptions) {
    this.xrayPath = path.join(options.projectRoot, "runtime", "bin", "xray.exe");
    this.stateFile = path.join(options.projectRoot, "core", "tiktok.json");
    this.runtimeDir = path.join(options.projectRoot, "core", "tiktok");
    this.onLog = options.onLog;
    this.onState = options.onState;
  }

  getState(): TikTokState {
    return this.state;
  }

  shouldAutoStart(): boolean {
    return this.persisted.enabled;
  }

  /** Загрузка сохранённого состояния и очистка «зависшего» PAC после аварийного выхода. */
  async init(): Promise<void> {
    try {
      mkdirSync(this.runtimeDir, { recursive: true });
    } catch {
      // Папка уже существует или недоступна — ошибки проявятся при работе.
    }
    this.loadPersisted();
    // Если приложение было завершено аварийно, вернём системный прокси как было.
    if (this.persisted.appliedPacUrl !== null) {
      this.restoreSystemProxySync();
    }
  }

  /** Автозапуск при старте приложения, если обход был включён при прошлом выходе. */
  async startIfEnabled(): Promise<void> {
    if (!this.shouldAutoStart()) return;
    try {
      await this.enable();
    } catch {
      // Причина уже записана в лог и состояние ошибки.
    }
  }

  enable(): Promise<TikTokState> {
    if (this.state.phase === "connected") return Promise.resolve(this.state);
    if (this.enableTask !== null) return this.enableTask;
    this.cancelled = false;
    this.generation += 1;
    const gen = this.generation;
    let task: Promise<TikTokState>;
    task = this.doEnable(gen)
      .catch((error: unknown) => {
        if (this.isCancelled(gen)) return this.state;
        const message = error instanceof Error ? error.message : String(error);
        return this.fail(`Не удалось включить TikTok: ${message}`, gen);
      })
      .finally(() => {
        if (this.enableTask === task) this.enableTask = null;
      });
    this.enableTask = task;
    return task;
  }

  async disable(): Promise<TikTokState> {
    this.cancelled = true;
    this.generation += 1;
    const pending = this.enableTask;
    this.enableTask = null;
    if (pending !== null) {
      try {
        await pending;
      } catch {
        // Прерванный запуск.
      }
    }
    this.stopRuntime();
    this.closePacServer();
    this.restoreSystemProxySync();
    this.persisted.enabled = false;
    this.savePersisted();
    this.updateState({
      phase: "off",
      enabled: false,
      country: null,
      countryName: null,
      latencyMs: null,
      poolSize: 0,
      checked: 0,
      error: null,
    });
    this.onLog("info", "TikTok: обход выключен");
    return this.state;
  }

  /** Синхронная остановка при выходе из приложения (чтобы не оставить чужой PAC в реестре). */
  shutdownSync(): void {
    this.cancelled = true;
    this.generation += 1;
    this.stopRuntime();
    this.closePacServer();
    this.restoreSystemProxySync();
  }

  private isCancelled(gen: number): boolean {
    return this.cancelled || gen !== this.generation;
  }

  private updateState(patch: Partial<TikTokState>): void {
    this.state = {
      ...this.state,
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    this.onState(this.state);
  }

  private async doEnable(gen: number): Promise<TikTokState> {
    this.updateState({
      phase: "starting",
      enabled: true,
      country: null,
      countryName: null,
      latencyMs: null,
      poolSize: 0,
      checked: 0,
      error: null,
    });
    this.persisted.enabled = true;
    this.savePersisted();

    if (!existsSync(this.xrayPath)) {
      return this.fail("Не найден модуль обхода TikTok (runtime/bin/xray.exe).", gen);
    }
    if (this.httpPort === null) {
      this.httpPort = await getFreePort();
    }
    const httpPort = this.httpPort;

    const nodes = await this.discoverNodes(TARGET_POOL, DISCOVERY_BUDGET_MS, gen, (checked, pool) => {
      if (this.isCancelled(gen)) return;
      this.updateState({ checked, poolSize: pool });
    });
    if (this.isCancelled(gen)) return this.state;
    if (nodes.length === 0) {
      return this.fail("Не удалось найти рабочий сервер TikTok. Проверьте интернет и попробуйте ещё раз.", gen);
    }

    this.activeGen = gen;
    const started = await this.startXray(nodes, httpPort, gen);
    if (!started) {
      return this.fail("Не удалось запустить прокси TikTok. Попробуйте ещё раз.", gen);
    }
    const pacStarted = await this.ensurePacServer();
    if (!pacStarted) {
      this.stopRuntime();
      return this.fail("Не удалось запустить локальный PAC-сервер.", gen);
    }
    const applied = this.applySystemProxySync();
    if (!applied) {
      this.stopRuntime();
      this.closePacServer();
      return this.fail("Не удалось изменить системные настройки прокси.", gen);
    }
    if (this.isCancelled(gen)) {
      this.stopRuntime();
      this.closePacServer();
      this.restoreSystemProxySync();
      return this.state;
    }

    this.persisted.nodes = this.mergeCache(nodes);
    this.savePersisted();
    const best = nodes[0];
    if (best === undefined) {
      return this.fail("Не удалось выбрать сервер TikTok.", gen);
    }
    this.updateState({
      phase: "connected",
      enabled: true,
      country: best.country,
      countryName: countryName(best.country),
      latencyMs: best.pingMs ?? Math.max(20, Math.round(best.latencyMs / 4)),
      poolSize: nodes.length,
      error: null,
    });
    this.startHealthLoop(gen);
    this.onLog(
      "info",
      `TikTok: подключено через ${countryName(best.country)} (${best.colo || "?"}), серверов в пуле: ${String(nodes.length)}`,
    );
    return this.state;
  }

  private fail(message: string, gen: number): TikTokState {
    if (this.isCancelled(gen)) return this.state;
    this.stopRuntime();
    this.closePacServer();
    this.restoreSystemProxySync();
    this.persisted.enabled = false;
    this.savePersisted();
    this.updateState({
      phase: "error",
      enabled: false,
      country: null,
      countryName: null,
      latencyMs: null,
      poolSize: 0,
      error: message,
    });
    this.onLog("warn", `TikTok: ${message}`);
    return this.state;
  }

  private mergeCache(nodes: readonly CachedNode[]): CachedNode[] {
    const map = new Map<string, CachedNode>();
    for (const node of nodes) map.set(node.uri, node);
    for (const old of this.persisted.nodes) {
      if (!map.has(old.uri) && !isNodeExpired(old)) map.set(old.uri, old);
    }
    return [...map.values()]
      .sort((a, b) => {
        const freshA = nodes.some((n) => n.uri === a.uri) ? 0 : 1;
        const freshB = nodes.some((n) => n.uri === b.uri) ? 0 : 1;
        if (freshA !== freshB) return freshA - freshB;
        return a.latencyMs - b.latencyMs;
      })
      .slice(0, MAX_CACHE_NODES);
  }

  // -------------------------------------------------------------------------
  // Подбор серверов
  // -------------------------------------------------------------------------

  private async discoverNodes(
    desired: number,
    budgetMs: number,
    gen: number,
    onProgress: (checked: number, pool: number) => void,
  ): Promise<CachedNode[]> {
    const deadline = Date.now() + budgetMs;
    const accepted: CachedNode[] = [];
    const seenKeys = new Set<string>();
    let checked = 0;
    let lastReport = 0;
    let lastPool = 0;

    const report = (force = false): void => {
      const now = Date.now();
      if (!force && accepted.length === lastPool && now - lastReport < 180) return;
      lastReport = now;
      lastPool = accepted.length;
      onProgress(checked, accepted.length);
    };

    const addAccepted = (node: CachedNode): void => {
      if (accepted.some((item) => item.uri === node.uri)) return;
      accepted.push(node);
      this.onLog(
        "info",
        `TikTok: найден сервер ${node.country} (${node.colo || "?"}), ${String(node.latencyMs)} мс`,
      );
    };

    // 1. Сначала быстро проверяем встроенные «запасные» серверы и сохранённый кэш —
    //    одним пакетом, без ожидания загрузки списков.
    const fastNodes: ParsedNode[] = [];
    for (const uri of BOOTSTRAP_URIS) {
      const parsed = parseNode(uri);
      if (parsed === null) continue;
      const key = nodeKey(parsed);
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
      fastNodes.push(parsed);
    }
    for (const cached of this.persisted.nodes.filter((node) => !isNodeExpired(node)).slice(0, 8)) {
      const parsed = parseNode(cached.uri);
      if (parsed === null) continue;
      const key = nodeKey(parsed);
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
      fastNodes.push(parsed);
    }
    if (fastNodes.length > 0) {
      const found = await this.probeBatch(fastNodes, gen, () => {
        checked += 1;
        report();
      });
      for (const item of found) addAccepted(item);
    }
    report(true);
    if (this.isCancelled(gen) || accepted.length >= desired) {
      return this.sortAccepted(accepted);
    }

    // 2. Загружаем свежие списки и проверяем кандидатов пакетами в одном процессе Xray.
    for (const group of [PRIMARY_SOURCES, FALLBACK_SOURCES]) {
      if (this.isCancelled(gen) || accepted.length >= desired || Date.now() >= deadline) break;
      const texts = await Promise.all(
        group.map(async (source) => {
          try {
            return await this.fetchSourceText(source);
          } catch {
            return "";
          }
        }),
      );
      if (this.isCancelled(gen)) break;
      const candidates: ParsedNode[] = [];
      for (const text of texts) {
        if (!text) continue;
        for (const uri of extractUris(text)) {
          const parsed = parseNode(uri);
          if (parsed === null) continue;
          const key = nodeKey(parsed);
          if (seenKeys.has(key)) continue;
          seenKeys.add(key);
          candidates.push(parsed);
        }
      }
      if (candidates.length === 0) continue;
      const ordered = orderCandidates(candidates);
      let cursor = 0;
      while (
        cursor < ordered.length &&
        accepted.length < desired &&
        !this.isCancelled(gen) &&
        Date.now() < deadline
      ) {
        const batch = ordered.slice(cursor, cursor + BATCH_SIZE);
        cursor += batch.length;
        const found = await this.probeBatch(batch, gen, () => {
          checked += 1;
          report();
        });
        for (const item of found) addAccepted(item);
        report(true);
      }
    }

    return this.sortAccepted(accepted);
  }

  private sortAccepted(nodes: CachedNode[]): CachedNode[] {
    const score = (node: CachedNode): number =>
      (node.pingMs ?? Math.max(20, Math.round(node.latencyMs / 4))) + node.latencyMs / 5;
    return [...nodes].sort((a, b) => score(a) - score(b));
  }

  private sourceCandidates(url: string): string[] {
    const urls: string[] = [url];
    const match = /^https:\/\/raw\.githubusercontent\.com\/([^/]+)\/([^/]+)\/([^/]+)\/(.+)$/.exec(url);
    if (match !== null) {
      const owner = match[1];
      const repo = match[2];
      const branch = match[3];
      const rest = match[4];
      if (owner && repo && branch && rest) {
        urls.push(`https://cdn.jsdelivr.net/gh/${owner}/${repo}@${branch}/${rest}`);
      }
    }
    return urls;
  }

  private async fetchSourceText(url: string): Promise<string> {
    let lastError: unknown = null;
    for (const candidate of this.sourceCandidates(url)) {
      try {
        return await httpsGetText(candidate, 9000);
      } catch (error) {
        lastError = error;
      }
    }
    throw lastError instanceof Error ? lastError : new Error("Не удалось загрузить источник");
  }

  /**
   * Проверяет пакет кандидатов в одном процессе Xray: у каждого узла свой
   * локальный HTTP-вход, трафик маршрутизируется на соответствующий выход.
   * Это позволяет проверять ~100 серверов параллельно без запуска 100 процессов.
   */
  private async probeBatch(nodes: readonly ParsedNode[], gen: number, onStep: () => void): Promise<CachedNode[]> {
    if (nodes.length === 0 || this.isCancelled(gen)) return [];
    const entries: { node: ParsedNode; outbound: Record<string, unknown> }[] = [];
    for (const node of nodes) {
      const outbound = buildOutbound(node, `out-${String(entries.length)}`);
      if (outbound !== null) entries.push({ node, outbound });
    }
    if (entries.length === 0) return [];

    const ports = await Promise.all(entries.map(() => getFreePort()));
    const inbounds = ports.map((port, index) => ({
      tag: `in-${String(index)}`,
      listen: "127.0.0.1",
      port,
      protocol: "http",
      settings: {},
    }));
    const outbounds: Record<string, unknown>[] = entries.map((entry) => entry.outbound);
    outbounds.push({ tag: "direct", protocol: "freedom" });
    const rules = entries.map((_, index) => ({
      type: "field",
      inboundTag: [`in-${String(index)}`],
      outboundTag: `out-${String(index)}`,
    }));
    const config: Record<string, unknown> = {
      log: { loglevel: "none" },
      inbounds,
      outbounds,
      routing: { rules },
    };

    const configPath = path.join(this.runtimeDir, `batch-${String(process.pid)}-${String(++this.probeSeq)}.json`);
    try {
      writeFileSync(configPath, JSON.stringify(config), "utf8");
    } catch {
      return [];
    }
    const firstPort = ports[0];
    if (firstPort === undefined) {
      try {
        unlinkSync(configPath);
      } catch {
        // Файл уже удалён.
      }
      return [];
    }

    const proc = spawn(this.xrayPath, ["run", "-c", configPath], { windowsHide: true, stdio: "ignore" });
    this.probeProcesses.add(proc);
    let exited = false;
    proc.once("exit", () => {
      exited = true;
    });
    try {
      const ready = await waitTcp(firstPort, 2200);
      if (!ready || exited || this.isCancelled(gen)) return [];
      await sleep(80);

      interface TraceHit {
        index: number;
        country: string;
        colo: string;
        ip: string;
        traceMs: number;
      }
      const nonRu: TraceHit[] = [];
      let traceCursor = 0;
      const traceWorkers = Array.from({ length: Math.min(TRACE_CONCURRENCY, entries.length) }, async () => {
        while (!this.isCancelled(gen) && !exited) {
          const index = traceCursor;
          traceCursor += 1;
          const entry = entries[index];
          const port = ports[index];
          if (entry === undefined || port === undefined) break;
          const trace = await connectRequest(port, "www.cloudflare.com", "/cdn-cgi/trace", 2800, "curl/8.23.0", true);
          onStep();
          if (!trace.ok) continue;
          const country = traceField(trace.data, "loc");
          if (country.length !== 2 || country === "RU") continue;
          nonRu.push({
            index,
            country,
            colo: traceField(trace.data, "colo"),
            ip: traceField(trace.data, "ip"),
            traceMs: trace.ms,
          });
        }
      });
      await Promise.all(traceWorkers);
      if (this.isCancelled(gen) || nonRu.length === 0) return [];

      const results: CachedNode[] = [];
      let tiktokCursor = 0;
      const ttWorkers = Array.from({ length: Math.min(TIKTOK_PROBE_CONCURRENCY, nonRu.length) }, async () => {
        while (!this.isCancelled(gen) && !exited) {
          const index = tiktokCursor;
          tiktokCursor += 1;
          const hit = nonRu[index];
          if (hit === undefined) break;
          const entry = entries[hit.index];
          const port = ports[hit.index];
          if (entry === undefined || port === undefined) continue;
          const tiktok = await connectRequest(port, "www.tiktok.com", "/explore", 4200, BROWSER_UA, false);
          if (!tiktok.ok) continue;
          const status = parseHttpStatus(tiktok.data);
          if (status < 200 || status >= 400) continue;
          results.push({
            uri: entry.node.uri,
            name: entry.node.name,
            host: entry.node.host,
            port: entry.node.port,
            country: hit.country,
            colo: hit.colo,
            ip: hit.ip,
            latencyMs: Math.round((hit.traceMs + tiktok.ms) / 2),
            seenAt: Date.now(),
          });
        }
      });
      await Promise.all(ttWorkers);
      if (results.length > 0) {
        await Promise.all(
          results.map(async (item) => {
            const rtt = await measureTcpRtt(item.host, item.port, 1500);
            item.pingMs = rtt ?? Math.max(20, Math.round(item.latencyMs / 4));
          }),
        );
      }
      return results;
    } finally {
      this.probeProcesses.delete(proc);
      killProcess(proc);
      try {
        unlinkSync(configPath);
      } catch {
        // Временный файл уже удалён.
      }
    }
  }

  // -------------------------------------------------------------------------
  // Xray: основной процесс с балансировщиком
  // -------------------------------------------------------------------------

  private async startXray(nodes: readonly CachedNode[], port: number, gen: number): Promise<boolean> {
    this.stopXrayProcess();
    const parsed: ParsedNode[] = [];
    for (const node of nodes) {
      const item = parseNode(node.uri);
      if (item !== null) parsed.push(item);
    }
    if (parsed.length === 0) return false;
    const config = buildProxyConfig(parsed, port);
    if (config === null) return false;
    const configPath = path.join(this.runtimeDir, "xray.json");
    try {
      writeFileSync(configPath, JSON.stringify(config, null, 2), "utf8");
    } catch {
      return false;
    }
    const proc = spawn(this.xrayPath, ["run", "-c", configPath], { windowsHide: true, stdio: "ignore" });
    let exited = false;
    proc.once("exit", () => {
      exited = true;
    });
    const ready = await waitTcp(port, 2200);
    if (!ready || exited) {
      killProcess(proc);
      return false;
    }
    const deadline = Date.now() + 9000;
    let healthy = false;
    while (Date.now() < deadline && !this.isCancelled(gen) && !exited) {
      const result = await connectRequest(port, "www.cloudflare.com", "/cdn-cgi/trace", 3000, "curl/8.23.0", true);
      if (result.ok && traceField(result.data, "ip").length > 0) {
        healthy = true;
        break;
      }
      await sleep(350);
    }
    if (!healthy || this.isCancelled(gen)) {
      killProcess(proc);
      return false;
    }
    this.xrayProcess = proc;
    proc.once("exit", () => {
      if (this.xrayProcess !== proc) return;
      this.xrayProcess = null;
      if (this.state.phase === "connected" && !this.isCancelled(this.activeGen)) {
        this.onLog("warn", "TikTok: прокси остановился, переподключение…");
        void this.reconnect(this.activeGen);
      }
    });
    return true;
  }

  private stopXrayProcess(): void {
    if (this.xrayProcess !== null) {
      const proc = this.xrayProcess;
      this.xrayProcess = null;
      killProcess(proc);
    }
  }

  private stopRuntime(): void {
    if (this.healthTimer !== null) {
      clearInterval(this.healthTimer);
      this.healthTimer = null;
    }
    this.healthBusy = false;
    this.healthFailures = 0;
    this.stopXrayProcess();
    for (const proc of this.probeProcesses) killProcess(proc);
    this.probeProcesses.clear();
  }

  // -------------------------------------------------------------------------
  // Мониторинг и автопереподключение
  // -------------------------------------------------------------------------

  private startHealthLoop(gen: number): void {
    if (this.healthTimer !== null) clearInterval(this.healthTimer);
    this.healthFailures = 0;
    this.healthTimer = setInterval(() => {
      void this.runHealthCheck(gen);
    }, HEALTH_INTERVAL_MS);
  }

  private async runHealthCheck(gen: number): Promise<void> {
    if (this.healthBusy || this.isCancelled(gen) || this.state.phase !== "connected") return;
    const port = this.httpPort;
    if (port === null) return;
    this.healthBusy = true;
    try {
      const result = await connectRequest(port, "www.cloudflare.com", "/cdn-cgi/trace", 4500, "curl/8.23.0", true);
      if (this.isCancelled(gen) || this.state.phase !== "connected") return;
      if (result.ok) {
        this.healthFailures = 0;
        return;
      }
      this.healthFailures += 1;
      if (this.healthFailures >= HEALTH_FAIL_LIMIT) {
        this.healthFailures = 0;
        void this.reconnect(gen);
      }
    } finally {
      this.healthBusy = false;
    }
  }

  private async reconnect(gen: number): Promise<void> {
    if (this.reconnecting || this.isCancelled(gen) || this.state.phase !== "connected") return;
    this.reconnecting = true;
    try {
      this.onLog("warn", "TikTok: соединение потеряно, подбираем новый сервер…");
      if (this.healthTimer !== null) {
        clearInterval(this.healthTimer);
        this.healthTimer = null;
      }
      this.stopXrayProcess();
      this.updateState({
        phase: "starting",
        enabled: true,
        country: null,
        countryName: null,
        latencyMs: null,
        poolSize: 0,
        checked: 0,
        error: null,
      });
      const nodes = await this.discoverNodes(TARGET_POOL, DISCOVERY_BUDGET_MS, gen, (checked, pool) => {
        if (this.isCancelled(gen) || this.state.phase !== "starting") return;
        this.updateState({ checked, poolSize: pool });
      });
      if (this.isCancelled(gen)) return;
      if (nodes.length === 0) {
        this.fail("Не удалось восстановить соединение TikTok. Попробуйте ещё раз.", gen);
        return;
      }
      if (this.httpPort === null) this.httpPort = await getFreePort();
      this.activeGen = gen;
      const started = await this.startXray(nodes, this.httpPort, gen);
      if (!started) {
        this.fail("Не удалось перезапустить прокси TikTok. Попробуйте ещё раз.", gen);
        return;
      }
      this.persisted.nodes = this.mergeCache(nodes);
      this.savePersisted();
      const best = nodes[0];
      if (best === undefined) {
        this.fail("Не удалось выбрать сервер TikTok.", gen);
        return;
      }
      this.updateState({
        phase: "connected",
        enabled: true,
        country: best.country,
        countryName: countryName(best.country),
        latencyMs: best.pingMs ?? Math.max(20, Math.round(best.latencyMs / 4)),
        poolSize: nodes.length,
        error: null,
      });
      this.startHealthLoop(gen);
      this.onLog("info", `TikTok: переподключено через ${countryName(best.country)} (${best.colo || "?"})`);
    } finally {
      this.reconnecting = false;
    }
  }

  // -------------------------------------------------------------------------
  // PAC-сервер и системный прокси
  // -------------------------------------------------------------------------

  private async ensurePacServer(): Promise<boolean> {
    if (this.pacServer !== null) return true;
    try {
      const server = http.createServer((req, res) => {
        if (req.url !== undefined && req.url.startsWith("/tiktok.pac")) {
          res.writeHead(200, {
            "Content-Type": "application/x-ns-proxy-autoconfig",
            "Cache-Control": "no-store",
            Connection: "close",
          });
          res.end(makePac(this.httpPort));
        } else {
          res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
          res.end("Not found");
        }
      });
      await new Promise<void>((resolve, reject) => {
        server.once("error", reject);
        server.listen(0, "127.0.0.1", () => resolve());
      });
      const address = server.address();
      const port = address !== null && typeof address === "object" ? address.port : 0;
      if (port <= 0) {
        server.close();
        return false;
      }
      server.unref();
      this.pacServer = server;
      this.pacPort = port;
      return true;
    } catch {
      return false;
    }
  }

  private closePacServer(): void {
    if (this.pacServer !== null) {
      try {
        this.pacServer.close();
      } catch {
        // Сервер уже закрыт.
      }
      this.pacServer = null;
    }
    this.pacPort = null;
  }

  private pacUrl(): string | null {
    if (this.pacPort === null) return null;
    return `http://127.0.0.1:${String(this.pacPort)}/tiktok.pac`;
  }

  private queryAutoConfigUrlSync(): string | null {
    try {
      const output = execFileSync("reg", ["query", REG_INTERNET_SETTINGS, "/v", "AutoConfigURL"], {
        encoding: "utf8",
        windowsHide: true,
        timeout: 4000,
      });
      const match = /AutoConfigURL\s+REG_SZ\s+(.+)/.exec(output);
      return match !== null && match[1] !== undefined ? match[1].trim() : null;
    } catch {
      return null;
    }
  }

  private setAutoConfigUrlSync(value: string | null): void {
    try {
      if (value !== null && value.length > 0) {
        execFileSync("reg", ["add", REG_INTERNET_SETTINGS, "/v", "AutoConfigURL", "/t", "REG_SZ", "/d", value, "/f"], {
          windowsHide: true,
          timeout: 4000,
          stdio: "ignore",
        });
      } else {
        execFileSync("reg", ["delete", REG_INTERNET_SETTINGS, "/v", "AutoConfigURL", "/f"], {
          windowsHide: true,
          timeout: 4000,
          stdio: "ignore",
        });
      }
    } catch {
      // Значение уже отсутствует или реестр недоступен.
    }
  }

  private notifyWinInetSync(): void {
    const script =
      "Add-Type -Namespace ZaiqWinInet -Name Api -MemberDefinition '[DllImport(\"wininet.dll\", SetLastError=true)] public static extern bool InternetSetOption(IntPtr hInternet, int dwOption, IntPtr lpBuffer, int dwBufferLength);'; " +
      "[ZaiqWinInet.Api]::InternetSetOption([IntPtr]::Zero, 39, [IntPtr]::Zero, 0) | Out-Null; " +
      "[ZaiqWinInet.Api]::InternetSetOption([IntPtr]::Zero, 37, [IntPtr]::Zero, 0) | Out-Null";
    try {
      execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script], {
        windowsHide: true,
        timeout: 6000,
        stdio: "ignore",
      });
    } catch {
      // Уведомление WinINet не критично: браузеры читают PAC при следующем запуске.
    }
  }

  private notifyWinInetAsync(): void {
    const script =
      "Add-Type -Namespace ZaiqWinInet -Name Api -MemberDefinition '[DllImport(\"wininet.dll\", SetLastError=true)] public static extern bool InternetSetOption(IntPtr hInternet, int dwOption, IntPtr lpBuffer, int dwBufferLength);'; " +
      "[ZaiqWinInet.Api]::InternetSetOption([IntPtr]::Zero, 39, [IntPtr]::Zero, 0) | Out-Null; " +
      "[ZaiqWinInet.Api]::InternetSetOption([IntPtr]::Zero, 37, [IntPtr]::Zero, 0) | Out-Null";
    execFile(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script],
      { windowsHide: true, timeout: 6000 },
      () => undefined,
    );
  }

  private applySystemProxySync(): boolean {
    const url = this.pacUrl();
    if (url === null) return false;
    try {
      const current = this.queryAutoConfigUrlSync();
      if (current !== url) {
        this.persisted.previousAutoConfigUrl = current;
      }
      execFileSync("reg", ["add", REG_INTERNET_SETTINGS, "/v", "AutoConfigURL", "/t", "REG_SZ", "/d", url, "/f"], {
        windowsHide: true,
        timeout: 4000,
        stdio: "ignore",
      });
      this.persisted.appliedPacUrl = url;
      this.savePersisted();
      this.notifyWinInetAsync();
      return true;
    } catch {
      return false;
    }
  }

  private restoreSystemProxySync(): void {
    const applied = this.persisted.appliedPacUrl;
    if (applied === null) return;
    const current = this.queryAutoConfigUrlSync();
    if (current === applied) {
      this.setAutoConfigUrlSync(this.persisted.previousAutoConfigUrl);
      this.notifyWinInetSync();
    }
    this.persisted.appliedPacUrl = null;
    this.persisted.previousAutoConfigUrl = null;
    this.savePersisted();
  }

  // -------------------------------------------------------------------------
  // Сохранение состояния
  // -------------------------------------------------------------------------

  private loadPersisted(): void {
    try {
      if (!existsSync(this.stateFile)) return;
      const raw: unknown = JSON.parse(readFileSync(this.stateFile, "utf8"));
      if (!isRecord(raw)) return;
      const nodesRaw = raw["nodes"];
      const nodes: CachedNode[] = [];
      if (Array.isArray(nodesRaw)) {
        for (const item of nodesRaw) {
          if (!isRecord(item)) continue;
          const uri = item["uri"];
          const name = item["name"];
          const host = item["host"];
          const port = item["port"];
          const country = item["country"];
          const colo = item["colo"];
          const ip = item["ip"];
          const latencyMs = item["latencyMs"];
          const seenAt = item["seenAt"];
          if (
            typeof uri !== "string" ||
            typeof host !== "string" ||
            typeof port !== "number" ||
            typeof country !== "string" ||
            typeof latencyMs !== "number" ||
            typeof seenAt !== "number"
          ) {
            continue;
          }
          nodes.push({
            uri,
            name: typeof name === "string" ? name : "",
            host,
            port,
            country,
            colo: typeof colo === "string" ? colo : "",
            ip: typeof ip === "string" ? ip : "",
            latencyMs,
            pingMs: typeof item["pingMs"] === "number" ? item["pingMs"] : undefined,
            seenAt,
          });
        }
      }
      this.persisted = {
        enabled: raw["enabled"] === true,
        appliedPacUrl: typeof raw["appliedPacUrl"] === "string" ? raw["appliedPacUrl"] : null,
        previousAutoConfigUrl:
          typeof raw["previousAutoConfigUrl"] === "string" ? raw["previousAutoConfigUrl"] : null,
        nodes,
      };
    } catch {
      this.persisted = { enabled: false, appliedPacUrl: null, previousAutoConfigUrl: null, nodes: [] };
    }
  }

  private savePersisted(): void {
    try {
      mkdirSync(path.dirname(this.stateFile), { recursive: true });
      writeFileSync(this.stateFile, JSON.stringify(this.persisted, null, 2), "utf8");
    } catch {
      // Ошибка записи не должна ломать работу обхода.
    }
  }
}
