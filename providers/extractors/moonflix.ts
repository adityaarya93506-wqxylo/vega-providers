// extractors/moonflix.ts
// Moonflix player ka stream API -> direct HLS/MP4 (multi-audio, multi-quality), iframe ke bina.
import { ProviderContext, Stream } from "../types";
import { enrichHlsStreams } from "./hlsInfo";

const MAIN_API = "https://moon2377-001-site1.itempurl.com/api/stream";
const BACKUP_API = "https://vidzy-0aej.onrender.com/api/stream";
const MAIN_REFERER = "https://embed.filmu.in/";
const BACKUP_REFERER = "https://player.vidzee.wtf/";
const UA =
  "Mozilla/5.0 (Linux; Android 13; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36";


// Alag CDN hosts alag Referer maangte hain (kuch sirf bina Referer ke chalte hain).
// Har host ke liye dono tarike try karke jo 200/206 de wahi headers rakhte hain (10 min cache).
const hostHeaderCache = new Map<
  string,
  { headers: Record<string, string>; ts: number }
>();

async function pickWorkingHeaders(s: Stream, axios: any): Promise<void> {
  let host: string;
  try {
    host = new URL(s.link).host;
  } catch {
    return;
  }
  const hit = hostHeaderCache.get(host);
  if (hit && Date.now() - hit.ts < 10 * 60 * 1000) {
    s.headers = hit.headers;
    return;
  }
  const withRef = (s.headers || {}) as Record<string, string>;
  const noRef: Record<string, string> = { "User-Agent": UA };
  for (const h of [withRef, noRef]) {
    try {
      const r = await axios.get(s.link, {
        headers: { ...h, Range: "bytes=0-0" },
        timeout: 6000,
        responseType: "text",
        transformResponse: [(d: any) => d],
        validateStatus: () => true,
      });
      if (r.status === 200 || r.status === 206) {
        hostHeaderCache.set(host, { headers: h, ts: Date.now() });
        s.headers = h;
        return;
      }
    } catch {
      /* agla tarika */
    }
  }
}

const mk = (
  url: string,
  referer: string,
  server: string,
  quality: string
): Stream => ({
  server,
  link: url,
  type: /\.m3u8(\?|$)/i.test(url) ? "m3u8" : "mp4",
  quality,
  headers: {
    "User-Agent": UA,
    Referer: referer,
    Origin: referer.replace(/\/$/, ""),
  },
});

export async function extractMoonflixStreams({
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
  const params = new URLSearchParams({ tmdb: String(tmdbId) });
  if (isMovie) params.set("type", "movie");
  else {
    params.set("s", String(season || 1));
    params.set("e", String(episode || 1));
  }
  const out: Stream[] = [];
  try {
    const r = await providerContext.axios.get(`${MAIN_API}?${params}`, {
      headers: { "User-Agent": UA, Accept: "application/json" },
      timeout: 20000,
      signal,
    } as any);
    const d: any = r.data || {};
    if (d.available !== false) {
      const seen = new Set<string>();
      (d.sources || []).forEach((s: any, i: number) => {
        if (!s || !/^https?:\/\//.test(s.url || "") || seen.has(s.url)) return;
        seen.add(s.url);
        const q = String(s.quality || "1080").replace(/p$/i, "");
        out.push(
          mk(
            s.url,
            MAIN_REFERER,
            `Moonflix${(d.sources || []).length > 1 ? " " + (i + 1) : ""}`,
            q
          )
        );
      });
    }
  } catch (e) {
    console.log("[moonflix] main failed:", (e as any)?.message || e);
  }
  if (out.length) {
    await Promise.all(out.map((x) => pickWorkingHeaders(x, providerContext.axios)));
    return enrichHlsStreams(out, providerContext.axios);
  }
  try {
    const bp = new URLSearchParams({
      type: isMovie ? "movie" : "tv",
      tmdb: String(tmdbId),
    });
    if (!isMovie) {
      bp.set("s", String(season || 1));
      bp.set("e", String(episode || 1));
    }
    const r = await providerContext.axios.get(`${BACKUP_API}?${bp}`, {
      headers: { "User-Agent": UA, Accept: "application/json" },
      timeout: 20000,
      signal,
    } as any);
    const d: any = r.data || {};
    const u = d.m3u8 || (d.sources || []).find((s: any) => s && s.url)?.url;
    if (d.available !== false && /^https?:\/\//.test(u || ""))
      out.push(mk(u, BACKUP_REFERER, "Moonflix (Backup)", "1080"));
  } catch (e) {
    console.log("[moonflix] backup failed:", (e as any)?.message || e);
  }
  await Promise.all(out.map((x) => pickWorkingHeaders(x, providerContext.axios)));
  return enrichHlsStreams(out, providerContext.axios);
}
