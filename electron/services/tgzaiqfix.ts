import crypto from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import net from "node:net";
import path from "node:path";
import tls from "node:tls";
import type { LogLevel } from "../../src/types/zaiq";

/**
 * TGzaiqfix — встроенный локальный MTProto-прокси Zaiq для Telegram.
 *
 * Работает внутри main-процесса Zaiq и останавливается вместе с ним.
 * Клиент подключается к 127.0.0.1:1443 как к обычному MTProto-прокси
 * (obfuscated2, secret из config/tgzaiqfix.json). TGzaiqfix:
 *   1. расшифровывает 64-байтный init клиента секретом прокси;
 *   2. достаёт DC id и протокол (abridged / intermediate / padded intermediate);
 *   3. открывает WebSocket (TLS) к kws<DC>.web.telegram.org;
 *   4. перешифровывает поток в obfuscated2-транспорт Telegram и гоняет байты
 *      между TCP-сокетом клиента и WebSocket-фреймами.
 *
 * Для DC2/DC4 используется доступный IP веб-фронта Telegram (149.154.167.220)
 * с Host kws<DC>.web.telegram.org. Для остальных DC можно указать свои
 * Cloudflare-домены в cfDomains (если они доступны у провайдера).
 */

const HANDSHAKE_LEN = 64;
const SKIP_LEN = 8;
const PREKEY_LEN = 32;
const IV_LEN = 16;
const KEY_LEN = 32;
const PROTO_TAG_POS = 56;
const DC_IDX_POS = 60;
const ZERO_64 = Buffer.alloc(64);

const PROTO_TAG_ABRIDGED = 0xefefefef;
const PROTO_TAG_INTERMEDIATE = 0xeeeeeeee;
const PROTO_TAG_SECURE = 0xdddddddd;

const DEFAULT_HOST = "127.0.0.1";
const DEFAULT_PORT = 1443;
const DEFAULT_SECRET = "6bf1935b785f6a7de951d160271417e4";
const DEFAULT_GATEWAY_IP = "149.154.167.220";
const DIRECT_DCS: readonly number[] = [2, 4];

const WS_PATH = "/apiws";
const WS_PATH_TEST = "/apiws_test";
const MAX_WS_MESSAGE = 16 * 1024 * 1024;
const CLIENT_INIT_TIMEOUT_MS = 10_000;
const WS_CONNECT_TIMEOUT_MS = 8_000;
const CF_CONNECT_TIMEOUT_MS = 2_500;
const CF_COOLDOWN_MS = 5 * 60 * 1000;

export interface TGzaiqfixStats {
  running: boolean;
  host: string;
  port: number;
  secret: string;
  activeConnections: number;
  totalConnections: number;
  bytesUp: number;
  bytesDown: number;
  lastError: string | null;
}

interface TGzaiqfixConfig {
  host: string;
  port: number;
  secretHex: string;
  gatewayIp: string;
  gatewaySni: string;
  cfDomains: string[];
  verbose: boolean;
}

