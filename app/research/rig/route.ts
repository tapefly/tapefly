import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { cookies } from "next/headers";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET() {
  const source = await readFile(
    join(process.cwd(), "public", "research-app", "demo", "rig.html"),
    "utf8",
  );
  const lang = (await cookies()).get("tapefly.lang")?.value === "zh" ? "zh" : "en";

  const html = source
    .replace('<html lang="zh-CN">', `<html lang="${lang === "zh" ? "zh-CN" : "en"}" data-research-lang="${lang}">`)
    .replaceAll('href="rig.css"', 'href="/research-app/demo/rig.css"')
    .replaceAll('href="index.html"', 'href="/research"')
    .replaceAll('src="../compiler/flyone.js"', 'src="/research-app/compiler/flyone.js"')
    .replaceAll('src="data.js"', 'src="/research-app/demo/data.js"')
    .replaceAll('src="rig.js"', 'src="/research-app/demo/rig.js"')
    .replace(
      '<script src="/research-app/compiler/flyone.js"></script>',
      '<script src="/research-app/demo/i18n.js"></script>\n<script src="/research-app/compiler/flyone.js"></script>',
    )
    .replace(
      '<p class="status" id="status"></p>',
      `<p class="status" id="status"></p><button type="button" class="lang-switch" id="researchLang">${lang === "en" ? "中文" : "EN"}</button>`,
    )
    .replace(
      "<title>",
      `<title>${lang === "en" ? "Research rig · Fruit Fly 1" : "开放实验台 · 果蝇 1 号"}</title><title>`,
    )
    .replace("<title>开放实验台 · 果蝇 1 号</title>", "");

  return new Response(html, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "public, max-age=0, must-revalidate",
    },
  });
}
