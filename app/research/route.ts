import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { cookies } from "next/headers";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/* Serve the research exhibit as a real page inside the TapeFly app. The
   original demo is a full-viewport document with its own canvases and scroll
   choreography, so it must not be nested in an iframe or the main site shell. */
export async function GET() {
  const source = await readFile(
    join(process.cwd(), "public", "research-app", "demo", "index.html"),
    "utf8",
  );
  const lang = (await cookies()).get("tapefly.lang")?.value === "zh" ? "zh" : "en";

  const html = source
    .replace('<html lang="zh-CN">', `<html lang="${lang === "zh" ? "zh-CN" : "en"}" data-research-lang="${lang}">`)
    .replaceAll('href="style.css"', 'href="/research-app/demo/style.css"')
    .replaceAll('href="rig.html"', 'href="/research/rig"')
    .replaceAll('src="gds.png"', 'src="/research-app/demo/gds.png"')
    .replaceAll('src="../compiler/flyone.js"', 'src="/research-app/compiler/flyone.js"')
    .replaceAll('src="data.js"', 'src="/research-app/demo/data.js"')
    .replaceAll('src="config.js"', 'src="/research-app/demo/config.js"')
    .replaceAll('src="app.js"', 'src="/research-app/demo/app.js"')
    .replaceAll('src="bench.js"', 'src="/research-app/demo/bench.js"')
    .replace(
      '<span class="beat"',
      `<button type="button" class="lang-switch" id="researchLang">${lang === "en" ? "中文" : "EN"}</button><span class="beat"`,
    )
    .replace(
      '<script src="/research-app/compiler/flyone.js"></script>',
      '<script src="/research-app/demo/i18n.js"></script>\n<script src="/research-app/compiler/flyone.js"></script>',
    )
    .replace("<title>", `<title>${lang === "en" ? "Research · Fruit Fly 1" : "科研 · 果蝇 1 号"}</title><title>`)
    .replace("<title>果蝇 1 号 · 不是你的芯片，就不是你的果蝇</title>", "");

  return new Response(html, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "public, max-age=0, must-revalidate",
    },
  });
}
