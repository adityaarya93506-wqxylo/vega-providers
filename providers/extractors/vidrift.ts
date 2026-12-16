// extractors/vidrift.ts
// Vidrift embed player (embed.vidrift.net) -> direct HLS, iframe ke bina.
// Embed page ke andar `embedMeta` me bigbangUrl / bigbangFallback aur subtitles milte hain.
import { ProviderContext, Stream, TextTracks } from "../types";
import { enrichHlsStreams } from "./hlsInfo";

const BASE = "https://embed.vidrift.net";
const UA =
  "Mozilla/5.0 (Linux; Android 13; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36";

// html me `"key":"..."` / `"key":[...]` ko balanced bracket se nikalo
function extractJson(html: string, key: string): any {
  const i = html.indexOf(`"${key}":`);
  if (i < 0) return null;
  let j = i + key.length + 3;
  while (html[j] === " ") j++;
  const open = html[j];
  if (open === '"') {
    const m = html.slice(j).match(/^"((?:[^"\\]|\\.)*)"/);
    try {
      return m ? JSON.parse(`"${m[1]}"`) : null;
    } catch {
      return null;
    }
  }
  if (open !== "[" && open !== "{") return null;
  const close = open === "[" ? "]" : "}";
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let k = j; k < html.length; k++) {
    const c = html[k];
    if (inStr) {
      if (esc) esc = false;
      else if (c === "\\") esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === open) depth++;
    else if (c === close && --depth === 0) {
      try {
        return JSON.parse(html.slice(j, k + 1));
      } catch {
        return null;
      }
    }
  }
  return null;
}


// Vidrift ke andar ke servers: orion (Hindi/Tamil/Telugu... dubs), vela, titan, atlas, lyra.
// Player page ka apna hi /api/source/ call hai (page ka playbackToken + parent ke saath). Best-effort:
// agar API block kare ya kuch na de to chup-chaap chhod dete hain.
const INNER = ["orion", "vela", "titan", "atlas", "lyra"];

async function fetchInnerSources(
  html: string,
  pagePath: string,
  providerContext: ProviderContext,
  signal?: AbortSignal
): Promise<Stream[]> {
  const token = html.match(/"playbackToken":"([^"]+)"/)?.[1];
  if (!token) return [];
  const parent = html.match(/"parent":"([^"]*)"/)?.[1] || "";
  const apiPath = pagePath.replace(/^\/embed\//, "");
  const headers = {
    "User-Agent": UA,
    Referer: `${BASE}${pagePath}`,
    Accept: "application/json",
  };
  const results = await Promise.all(
    INNER.map(async (prov): Promise<Stream[]> => {
      try {
        const r = await providerContext.axios.get(
          `${BASE}/api/source/${apiPath}?token=${encodeURIComponent(token)}&provider=${prov}&parent=${encodeURIComponent(parent)}&nofallback=1`,
          { headers, timeout: 8000, signal } as any
        );
        const streams: any[] = Array.isArray(r.data?.streams) ? r.data.streams : [];
        return streams
          .map((x: any) => {
            let url: string = x.url || x.proxyUrl || "";
            if (url.startsWith("/")) url = BASE + url;
            if (!/^https?:\/\//.test(url)) return null;
            const dub = String(x.name || "").split(" · ")[0] || "";
            const isHls = (x.type || (/\.m3u8/i.test(url) ? "hls" : "mp4")) === "hls";
            return {
              server: `Vidrift ${prov[0].toUpperCase()}${prov.slice(1)}${dub ? " · " + dub : ""}`,
              link: url,
              type: isHls ? "m3u8" : "mp4",
              quality: "1080",
              headers: { "User-Agent": UA, Referer: `${BASE}/`, Origin: BASE },
              tags: dub ? ["Dub", dub] : undefined,
            } as Stream;
          })
          .filter(Boolean) as Stream[];
      } catch {
        return [];
      }
    })
  );
  return results.flat();
}

export async function extractVidriftStreams({
  tmdbId,
  season,
  episode,
  type,
  providerContext,
  signal,
}: {
  tmdbId: string;
  season?: number;
  episode?: number;
  type: string;
  providerContext: ProviderContext;
  signal?: AbortSignal;
}): Promise<Stream[]> {
  const isMovie = type === "movie";
  const path = isMovie
    ? `/embed/movie/${tmdbId}`
    : `/embed/tv/${tmdbId}/${season || 1}/${episode || 1}`;
  try {
    const res = await providerContext.axios.get(`${BASE}${path}`, {
      headers: {
        "User-Agent": UA,
        Referer: "https://netmirror.live/",
        Accept: "text/html,*/*",
      },
      timeout: 15000,
      signal,
      responseType: "text",
      transformResponse: [(d: any) => d],
    } as any);
    const html = String(res.data || "");
    const innerPromise = fetchInnerSources(html, path, providerContext, signal);
    const main = extractJson(html, "bigbangUrl");
    const backup = extractJson(html, "bigbangFallback");
    const inner = await innerPromise;
    if (!main && !backup) return inner;

    const subtitles: TextTracks = (extractJson(html, "bigbangSubtitles") || [])
      .filter((s: any) => s && /^https?:\/\//.test(s.url || ""))
      .map((s: any) => ({
        title: s.label || s.lang || "Subtitle",
        language: s.lang || "und",
        type: "text/vtt" as const,
        uri: s.url,
      }));

    const headers = { "User-Agent": UA, Referer: `${BASE}/`, Origin: BASE };
    const seen = new Set<string>();
    const list: Stream[] = [main, backup]
      .filter((u: any) => u && !seen.has(u) && seen.add(u))
      .map((url: string, i: number) => ({
        server: i === 0 ? "Vidrift" : "Vidrift (Backup)",
        link: url,
        type: "m3u8",
        quality: "1080",
        headers,
        subtitles,
      }));
    return [...(await enrichHlsStreams(list, providerContext.axios)), ...inner];
  } catch (e) {
    console.log("[vidrift] failed:", (e as any)?.message || e);
    return [];
  }
}