export interface TGzaiqfixOptions {
  projectRoot: string;
  onLog: (level: LogLevel, message: string) => void;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function loadConfig(projectRoot: string, onLog: (level: LogLevel, message: string) => void): TGzaiqfixConfig {
  const defaults: TGzaiqfixConfig = {
    host: DEFAULT_HOST,
    port: DEFAULT_PORT,
    secretHex: DEFAULT_SECRET,
    gatewayIp: DEFAULT_GATEWAY_IP,
    gatewaySni: "",
    cfDomains: [],
    verbose: false,
  };
  const file = path.join(projectRoot, "config", "tgzaiqfix.json");
  if (!existsSync(file)) return defaults;
  try {
    const text = readFileSync(file, "utf8").replace(/^\uFEFF/, "");
    const raw: unknown = JSON.parse(text);
    if (!isRecord(raw)) return defaults;
    const host = typeof raw["host"] === "string" && raw["host"] ? raw["host"] : defaults.host;
    const port =
      typeof raw["port"] === "number" && Number.isInteger(raw["port"]) && raw["port"] > 0 && raw["port"] < 65536
        ? raw["port"]
        : defaults.port;
    const secretRaw = typeof raw["secret"] === "string" ? raw["secret"].trim() : "";
    const secretHex = /^[0-9a-fA-F]{32}$/.test(secretRaw) ? secretRaw.toLowerCase() : defaults.secretHex;
    const gatewayIp =
      typeof raw["gatewayIp"] === "string" && net.isIP(raw["gatewayIp"]) === 4
        ? raw["gatewayIp"]
        : defaults.gatewayIp;
    const gatewaySni =
      typeof raw["gatewaySni"] === "string" && raw["gatewaySni"].trim() ? raw["gatewaySni"].trim() : "";
    let cfDomains = defaults.cfDomains;
    if (Array.isArray(raw["cfDomains"])) {
      const parsed = raw["cfDomains"]
        .filter((item): item is string => typeof item === "string")
        .map((item) => item.trim().toLowerCase())
        .filter((item) => item.length > 0 && !item.includes("/") && !item.includes(" "));
      cfDomains = parsed;
    }
    const verbose = raw["verbose"] === true;
    return { host, port, secretHex, gatewayIp, gatewaySni, cfDomains, verbose };
  } catch (error) {
    onLog(
      "warn",
      `Не удалось прочитать config/tgzaiqfix.json: ${error instanceof Error ? error.message : String(error)}. Используются настройки по умолчанию.`,
    );
    return defaults;
  }
}

function sha256(...parts: Buffer[]): Buffer {
  const hash = crypto.createHash("sha256");
  for (const part of parts) hash.update(part);
  return hash.digest();
}

type CtrCipher = ReturnType<typeof crypto.createCipheriv>;

function createCtr(key: Buffer, iv: Buffer): CtrCipher {
  return crypto.createCipheriv("aes-256-ctr", key, iv);
}

/** Очередь байтов для TCP/TLS-сокета: позволяет читать точно N байт и потоковые чанки. */
class ByteStream {
  private chunks: Buffer[] = [];
  private head = 0;
  private length = 0;
  private ended = false;
  private failure: Error | null = null;
  private wake: (() => void) | null = null;

  push(data: Buffer): void {
    if (data.length === 0) return;
    this.chunks.push(data);
    this.length += data.length;
    this.wakeUp();
  }

  finish(error?: Error): void {
    if (error && !this.failure) this.failure = error;
    this.ended = true;
    this.wakeUp();
  }

  get buffered(): number {
    return this.length;
  }

  private wakeUp(): void {
    const fn = this.wake;
    this.wake = null;
    fn?.();
  }

  private waitForChange(): Promise<void> {
    return new Promise((resolve) => {
      this.wake = resolve;
    });
  }

  private consume(count: number): Buffer {
    const out = Buffer.allocUnsafe(count);
    let written = 0;
    while (written < count) {
      const first = this.chunks[0];
      if (first === undefined) break;
      const available = first.length - this.head;
      const take = Math.min(available, count - written);
      first.copy(out, written, this.head, this.head + take);
      written += take;
      this.head += take;
      this.length -= take;
      if (this.head >= first.length) {
        this.chunks.shift();
        this.head = 0;
      }
    }
    return out;
  }

  async readExact(count: number): Promise<Buffer> {
    while (this.length < count) {
      if (this.failure) throw this.failure;
      if (this.ended) throw new Error("Соединение закрыто");
      await this.waitForChange();
    }
    return this.consume(count);
  }

  /** Возвращает следующий доступный кусок или null, когда поток закончился. */
  async next(): Promise<Buffer | null> {
    while (this.length === 0) {
      if (this.failure) throw this.failure;
      if (this.ended) return null;
      await this.waitForChange();
    }
    const data = this.consume(this.length);
    return data;
  }
}

/** Разбивает поток MTProto-транспорта на отдельные пакеты, чтобы каждый ушёл своим WS-фреймом. */
class MsgSplitter {
  private readonly proto: number;
  private cipherBuf: Buffer = Buffer.alloc(0);
  private plainBuf: Buffer = Buffer.alloc(0);
  private disabled = false;

  constructor(proto: number) {
    this.proto = proto;
  }

  split(cipherChunk: Buffer, plainChunk: Buffer): Buffer[] {
    if (cipherChunk.length === 0) return [];
    if (this.disabled) return [cipherChunk];

    this.cipherBuf = this.cipherBuf.length ? Buffer.concat([this.cipherBuf, cipherChunk]) : cipherChunk;
    this.plainBuf = this.plainBuf.length ? Buffer.concat([this.plainBuf, plainChunk]) : plainChunk;

    const parts: Buffer[] = [];
    let offset = 0;
    const total = this.cipherBuf.length;
    while (offset < total) {
      const packetLen = this.nextPacketLen(offset, total - offset);
      if (packetLen === null) break;
      if (packetLen <= 0) {
        parts.push(Buffer.from(this.cipherBuf.subarray(offset)));
        offset = total;
        this.disabled = true;
        break;
      }
      parts.push(Buffer.from(this.cipherBuf.subarray(offset, offset + packetLen)));
      offset += packetLen;
    }
    if (offset > 0) {
      this.cipherBuf = Buffer.from(this.cipherBuf.subarray(offset));
      this.plainBuf = Buffer.from(this.plainBuf.subarray(offset));
    }
    return parts;
  }

