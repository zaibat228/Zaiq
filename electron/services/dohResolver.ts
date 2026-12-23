import dns from "node:dns/promises";
import https from "node:https";
import net from "node:net";
import type { LookupFunction } from "node:net";

const DOH_HOST = "cloudflare-dns.com";
const DOH_SERVER_IP = "1.1.1.1";
const CACHE_TTL_MS = 5 * 60 * 1000;
const MAX_RESPONSE_BYTES = 64 * 1024;

/** Публичные резолверы Яндекса (UDP): отдают рабочие для РФ адреса Meta/WhatsApp. */
const YANDEX_UDP_SERVERS = ["77.88.8.8", "77.88.8.1", "77.88.8.7"] as const;

/**
 * Домены Meta/WhatsApp: Cloudflare DoH и системный DNS в РФ часто возвращают
 * недоступные 157.240.x / 31.13.x, поэтому для них приоритет у Яндекса.
 */
const YANDEX_PREFERRED_ROOTS = [
  "whatsapp.com",
  "whatsapp.net",
  "wa.me",
  "facebook.com",
  "facebook.net",
  "fbcdn.net",
  "meta.com",
  "instagram.com",
  "cdninstagram.com",
  "threads.com",
  "threads.net",
] as const;

/** Префиксы сетей Meta, которые в РФ обычно не отвечают — уводим в конец списка. */
const SUSPECT_META_PREFIXES = ["157.240.", "31.13."] as const;

interface CacheEntry {
  at: number;
  addresses: string[];
}

const dohCache = new Map<string, CacheEntry>();

export function isIpLiteral(hostname: string): boolean {
  return net.isIP(hostname) !== 0;
}

/** Адреса, которые система отдаёт при DNS-подмене (loopback/unspecified). */
export function isPoisonedAddress(address: string): boolean {
  return (
    address === "0.0.0.0" ||
    address === "::" ||
    address === "::1" ||
    address.startsWith("127.") ||
    address.startsWith("::ffff:127.")
  );
}

/** Домен относится к Meta/WhatsApp (для них используется Яндекс-резолвер). */
export function isMetaDomain(hostname: string): boolean {
  const clean = hostname.trim().toLowerCase().replace(/\.$/, "");
  return YANDEX_PREFERRED_ROOTS.some(
    (root) => clean === root || clean.endsWith(`.${root}`),
  );
}

/** Адрес из подсетей Meta, которые обычно не отвечают из РФ. */
export function isSuspectMetaAddress(address: string): boolean {
  return SUSPECT_META_PREFIXES.some((prefix) => address.startsWith(prefix));
}

/** Lookup-функция для https.request, подставляющая заранее найденный IP. */
export function createFixedLookup(address: string, family: 4 | 6 = 4): LookupFunction {
  return (_hostname, options, callback) => {
    if (options.all) callback(null, [{ address, family }]);
    else callback(null, address, family);
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseDohAnswers(raw: string): string[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!isRecord(parsed) || !Array.isArray(parsed["Answer"])) return [];
  const addresses: string[] = [];
  for (const item of parsed["Answer"]) {
    if (!isRecord(item)) continue;
    if (item["type"] !== 1) continue;
    const data = item["data"];
    if (typeof data === "string" && net.isIPv4(data) && !addresses.includes(data)) {
      addresses.push(data);
    }
  }
  return addresses;
}

function queryDohOnce(hostname: string, pinCloudflare: boolean, timeoutMs: number): Promise<string[]> {
  return new Promise((resolve, reject) => {
    const path = `/dns-query?name=${encodeURIComponent(hostname)}&type=A`;
    const request = https.request(
      {
        host: DOH_HOST,
        servername: DOH_HOST,
        path,
        method: "GET",
        headers: { accept: "application/dns-json" },
        timeout: timeoutMs,
        ...(pinCloudflare ? { lookup: createFixedLookup(DOH_SERVER_IP, 4) } : {}),
      },
      (response) => {
        if ((response.statusCode ?? 0) !== 200) {
          response.resume();
          reject(new Error(`DoH HTTP ${response.statusCode ?? 0}`));
          return;
        }
        let body = "";
        response.setEncoding("utf8");
        response.on("data", (chunk: string) => {
          body += chunk;
          if (body.length > MAX_RESPONSE_BYTES) {
            request.destroy(new Error("DoH ответ слишком большой"));
          }
        });
        response.on("end", () => {
          resolve(parseDohAnswers(body));
        });
        response.on("error", reject);
      },
    );
    request.on("timeout", () => {
      request.destroy(new Error("DoH таймаут"));
    });
    request.on("error", reject);
    request.end();
  });
}

/** Один UDP-запрос A-записи через Resolver с жёстким таймаутом. */
function queryUdpOnce(server: string, hostname: string, timeoutMs: number): Promise<string[]> {
  return new Promise((resolve) => {
    const resolver = new dns.Resolver();
    resolver.setServers([server]);
    let settled = false;
    const finish = (addresses: string[]): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(addresses);
    };
    const timer = setTimeout(() => {
      try {
        resolver.cancel();
      } catch {
        // Резолвер уже завершился.
      }
      finish([]);
    }, timeoutMs);
    timer.unref();
    resolver
      .resolve4(hostname)
      .then((addresses) => finish(addresses.filter((address) => net.isIPv4(address))))
      .catch(() => finish([]));
  });
}

