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
  if (out.length) return enrichHlsStreams(out, providerContext.axios);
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
  return enrichHlsStreams(out, providerContext.axios);
}