  flush(): Buffer | null {
    if (this.cipherBuf.length === 0) return null;
    const tail = Buffer.from(this.cipherBuf);
    this.cipherBuf = Buffer.alloc(0);
    this.plainBuf = Buffer.alloc(0);
    return tail;
  }

  private nextPacketLen(offset: number, available: number): number | null {
    if (available <= 0) return null;
    if (this.proto === PROTO_TAG_ABRIDGED) {
      const first = this.plainBuf[offset];
      if (first === undefined) return null;
      if (first === 0x7f || first === 0xff) {
        if (available < 4) return null;
        const payloadLen = this.plainBuf.readUIntLE(offset + 1, 3) * 4;
        if (payloadLen <= 0) return 0;
        const packetLen = 4 + payloadLen;
        return available < packetLen ? null : packetLen;
      }
      const payloadLen = (first & 0x7f) * 4;
      if (payloadLen <= 0) return 0;
      const packetLen = 1 + payloadLen;
      return available < packetLen ? null : packetLen;
    }
    if (this.proto === PROTO_TAG_INTERMEDIATE || this.proto === PROTO_TAG_SECURE) {
      if (available < 4) return null;
      const payloadLen = this.plainBuf.readUInt32LE(offset) & 0x7fffffff;
      if (payloadLen <= 0) return 0;
      const packetLen = 4 + payloadLen;
      return available < packetLen ? null : packetLen;
    }
    return 0;
  }
}

interface CryptoContext {
  cltDec: CtrCipher;
  cltEnc: CtrCipher;
  tgEnc: CtrCipher;
  tgDec: CtrCipher;
}

interface ClientInit {
  dc: number;
  isMedia: boolean;
  isTestDc: boolean;
  protoTag: number;
  clientDecPrekeyIv: Buffer;
}

function parseClientInit(handshake: Buffer, secret: Buffer): ClientInit | null {
  if (handshake.length !== HANDSHAKE_LEN) return null;
  const prekeyIv = handshake.subarray(SKIP_LEN, SKIP_LEN + PREKEY_LEN + IV_LEN);
  const prekey = prekeyIv.subarray(0, PREKEY_LEN);
  const iv = prekeyIv.subarray(PREKEY_LEN, PREKEY_LEN + IV_LEN);
  const decryptor = createCtr(sha256(prekey, secret), iv);
  const decrypted = decryptor.update(handshake);
  if (decrypted.length !== HANDSHAKE_LEN) return null;

  const tag = decrypted.readUInt32BE(PROTO_TAG_POS);
  if (tag !== PROTO_TAG_ABRIDGED && tag !== PROTO_TAG_INTERMEDIATE && tag !== PROTO_TAG_SECURE) {
    return null;
  }
  const signedDc = decrypted.readInt16LE(DC_IDX_POS);
  const dc = Math.abs(signedDc);
  if (dc === 0) return null;
  const isMedia = signedDc < 0;
  const isTestDc = dc >= 10000;
  return {
    dc: isTestDc ? dc - 10000 : dc,
    isMedia,
    isTestDc,
    protoTag: tag,
    clientDecPrekeyIv: Buffer.from(prekeyIv),
  };
}

function generateRelayInit(protoTag: number, signedDc: number): Buffer {
  const reservedStarts = [
    Buffer.from("HEAD"),
    Buffer.from("POST"),
    Buffer.from("GET "),
    Buffer.from([0xee, 0xee, 0xee, 0xee]),
    Buffer.from([0xdd, 0xdd, 0xdd, 0xdd]),
    Buffer.from([0x16, 0x03, 0x01, 0x02]),
    Buffer.from("OPTI"),
  ];
  let rnd: Buffer;
  for (;;) {
    rnd = crypto.randomBytes(HANDSHAKE_LEN);
    const first = rnd[0] ?? 0;
    if (first === 0xef) continue;
    const start4 = rnd.subarray(0, 4);
    if (reservedStarts.some((item) => item.equals(start4))) continue;
    if (rnd.readUInt32BE(4) === 0) continue;
    break;
  }

  const encKey = Buffer.from(rnd.subarray(SKIP_LEN, SKIP_LEN + PREKEY_LEN));
  const encIv = Buffer.from(rnd.subarray(SKIP_LEN + PREKEY_LEN, SKIP_LEN + PREKEY_LEN + IV_LEN));
  const encryptor = createCtr(encKey, encIv);
  const encryptedFull = encryptor.update(rnd);

  const dcBytes = Buffer.alloc(2);
  dcBytes.writeInt16LE(signedDc, 0);
  const tailPlain = Buffer.concat([
    Buffer.from([(protoTag >>> 24) & 0xff, (protoTag >>> 16) & 0xff, (protoTag >>> 8) & 0xff, protoTag & 0xff]),
    dcBytes,
    crypto.randomBytes(2),
  ]);
  const result = Buffer.from(rnd);
  for (let i = 0; i < 8; i += 1) {
    const index = PROTO_TAG_POS + i;
    result[index] = (tailPlain[i] ?? 0) ^ ((encryptedFull[index] ?? 0) ^ (rnd[index] ?? 0));
  }
  return result;
}

function buildCryptoContext(clientDecPrekeyIv: Buffer, secret: Buffer, relayInit: Buffer): CryptoContext {
  const cltDecPrekey = clientDecPrekeyIv.subarray(0, PREKEY_LEN);
  const cltDecIv = clientDecPrekeyIv.subarray(PREKEY_LEN, PREKEY_LEN + IV_LEN);
  const cltDecKey = sha256(cltDecPrekey, secret);

  const reversed = Buffer.from(clientDecPrekeyIv).reverse();
  const cltEncKey = sha256(reversed.subarray(0, PREKEY_LEN), secret);
  const cltEncIv = reversed.subarray(PREKEY_LEN, PREKEY_LEN + IV_LEN);

  const cltDec = createCtr(cltDecKey, cltDecIv);
  cltDec.update(ZERO_64);
  const cltEnc = createCtr(cltEncKey, cltEncIv);

  const relayPrekeyIv = relayInit.subarray(SKIP_LEN, SKIP_LEN + PREKEY_LEN + IV_LEN);
  const relayEncKey = relayPrekeyIv.subarray(0, KEY_LEN);
  const relayEncIv = relayPrekeyIv.subarray(KEY_LEN, KEY_LEN + IV_LEN);

  const relayReversed = Buffer.from(relayPrekeyIv).reverse();
  const relayDecKey = relayReversed.subarray(0, KEY_LEN);
  const relayDecIv = relayReversed.subarray(KEY_LEN, KEY_LEN + IV_LEN);

  const tgEnc = createCtr(relayEncKey, relayEncIv);
  tgEnc.update(ZERO_64);
  const tgDec = createCtr(relayDecKey, relayDecIv);

  return { cltDec, cltEnc, tgEnc, tgDec };
}

function xorMask(data: Buffer, mask: Buffer): Buffer {
  const out = Buffer.allocUnsafe(data.length);
  for (let i = 0; i < data.length; i += 1) {
    out[i] = (data[i] ?? 0) ^ (mask[i & 3] ?? 0);
  }
  return out;
}

function buildWsFrame(opcode: number, payload: Buffer, masked: boolean): Buffer {
  const length = payload.length;
  let header: Buffer;
  if (!masked) {
    if (length < 126) {
      header = Buffer.from([0x80 | opcode, length]);
    } else if (length < 65536) {
      header = Buffer.allocUnsafe(4);
      header[0] = 0x80 | opcode;
      header[1] = 126;
      header.writeUInt16BE(length, 2);
    } else {
      header = Buffer.allocUnsafe(10);
      header[0] = 0x80 | opcode;
      header[1] = 127;
      header.writeBigUInt64BE(BigInt(length), 2);
    }
    return Buffer.concat([header, payload]);
  }
  const maskKey = crypto.randomBytes(4);
  if (length < 126) {
    header = Buffer.allocUnsafe(2);
    header[0] = 0x80 | opcode;
    header[1] = 0x80 | length;
  } else if (length < 65536) {
    header = Buffer.allocUnsafe(4);
    header[0] = 0x80 | opcode;
    header[1] = 0x80 | 126;
    header.writeUInt16BE(length, 2);
  } else {
    header = Buffer.allocUnsafe(10);
    header[0] = 0x80 | opcode;
    header[1] = 0x80 | 127;
    header.writeBigUInt64BE(BigInt(length), 2);
  }
  return Buffer.concat([header, maskKey, xorMask(payload, maskKey)]);
}

/** Минимальный WebSocket-клиент поверх TLS: binary-фреймы, ping/pong, close, фрагментация. */
class TelegramWebSocket {
  private readonly socket: tls.TLSSocket;
  private readonly input = new ByteStream();
  private readonly fragmentChunks: Buffer[] = [];
  private fragmentSize = 0;
  private closed = false;
  private closeSent = false;

