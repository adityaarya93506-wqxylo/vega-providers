// extractors/nitno.ts
// Nitno (Vidout) player: links ek public GitHub data repo se aate hain. Sirf kuch titles ke liye hote hain.
import { ProviderContext, Stream } from "../types";
import { enrichHlsStreams } from "./hlsInfo";

const DATA = "https://raw.githubusercontent.com/Watchout2025/api/refs/heads/main";
const REFERER = "https://vidout.pages.dev/";
const UA =
  "Mozilla/5.0 (Linux; Android 13; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36";

async function getText(
  axios: any,
  url: string,
  timeout = 8000
): Promise<string | null> {
  try {
    const r = await axios.get(url, {
      headers: { "User-Agent": UA },
      timeout,
      responseType: "text",
      transformResponse: [(d: any) => d],
    });
    return String(r.data || "").trim();
  } catch (e: any) {
    if (e?.response?.status === 404) return null;
    throw e;
  }
}

function usable(u: string): boolean {
  if (!/^https?:\/\//.test(u || "") || u.includes("#")) return false;
  const l = u.toLowerCase();
  if (l.endsWith(".txt") && !["/hls3/", "/hls/", "/play"].some((x) => l.includes(x)))
    return false;
  return true;
}

export async function extractNitnoStreams({
  tmdbId,
  season,
  episode,
  type,
  providerContext,
}: {
  tmdbId: string;
  season?: number;
  episode?: number;
  type: string;
  providerContext: ProviderContext;
  signal?: AbortSignal;
}): Promise<Stream[]> {
  const axios = providerContext.axios;
  try {
    let link: string | null | undefined;
    if (type === "movie") {
      link = await getText(axios, `${DATA}/hls/movie/${tmdbId}`);
    } else {
      const raw = await getText(
        axios,
        `${DATA}/hls/tv/${tmdbId}/S${season || 1}.json`
      );
      if (!raw) return [];
      try {
        link = JSON.parse(raw)[String(episode || 1)];
      } catch {
        return [];
      }
    }
    link = (link || "").trim();
    if (!usable(link)) return [];

    if (link.includes("/hls3/")) {
      try {
        const ev = await getText(axios, `${DATA}/evdomain.txt`, 3000);
        const evo = new URL(ev || "").origin;
        const u = new URL(link);
        link = evo + link.slice(u.origin.length);
      } catch {
        /* purana domain hi rehne do */
      }
    }

    const stream: Stream = {
      server: "Nitno",
      link,
      type: "m3u8",
      quality: "1080",
      headers: {
        "User-Agent": UA,
        Referer: REFERER,
        Origin: REFERER.replace(/\/$/, ""),
      },
    };
    return await enrichHlsStreams([stream], axios);
  } catch (e) {
    console.log("[nitno] failed:", (e as any)?.message || e);
    return [];
  }
}
