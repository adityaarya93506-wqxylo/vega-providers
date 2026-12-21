// extractors/animesalt.ts
// AnimeSalt (animesalt.cx): anime, aksar multi-audio (Japanese/English/Hindi/Tamil/Telugu).
// title -> animesalt search -> episode/movie page -> playX player ka getVideo API -> HLS master.
// Abyss server jaan-bujh ke nahi liya (encrypted source, sirf abyss.to hostname par decrypt hota hai).
// Ye site datacenter IP ko 403 deti hai, isliye ye phone (app) ke IP se hi chalta hai.
import { ProviderContext, Stream } from "../types";
import { enrichHlsStreams } from "./hlsInfo";

const BASE = "https://animesalt.cx";
const UA =
  "Mozilla/5.0 (Linux; Android 13; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36";

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/&amp;/g, "&")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

function similarity(a: string, b: string): number {
  const A = new Set(norm(a).split(" ").filter(Boolean));
  const B = new Set(norm(b).split(" ").filter(Boolean));
  if (!A.size || !B.size) return 0;
  let common = 0;
  A.forEach((w) => {
    if (B.has(w)) common++;
  });
  return common / Math.max(A.size, B.size);
}

interface Candidate {
  title: string;
  link: string;
  type: "movie" | "series";
}

async function search(q: string, providerContext: ProviderContext): Promise<Candidate[]> {
  const { axios, cheerio } = providerContext;
  const r = await axios.get(`${BASE}/?s=${encodeURIComponent(q)}`, {
    headers: { "User-Agent": UA, Referer: `${BASE}/` },
    timeout: 15000,
    responseType: "text",
    transformResponse: [(d: any) => d],
  } as any);
  const $ = cheerio.load(String(r.data || ""));
  const seen = new Set<string>();
  const out: Candidate[] = [];
  $('a[href*="/series/"], a[href*="/movies/"]').each((_: number, a: any) => {
    const link = $(a).attr("href");
    if (!link || seen.has(link) || !link.startsWith(BASE)) return;
    const box = $(a).closest("li");
    const title = (box.find(".entry-title").first().text() || $(a).text())
      .replace(/\s+/g, " ")
      .trim();
    if (!title) return;
    seen.add(link);
    out.push({ title, link, type: link.includes("/movies/") ? "movie" : "series" });
  });
  return out;
}

export async function extractAnimesaltStreams({
  title,
  type,
  season,
  episode,
  providerContext,
}: {
  title: string;
  type: string;
  season?: number;
  episode?: number;
  providerContext: ProviderContext;
  signal?: AbortSignal;
}): Promise<Stream[]> {
  if (!title) return [];
  const isMovie = type === "movie";
  const { axios } = providerContext;
  try {
    // pehle poora title, na mile to pehle 3 shabd
    const queries = [title, title.split(/[:\-–]/)[0], title.split(" ").slice(0, 3).join(" ")].filter(
      (q, i, arr) => q && q.trim() && arr.indexOf(q) === i
    );
    let best: Candidate | null = null;
    let bestScore = 0;
    for (const q of queries) {
      const list = (await search(q.trim(), providerContext)).filter(
        (c) => c.type === (isMovie ? "movie" : "series")
      );
      for (const c of list) {
        const sc = similarity(title, c.title);
        if (sc > bestScore) {
          best = c;
          bestScore = sc;
        }
      }
      if (best && bestScore >= 0.99) break;
    }
    if (!best || bestScore < 0.6) return [];

    let pageUrl = best.link;
    if (!isMovie) {
      const slug = pageUrl.replace(/\/$/, "").split("/").pop();
      pageUrl = `${BASE}/episode/${slug}-${season || 1}x${episode || 1}/`;
    }
    const page = await axios.get(pageUrl, {
      headers: { "User-Agent": UA, Referer: `${BASE}/` },
      timeout: 15000,
      responseType: "text",
      transformResponse: [(d: any) => d],
    } as any);
    const m = String(page.data || "").match(
      /https:\/\/([a-z0-9.\-]+)\/video\/([a-f0-9]{32})/i
    );
    if (!m) return [];
    const [, host, id] = m;
    const r = await axios.post(
      `https://${host}/player/index.php?data=${id}&do=getVideo`,
      `hash=${id}&r=${encodeURIComponent(BASE + "/")}`,
      {
        headers: {
          "User-Agent": UA,
          Referer: `https://${host}/video/${id}`,
          "X-Requested-With": "XMLHttpRequest",
          "Content-Type": "application/x-www-form-urlencoded",
        },
        timeout: 15000,
      } as any
    );
    const d: any = typeof r.data === "string" ? JSON.parse(r.data) : r.data;
    const url: string = d?.hls ? d.securedLink || d.videoSource : "";
    if (!/^https?:\/\//.test(url || "")) return [];
    const stream: Stream = {
      server: "AnimeSalt",
      link: url,
      type: "m3u8",
      quality: "1080",
      headers: { "User-Agent": UA },
    };
    return await enrichHlsStreams([stream], axios);
  } catch (e) {
    console.log("[animesalt] failed:", (e as any)?.message || e);
    return [];
  }
}