  private constructor(socket: tls.TLSSocket, leftover: Buffer) {
    this.socket = socket;
    socket.setNoDelay(true);
    if (leftover.length > 0) this.input.push(leftover);
    socket.on("data", (chunk: Buffer) => this.input.push(chunk));
    socket.on("end", () => this.input.finish());
    socket.on("close", () => this.input.finish());
    socket.on("error", (error: Error) => this.input.finish(error));
  }

  static connect(connectHost: string, hostHeader: string, sni: string, timeoutMs: number, wsPath = WS_PATH): Promise<TelegramWebSocket> {
    return new Promise((resolve, reject) => {
      let settled = false;
      let responseBuffer = Buffer.alloc(0);
      const socket = tls.connect({
        host: connectHost,
        port: 443,
        servername: sni,
        rejectUnauthorized: false,
        minVersion: "TLSv1.2",
      });

      const cleanup = (): void => {
        socket.off("data", onData);
        socket.off("secureConnect", onSecure);
        socket.off("error", onError);
        socket.off("close", onClose);
        clearTimeout(timer);
      };
      const fail = (error: Error): void => {
        if (settled) return;
        settled = true;
        cleanup();
        socket.destroy();
        reject(error);
      };
      const onError = (error: Error): void => fail(error);
      const onClose = (): void => fail(new Error("соединение закрыто до завершения WebSocket handshake"));
      const onSecure = (): void => {
        socket.setNoDelay(true);
        const wsKey = crypto.randomBytes(16).toString("base64");
        const request =
          `GET ${wsPath} HTTP/1.1\r\n` +
          `Host: ${hostHeader}\r\n` +
          "Upgrade: websocket\r\n" +
          "Connection: Upgrade\r\n" +
          `Sec-WebSocket-Key: ${wsKey}\r\n` +
          "Sec-WebSocket-Version: 13\r\n" +
          "Sec-WebSocket-Protocol: binary\r\n" +
          "\r\n";
        socket.write(request, "latin1");
      };
      const onData = (chunk: Buffer): void => {
        responseBuffer = Buffer.concat([responseBuffer, chunk]);
        const headerEnd = responseBuffer.indexOf("\r\n\r\n");
        if (headerEnd === -1) {
          if (responseBuffer.length > 16 * 1024) fail(new Error("слишком большой ответ WebSocket handshake"));
          return;
        }
        const header = responseBuffer.subarray(0, headerEnd).toString("latin1");
        const leftover = responseBuffer.subarray(headerEnd + 4);
        const statusLine = header.split("\r\n")[0] ?? "";
        const statusCode = Number.parseInt(statusLine.split(" ")[1] ?? "0", 10);
        if (statusCode !== 101) {
          fail(new Error(`WebSocket handshake HTTP ${Number.isFinite(statusCode) ? statusCode : 0}`));
          return;
        }
        if (settled) return;
        settled = true;
        cleanup();
        resolve(new TelegramWebSocket(socket, Buffer.from(leftover)));
      };

      const timer = setTimeout(() => fail(new Error("таймаут подключения к WebSocket Telegram")), timeoutMs);
      timer.unref?.();
      socket.on("secureConnect", onSecure);
      socket.on("data", onData);
      socket.on("error", onError);
      socket.on("close", onClose);
    });
  }

