// extractors/vidly.ts
// Vidly embed player (vidly.pro) -> direct HLS. Next.js page ke andar m3u8 URL milta hai.
import { ProviderContext, Stream } from "../types";
import { enrichHlsStreams } from "./hlsInfo";

const BASE = "https://vidly.pro";
const UA =
  "Mozilla/5.0 (Linux; Android 13; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36";

export async function extractVidlyStreams({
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
    ? `/movie/${tmdbId}`
    : `/tv/${tmdbId}/${season || 1}/${episode || 1}`;
  try {
    const res = await providerContext.axios.get(`${BASE}${path}`, {
      headers: {
        "User-Agent": UA,
        Referer: "https://netmirror.live/",
        Accept: "text/html,*/*",
      },
      timeout: 24000,
      signal,
      responseType: "text",
      transformResponse: [(d: any) => d],
    } as any);
    const html = String(res.data || "")
      .replace(/\\\//g, "/")
      .replace(/\\u0026/g, "&");
    const urls = Array.from(
      new Set(html.match(/https?:\/\/[^"'\s<>\\]+?\.m3u8[^"'\s<>\\]*/g) || [])
    );
    if (!urls.length) return [];
    const headers = { "User-Agent": UA, Referer: `${BASE}/`, Origin: BASE };
    const list: Stream[] = urls.map((url, i) => ({
      server: urls.length > 1 ? `Vidly ${i + 1}` : "Vidly",
      link: url,
      type: "m3u8",
      quality: "1080",
      headers,
    }));
    return await enrichHlsStreams(list, providerContext.axios);
  } catch (e) {
    console.log("[vidly] failed:", (e as any)?.message || e);
    return [];
  }
}
