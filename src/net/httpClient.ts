import * as http from "http";
import * as tls from "tls";
import { URL } from "url";
import { resolveProxyUrlFromFile } from "../config/proxyStore";

/** In-memory override (set after editing proxy.json or from command). */
let memoryProxyUrl: string | undefined;
let memoryProxyLoaded = false;

export function setRuntimeProxy(url: string | undefined): void {
  memoryProxyUrl = url?.trim() || undefined;
  memoryProxyLoaded = true;
}

export function reloadProxyFromDisk(): string | undefined {
  const fromFile = resolveProxyUrlFromFile();
  memoryProxyUrl = fromFile;
  memoryProxyLoaded = true;
  return memoryProxyUrl;
}

/**
 * Active proxy for all GrokCode network traffic.
 * Priority: runtime/file proxy.json → HTTPS_PROXY / HTTP_PROXY env.
 */
export function getActiveProxyUrl(): string | undefined {
  if (!memoryProxyLoaded) {
    reloadProxyFromDisk();
  }
  if (memoryProxyUrl) {
    return memoryProxyUrl;
  }
  const env =
    process.env.HTTPS_PROXY ||
    process.env.https_proxy ||
    process.env.HTTP_PROXY ||
    process.env.http_proxy ||
    process.env.ALL_PROXY ||
    process.env.all_proxy;
  return env?.trim() || undefined;
}

function normalizeHeaders(
  headers?: RequestInit["headers"]
): Record<string, string> {
  const out: Record<string, string> = {};
  if (!headers) {
    return out;
  }
  if (typeof Headers !== "undefined" && headers instanceof Headers) {
    headers.forEach((v, k) => {
      out[k] = v;
    });
    return out;
  }
  if (Array.isArray(headers)) {
    for (const pair of headers) {
      const k = pair?.[0];
      const v = pair?.[1];
      if (k !== undefined && v !== undefined) {
        out[k] = v;
      }
    }
    return out;
  }
  for (const [k, v] of Object.entries(
    headers as Record<string, string | undefined>
  )) {
    if (v !== undefined && v !== null) {
      out[k] = String(v);
    }
  }
  return out;
}

function bodyToBuffer(body: unknown): Buffer | null {
  if (body === undefined || body === null) {
    return null;
  }
  if (typeof body === "string") {
    return Buffer.from(body, "utf8");
  }
  if (Buffer.isBuffer(body)) {
    return body;
  }
  if (body instanceof Uint8Array) {
    return Buffer.from(body);
  }
  if (body instanceof ArrayBuffer) {
    return Buffer.from(body);
  }
  // FormData / Blob / streams — not used by GrokCode today
  throw new Error("Unsupported request body type for proxied fetch");
}

/**
 * Global fetch for GrokCode. Uses ~/.grok/grokcode/proxy.json when set.
 * Supports streaming response bodies (chat SSE).
 */
export async function httpFetch(
  input: string,
  init: RequestInit = {}
): Promise<Response> {
  const proxy = getActiveProxyUrl();
  if (!proxy) {
    return fetch(input, init);
  }
  return fetchViaConnectProxy(input, proxy, init);
}