  private async writeFrame(opcode: number, payload: Buffer): Promise<void> {
    if (this.closed || this.socket.destroyed) throw new Error("WebSocket закрыт");
    const frame = buildWsFrame(opcode, payload, true);
    await new Promise<void>((resolve, reject) => {
      this.socket.write(frame, (error?: Error | null) => {
        if (error) reject(error);
        else resolve();
      });
    });
  }

  async send(data: Buffer): Promise<void> {
    await this.writeFrame(0x2, data);
  }

  private async readFrame(): Promise<{ fin: boolean; opcode: number; payload: Buffer }> {
    const head = await this.input.readExact(2);
    const b0 = head[0] ?? 0;
    const b1 = head[1] ?? 0;
    const fin = (b0 & 0x80) !== 0;
    const opcode = b0 & 0x0f;
    const masked = (b1 & 0x80) !== 0;
    let length = b1 & 0x7f;
    if (length === 126) {
      const ext = await this.input.readExact(2);
      length = ext.readUInt16BE(0);
    } else if (length === 127) {
      const ext = await this.input.readExact(8);
      const big = ext.readBigUInt64BE(0);
      if (big > BigInt(MAX_WS_MESSAGE)) throw new Error("WebSocket-фрейм слишком большой");
      length = Number(big);
    }
    if (length > MAX_WS_MESSAGE) throw new Error("WebSocket-фрейм слишком большой");
    let mask: Buffer | null = null;
    if (masked) mask = await this.input.readExact(4);
    const payload = length > 0 ? await this.input.readExact(length) : Buffer.alloc(0);
    if (mask) {
      for (let i = 0; i < payload.length; i += 1) {
        payload[i] = (payload[i] ?? 0) ^ (mask[i & 3] ?? 0);
      }
    }
    return { fin, opcode, payload };
  }