/** Собирает A-записи со всех резолверов Яндекса параллельно. */
async function resolveViaYandex(hostname: string, timeoutMs: number): Promise<string[]> {
  const batches = await Promise.all(
    YANDEX_UDP_SERVERS.map((server) => queryUdpOnce(server, hostname, timeoutMs)),
  );
  const unique: string[] = [];
  for (const batch of batches) {
    for (const address of batch) {
      if (!unique.includes(address)) unique.push(address);
    }
  }
  // Рабочие 57.144.x.x — в начало, подсетки 157.240.x/31.13.x — в конец.
  if (isMetaDomain(hostname)) {
    unique.sort((a, b) => Number(isSuspectMetaAddress(a)) - Number(isSuspectMetaAddress(b)));
  }
  return unique;
}

/**
 * Резолвит A-записи домена через Cloudflare DoH (с закреплением на 1.1.1.1,
 * чтобы обойти подмену системного DNS). Для доменов Meta/WhatsApp сначала
 * используется Яндекс DNS (UDP), потому что Cloudflare отдаёт недоступные IP.
 */
export async function resolveViaDoh(hostname: string, timeoutMs = 2500): Promise<string[]> {
  const clean = hostname.trim().toLowerCase().replace(/\.$/, "");
  if (clean.length === 0 || isIpLiteral(clean)) return [];
  if (!/^[a-z0-9.-]+$/.test(clean)) return [];

  const cached = dohCache.get(clean);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) return [...cached.addresses];

  let addresses: string[] = [];
  const meta = isMetaDomain(clean);

  if (meta) {
    addresses = await resolveViaYandex(clean, timeoutMs).catch(() => []);
  }

  if (addresses.length === 0) {
    try {
      addresses = await queryDohOnce(clean, true, timeoutMs);
    } catch {
      try {
        addresses = await queryDohOnce(clean, false, timeoutMs);
      } catch {
        addresses = [];
      }
    }
  }

  if (addresses.length === 0 && !meta) {
    addresses = await resolveViaYandex(clean, timeoutMs).catch(() => []);
  }

  if (meta && addresses.length > 1) {
    addresses.sort((a, b) => Number(isSuspectMetaAddress(a)) - Number(isSuspectMetaAddress(b)));
  }

  if (addresses.length > 0) {
    dohCache.set(clean, { at: Date.now(), addresses });
  }
  return addresses;
}

/**
 * Возвращает IP для HTTPS-проверки, если системный DNS вернул loopback
 * (типичная DNS-подмена провайдера). null — используем системный ответ.
 * Для доменов Meta/WhatsApp всегда возвращает адрес из Яндекс-резолвера.
 */
export async function resolvePublicAddress(hostname: string, timeoutMs = 2500): Promise<string | null> {
  if (isIpLiteral(hostname)) return null;

  if (isMetaDomain(hostname)) {
    const metaAddresses = await resolveViaDoh(hostname, timeoutMs);
    const preferred = metaAddresses.find((address) => net.isIPv4(address));
    if (preferred !== undefined) return preferred;
  }

  try {
    const result = await dns.lookup(hostname, { family: 4 });
    if (!isPoisonedAddress(result.address)) {
      // Для Meta/WhatsApp доверяем только Яндексу: системный DNS может вернуть
      // 157.240.x/31.13.x, которые не отвечают.
      if (isMetaDomain(hostname)) {
        const metaAddresses = await resolveViaDoh(hostname, timeoutMs);
        return metaAddresses[0] ?? result.address;
      }
      return null;
    }
  } catch {
    // Системный DNS не смог — пробуем DoH.
  }
  const addresses = await resolveViaDoh(hostname, timeoutMs);
  const ipv4 = addresses.find((address) => net.isIPv4(address));
  return ipv4 ?? null;
}

/** Сбрасывает кэш резолвера (для диагностики и повторных проверок). */
export function clearResolverCache(): void {
  dohCache.clear();
}
