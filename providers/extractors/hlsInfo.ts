// extractors/hlsInfo.ts
// HLS master playlist se audio tracks (multi-audio) aur quality nikalta hai,
// taaki stream list me "5 audio" aur languages dikhein.
import { Stream } from "../types";

function attr(line: string, key: string): string {
  const m = line.match(new RegExp(`(?:^|,)${key}=("([^"]*)"|[^,]*)`));
  return m ? (m[2] !== undefined ? m[2] : m[1]) : "";
}

export async function enrichHlsStreams(
  streams: Stream[],
  axios: any,
  maxCount = 4
): Promise<Stream[]> {
  await Promise.all(
    streams.slice(0, maxCount).map(async (s) => {
      if (s.type !== "m3u8") return;
      try {
        const r = await axios.get(s.link, {
          headers: s.headers || {},
          timeout: 6000,
          responseType: "text",
          transformResponse: [(d: any) => d],
        });
        const t = String(r.data || "");
        if (!t.startsWith("#EXTM3U")) return;
        const names: string[] = [];
        const seen = new Set<string>();
        for (const line of t.split("\n")) {
          if (!line.startsWith("#EXT-X-MEDIA:") || !/TYPE=AUDIO/.test(line))
            continue;
          const name = attr(line, "NAME").replace(/^\d+\.\s*/, "").trim();
          if (!name || seen.has(name)) continue;
          seen.add(name);
          names.push(name);
        }
        const heights = Array.from(
          new Set(
            Array.from(t.matchAll(/RESOLUTION=\d+x(\d+)/g)).map((m) =>
              Number(m[1])
            )
          )
        ).sort((a, b) => b - a);
        if (names.length) {
          s.server = `${s.server} · ${names.length} audio`;
          s.tags = [
            names.length > 1 ? "Multi-audio" : "Audio",
            ...names.slice(0, 6),
          ];
        }
        if (heights.length) s.quality = String(heights[0]);
      } catch {
        /* info nahi mili to stream jaisa hai waisa rahe */
      }
    })
  );
  return streams;
}