async function fetchViaConnectProxy(
  targetUrl: string,
  proxyUrl: string,
  init: RequestInit
): Promise<Response> {
  const target = new URL(targetUrl);
  if (target.protocol !== "https:") {
    // Rare for us; fall back to direct
    return fetch(targetUrl, init);
  }

  const method = (init.method || "GET").toUpperCase();
  const headers = normalizeHeaders(init.headers);
  const bodyBuf = bodyToBuffer(init.body);
  const proxy = new URL(proxyUrl);
  const signal = init.signal ?? undefined;

  return new Promise<Response>((resolve, reject) => {
    let settled = false;
    const fail = (err: Error) => {
      if (!settled) {
        settled = true;
        reject(err);
      }
    };

    const connectHeaders: Record<string, string> = {
      Host: `${target.hostname}:${target.port || 443}`,
    };
    if (proxy.username || proxy.password) {
      const auth = Buffer.from(
        `${decodeURIComponent(proxy.username)}:${decodeURIComponent(proxy.password)}`
      ).toString("base64");
      connectHeaders["Proxy-Authorization"] = `Basic ${auth}`;
    }

    const connectReq = http.request({
      host: proxy.hostname,
      port: Number(proxy.port) || (proxy.protocol === "https:" ? 443 : 80),
      method: "CONNECT",
      path: `${target.hostname}:${target.port || 443}`,
      headers: connectHeaders,
      timeout: 30000,
    });

    const onAbort = () => {
      connectReq.destroy();
      fail(new Error("The operation was aborted"));
    };
    if (signal) {
      if (signal.aborted) {
        onAbort();
        return;
      }
      signal.addEventListener("abort", onAbort, { once: true });
    }

    connectReq.on("connect", (res, socket) => {
      if (res.statusCode !== 200) {
        socket.destroy();
        fail(new Error(`Proxy CONNECT failed: ${res.statusCode}`));
        return;
      }

      const secure = tls.connect({
        socket,
        servername: target.hostname,
        ALPNProtocols: ["http/1.1"],
      });

      if (signal) {
        signal.addEventListener(
          "abort",
          () => {
            secure.destroy();
          },
          { once: true }
        );
      }

      secure.setTimeout(0); // streaming may be long-lived
      secure.on("error", (err) => fail(err));

      secure.on("secureConnect", () => {
        if (!headers.Host && !headers.host) {
          headers.Host = target.host;
        }
        if (bodyBuf && !headers["Content-Length"] && !headers["content-length"]) {
          headers["Content-Length"] = String(bodyBuf.byteLength);
        }
        // Prefer Connection: close for simple framing; API still streams body until close
        if (!headers.Connection && !headers.connection) {
          headers.Connection = "close";
        }

        const pathAndQuery = target.pathname + target.search;
        const lines = [
          `${method} ${pathAndQuery} HTTP/1.1`,
          ...Object.entries(headers).map(([k, v]) => `${k}: ${v}`),
          "",
          "",
        ];
        secure.write(lines.join("\r\n"));
        if (bodyBuf) {
          secure.write(bodyBuf);
        }
      });

      // Parse status + headers, then stream body
      let headerBuf = Buffer.alloc(0);
      let headersDone = false;
      let status = 0;
      const respHeaders = new Headers();
      let chunked = false;
      let contentLength: number | null = null;
      let bodyBytesRead = 0;

      // Chunked decoder state
      let chunkState: "size" | "data" | "trailer" = "size";
      let chunkRemain = 0;
      let lineBuf = Buffer.alloc(0);

      const emitController = {
        controller: null as ReadableStreamDefaultController<Uint8Array> | null,
        closed: false,
        enqueue(chunk: Uint8Array) {
          if (this.closed || !this.controller) {
            return;
          }
          try {
            this.controller.enqueue(chunk);
          } catch {
            // stream already closed
          }
        },
        close() {
          if (this.closed) {
            return;
          }
          this.closed = true;
          try {
            this.controller?.close();
          } catch {
            // ignore
          }
        },
        error(err: Error) {
          if (this.closed) {
            return;
          }
          this.closed = true;
          try {
            this.controller?.error(err);
          } catch {
            // ignore
          }
        },
      };

      const processBodyChunk = (piece: Buffer) => {
        if (!chunked) {
          if (piece.length) {
            emitController.enqueue(piece);
            bodyBytesRead += piece.length;
          }
          if (
            contentLength !== null &&
            bodyBytesRead >= contentLength
          ) {
            emitController.close();
            secure.destroy();
          }
          return;
        }

        // Chunked transfer decoding
        let data = piece;
        while (data.length > 0) {
          if (chunkState === "size") {
            lineBuf = Buffer.concat([lineBuf, data]);
            const idx = lineBuf.indexOf("\r\n");
            if (idx < 0) {
              data = Buffer.alloc(0);
              break;
            }
            const sizeLine = lineBuf.subarray(0, idx).toString("ascii").trim();
            const sizeHex = sizeLine.split(";")[0] ?? "0";
            const size = parseInt(sizeHex, 16);
            lineBuf = lineBuf.subarray(idx + 2);
            data = lineBuf;
            lineBuf = Buffer.alloc(0);
            if (!Number.isFinite(size) || size < 0) {
              emitController.error(new Error("Invalid chunk size"));
              secure.destroy();
              return;
            }
            if (size === 0) {
              chunkState = "trailer";
              continue;
            }
            chunkRemain = size;
            chunkState = "data";
          } else if (chunkState === "data") {
            const take = Math.min(chunkRemain, data.length);
            if (take > 0) {
              emitController.enqueue(data.subarray(0, take));
              chunkRemain -= take;
              data = data.subarray(take);
            }
            if (chunkRemain === 0) {
              // expect CRLF after chunk
              if (data.length >= 2 && data[0] === 13 && data[1] === 10) {
                data = data.subarray(2);
              } else if (data.length < 2) {
                // need more for CRLF — stash
                lineBuf = Buffer.from(data);
                data = Buffer.alloc(0);
                // stay in data until we get CRLF then size
                // simpler: treat next as size after optional CRLF in size state
              }
              chunkState = "size";
            }
          } else {
            // trailer — ignore until end
            emitController.close();
            secure.destroy();
            return;
          }
        }
        if (chunkState === "trailer") {
          emitController.close();
          secure.destroy();
        }
      };

      secure.on("data", (c: Buffer) => {
        if (!headersDone) {
          headerBuf = Buffer.concat([headerBuf, c]);
          const sep = headerBuf.indexOf("\r\n\r\n");
          if (sep < 0) {
            return;
          }
          const head = headerBuf.subarray(0, sep).toString("latin1");
          const rest = headerBuf.subarray(sep + 4);
          const statusLine = head.split("\r\n")[0] || "";
          const m = statusLine.match(/HTTP\/\d\.\d\s+(\d+)/i);
          status = m ? Number(m[1]) : 0;
          for (const line of head.split("\r\n").slice(1)) {
            const colon = line.indexOf(":");
            if (colon < 0) {
              continue;
            }
            const k = line.slice(0, colon).trim();
            const v = line.slice(colon + 1).trim();
            respHeaders.append(k, v);
          }
          const te = (respHeaders.get("transfer-encoding") || "").toLowerCase();
          chunked = te.includes("chunked");
          const cl = respHeaders.get("content-length");
          contentLength = cl ? Number(cl) : null;
          headersDone = true;

          const stream = new ReadableStream<Uint8Array>({
            start(controller) {
              emitController.controller = controller;
            },
            cancel() {
              secure.destroy();
            },
          });

          if (!settled) {
            settled = true;
            resolve(
              new Response(stream, {
                status,
                statusText: statusLine,
                headers: respHeaders,
              })
            );
          }

          if (rest.length) {
            processBodyChunk(rest);
          }
          return;
        }

        processBodyChunk(c);
      });

      secure.on("end", () => {
        emitController.close();
        if (!settled) {
          settled = true;
          resolve(
            new Response(Buffer.alloc(0), {
              status: status || 502,
              headers: respHeaders,
            })
          );
        }
      });
    });

    connectReq.on("error", fail);
    connectReq.on("timeout", () => {
      connectReq.destroy(new Error("Proxy CONNECT timeout"));
    });
    connectReq.end();
  });
}