  async nextMessage(): Promise<Buffer | null> {
    for (;;) {
      if (this.closed) return null;
      let frame: { fin: boolean; opcode: number; payload: Buffer };
      try {
        frame = await this.readFrame();
      } catch (error) {
        this.closed = true;
        if (this.socket.destroyed) return null;
        throw error;
      }
      if (frame.opcode === 0x8) {
        this.closed = true;
        await this.sendCloseEcho(frame.payload).catch(() => undefined);
        this.socket.destroy();
        return null;
      }
      if (frame.opcode === 0x9) {
        await this.writeFrame(0xa, frame.payload).catch(() => undefined);
        continue;
      }
      if (frame.opcode === 0xa) continue;
      if (frame.opcode === 0x0 || frame.opcode === 0x1 || frame.opcode === 0x2) {
        if (frame.fin && this.fragmentSize === 0) return frame.payload;
        this.fragmentChunks.push(frame.payload);
        this.fragmentSize += frame.payload.length;
        if (this.fragmentSize > MAX_WS_MESSAGE) throw new Error("WebSocket-сообщение слишком большое");
        if (!frame.fin) continue;
        const message = Buffer.concat(this.fragmentChunks, this.fragmentSize);
        this.fragmentChunks.length = 0;
        this.fragmentSize = 0;
        return message;
      }
    }
  }

  private async sendCloseEcho(payload: Buffer): Promise<void> {
    if (this.closeSent) return;
    this.closeSent = true;
    await this.writeFrame(0x8, payload.subarray(0, 2));
  }

  close(): void {
    if (this.closed) {
      this.socket.destroy();
      return;
    }
    this.closed = true;
    if (!this.socket.destroyed && this.socket.writable) {
      try {
        this.socket.write(buildWsFrame(0x8, Buffer.alloc(0), true));
      } catch {
        // ignore
      }
    }
    this.socket.end();
    const timer = setTimeout(() => {
      if (!this.socket.destroyed) this.socket.destroy();
    }, 500);
    timer.unref?.();
  }
}

interface ActiveClient {
  socket: net.Socket;
  ws: TelegramWebSocket | null;
  close: () => void;
}

export class TGzaiqfix {
  private readonly projectRoot: string;
  private readonly onLog: (level: LogLevel, message: string) => void;
  private config: TGzaiqfixConfig;
  private server: net.Server | null = null;
  private readonly active = new Map<number, ActiveClient>();
  private clientSeq = 0;
  private running = false;
  private totalConnections = 0;
  private bytesUp = 0;
  private bytesDown = 0;
  private lastError: string | null = null;
  private cfUnavailableUntil = 0;
  private cfFailureLogged = false;
  private lastLoggedError: string | null = null;

  constructor(options: TGzaiqfixOptions) {
    this.projectRoot = options.projectRoot;
    this.onLog = options.onLog;
    this.config = loadConfig(this.projectRoot, this.onLog);
  }

  getStatus(): TGzaiqfixStats {
    return {
      running: this.running,
      host: this.config.host,
      port: this.config.port,
      secret: this.config.secretHex,
      activeConnections: this.active.size,
      totalConnections: this.totalConnections,
      bytesUp: this.bytesUp,
      bytesDown: this.bytesDown,
      lastError: this.lastError,
    };
  }

  start(): Promise<void> {
    if (this.server) return Promise.resolve();
    this.config = loadConfig(this.projectRoot, this.onLog);
    return new Promise((resolve, reject) => {
      const server = net.createServer({ allowHalfOpen: false }, (socket) => {
        void this.handleClient(socket);
      });
      server.on("error", (error: NodeJS.ErrnoException) => {
        if (!this.running) {
          const message =
            error.code === "EADDRINUSE"
              ? `порт ${this.config.port} уже занят другой программой`
              : error.message;
          this.lastError = message;
          this.onLog("warn", `TGzaiqfix не запущен: ${message}`);
          reject(new Error(message));
          return;
        }
        this.lastError = error.message;
        this.onLog("warn", `Ошибка TGzaiqfix: ${error.message}`);
      });
      server.listen(this.config.port, this.config.host, () => {
        this.server = server;
        this.running = true;
        this.lastError = null;
        this.cfUnavailableUntil = 0;
        this.cfFailureLogged = false;
        this.onLog(
          "info",
          `TGzaiqfix запущен на ${this.config.host}:${this.config.port} (Telegram будет работать, пока запущен Zaiq)`,
        );
        resolve();
      });
    });
  }

  async stop(): Promise<void> {
    const server = this.server;
    this.server = null;
    this.running = false;
    for (const client of [...this.active.values()]) client.close();
    this.active.clear();
    if (!server) return;
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
      server.unref?.();
      // На случай зависших keep-alive сокетов.
      setTimeout(resolve, 1000).unref?.();
    });
  }

  private log(level: LogLevel, message: string): void {
    this.onLog(level, `TGzaiqfix: ${message}`);
  }

  private async handleClient(socket: net.Socket): Promise<void> {
    const id = ++this.clientSeq;
    let ws: TelegramWebSocket | null = null;
    let closed = false;
    const close = (): void => {
      if (closed) return;
      closed = true;
      try {
        socket.destroy();
      } catch {
        // ignore
      }
      try {
        ws?.close();
      } catch {
        // ignore
      }
      this.active.delete(id);
    };
    const record: ActiveClient = { socket, ws: null, close };
    this.active.set(id, record);
    this.totalConnections += 1;
    socket.setNoDelay(true);

    const input = new ByteStream();
    const onData = (chunk: Buffer): void => {
      input.push(chunk);
      if (input.buffered > 4 * 1024 * 1024) {
        socket.pause();
      }
    };
    socket.on("data", onData);
    socket.once("end", () => input.finish());
    socket.once("close", () => {
      input.finish();
      close();
    });
    socket.once("error", (error: Error) => {
      input.finish(error);
      close();
    });

    let timer: NodeJS.Timeout | null = null;
    try {
      const handshakePromise = input.readExact(HANDSHAKE_LEN);
      const timeoutPromise = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error("таймаут ожидания init от клиента")), CLIENT_INIT_TIMEOUT_MS);
        timer.unref?.();
      });
      const handshake = await Promise.race([handshakePromise, timeoutPromise]);
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }

      const secret = Buffer.from(this.config.secretHex, "hex");
      const init = parseClientInit(handshake, secret);
      if (!init) {
        this.log("warn", `клиент #${id}: неверный secret или формат MTProto-заголовка`);
        close();
        return;
      }

      const protoTag = init.protoTag;
      const signedDc = init.isMedia ? -init.dc : init.dc;
      const relayInit = generateRelayInit(protoTag, signedDc);
      const ctx = buildCryptoContext(init.clientDecPrekeyIv, secret, relayInit);
      const splitter = new MsgSplitter(protoTag);

      const connectStarted = Date.now();
      const upstreamWs = await this.connectUpstream(init.dc, init.isMedia, init.isTestDc);
      ws = upstreamWs;
      record.ws = upstreamWs;
      if (closed) {
        upstreamWs.close();
        return;
      }
      const connectMs = Date.now() - connectStarted;
      this.lastLoggedError = null;
      if (this.config.verbose) {
        this.log(
          "info",
          `клиент #${id}: DC${init.dc}${init.isMedia ? " media" : ""} -> WS за ${connectMs} мс`,
        );
      }
      await upstreamWs.send(relayInit);

      let mode = "normal";
      const upTask = (async (): Promise<void> => {
        try {
          for (;;) {
            const chunk = await input.next();
            if (chunk === null) break;
            socket.pause();
            try {
              const plain = ctx.cltDec.update(chunk);
              const encrypted = ctx.tgEnc.update(plain);
              const parts = splitter.split(encrypted, plain);
              for (const part of parts) {
                if (part.length > 0) await upstreamWs.send(part);
              }
              this.bytesUp += chunk.length;
            } finally {
              if (!closed && !socket.destroyed) socket.resume();
            }
          }
          const tail = splitter.flush();
          if (tail !== null && tail.length > 0) await upstreamWs.send(tail);
        } catch (error) {
          if (!closed) {
            mode = `клиент: ${error instanceof Error ? error.message : String(error)}`;
          }
        } finally {
          close();
        }
      })();

      const downTask = (async (): Promise<void> => {
        try {
          for (;;) {
            const message = await upstreamWs.nextMessage();
            if (message === null) {
              mode = "Telegram закрыл WS";
              break;
            }
            const plain = ctx.tgDec.update(message);
            const encrypted = ctx.cltEnc.update(plain);
            this.bytesDown += message.length;
            if (!socket.destroyed) {
              await new Promise<void>((resolve) => {
                socket.write(encrypted, () => resolve());
              });
            }
          }
        } catch (error) {
          if (!closed) {
            mode = `Telegram: ${error instanceof Error ? error.message : String(error)}`;
          }
        } finally {
          close();
        }
      })();

      await Promise.race([upTask, downTask]);
      if (this.config.verbose && mode !== "normal") {
        this.log("info", `клиент #${id}: сессия завершена (${mode})`);
      }
      close();
    } catch (error) {
      if (closed) return;
      const message = error instanceof Error ? error.message : String(error);
      if (!this.isExpectedDisconnect(message)) {
        this.lastError = message;
        const isDcUnavailable = message.includes("доступен только через CF-прокси") || message.includes("CF-прокси недоступен");
        if (!isDcUnavailable && this.lastLoggedError !== message) {
          this.lastLoggedError = message;
          this.log("warn", `клиент #${id}: ${message}`);
        }
      }
      close();
    } finally {
      if (timer !== null) clearTimeout(timer);
    }
  }

  private isExpectedDisconnect(message: string): boolean {
    return (
      message.includes("Соединение закрыто") ||
      message.includes("таймаут ожидания init") ||
      message.includes("WebSocket закрыт") ||
      message === "ECONNRESET" ||
      message === "EPIPE"
    );
  }

  private async connectUpstream(dc: number, isMedia: boolean, isTestDc: boolean): Promise<TelegramWebSocket> {
    const effectiveDc = dc === 203 ? 2 : dc;
    const wsPath = isTestDc ? WS_PATH_TEST : WS_PATH;

    if (!isTestDc && DIRECT_DCS.includes(effectiveDc)) {
      const host = isMedia
        ? `kws${effectiveDc}-1.web.telegram.org`
        : `kws${effectiveDc}.web.telegram.org`;
      const attempts: { sni: string; host: string }[] = [];
      if (this.config.gatewaySni && this.config.gatewaySni !== host) {
        attempts.push({ sni: this.config.gatewaySni, host });
      }
      attempts.push({ sni: host, host });
      let lastError: Error | null = null;
      for (const attempt of attempts) {
        try {
          return await TelegramWebSocket.connect(
            this.config.gatewayIp,
            attempt.host,
            attempt.sni,
            WS_CONNECT_TIMEOUT_MS,
            wsPath,
          );
        } catch (error) {
          lastError = error instanceof Error ? error : new Error(String(error));
        }
      }
      throw lastError ?? new Error(`не удалось подключиться к WS DC${effectiveDc}`);
    }

    // DC1/3/5 (и тестовые DC) напрямую через 149.154.167.220 недоступны —
    // пробуем Cloudflare-домены, если они заданы и доступны у провайдера.
    const now = Date.now();
    if (now < this.cfUnavailableUntil || this.config.cfDomains.length === 0) {
      throw new Error(`DC${effectiveDc} доступен только через CF-прокси, а он сейчас недоступен`);
    }
    const domains = this.config.cfDomains.slice(0, 6);
    const attempts = domains.map((domain) => {
      const host = `kws${effectiveDc}.${domain}`;
      return TelegramWebSocket.connect(host, host, host, CF_CONNECT_TIMEOUT_MS, wsPath);
    });
    try {
      const ws = await Promise.any(attempts);
      this.cfUnavailableUntil = 0;
      this.cfFailureLogged = false;
      return ws;
    } catch (error) {
      this.cfUnavailableUntil = Date.now() + CF_COOLDOWN_MS;
      if (!this.cfFailureLogged) {
        this.cfFailureLogged = true;
        const reason = error instanceof AggregateError ? "все домены недоступны" : error instanceof Error ? error.message : String(error);
        this.log(
          "warn",
          `DC${effectiveDc}: CF-прокси недоступен (${reason}). ` +
            "Основные DC2/DC4 продолжат работать; для DC1/3/5 нужен доступный домен в config/tgzaiqfix.json (cfDomains).",
        );
      }
      throw new Error(`DC${effectiveDc}: CF-прокси недоступен`);
    }
  }
}
