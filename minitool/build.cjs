"use strict";

const fs = require("node:fs/promises");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { build } = require("esbuild");

const root = path.resolve(__dirname, "..");
const output = path.join(__dirname, "dist");
const archive = path.join(__dirname, "cookie-box-minitool.zip");

function replace(html, original, value) {
  if (!html.includes(original)) throw new Error("Mobile template anchor missing: " + original);
  return html.replace(original, value);
}

async function main() {
  let html = await fs.readFile(path.join(root, "index.html"), "utf8");
  html = replace(html, '<html lang="zh-CN">', '<html lang="zh-CN" data-mini-tool>');
  html = replace(html, 'initial-scale=1"', 'initial-scale=1, viewport-fit=cover"');
  html = replace(html, '<main id="workspace">', '<main id="workspace" data-starting aria-busy="true">');
  html = replace(html, '<script defer src="art.js?v=independent-base-shape"></script>',
    '<style>.layer-handle { touch-action: none; } @media (min-width: 761px) { .mini-editor-bar { display: contents; } }</style>\n<link rel="stylesheet" href="./mobile.css" media="(max-width: 760px)">\n<script defer src="./mobile.js"></script>\n<script defer src="./art.js"></script>');
  html = html.replace(/\?v=[\w-]+/g, "");
  html = html.replace(/(src|href)="(?!\.\/|#)([^"]+)"/g, '$1="./$2"');
  html = replace(html, '<canvas id="scene"', '<p id="mini-startup" role="status">正在准备场景…</p>\n<canvas id="scene"');
  html = replace(html, '<p id="stage-hint"', [
    '<div id="mini-zoom-meter" aria-hidden="true" hidden>',
    '  <span class="mini-zoom-track"></span>',
    '  <span class="mini-zoom-value">100%</span>',
    '</div>',
    '<p id="stage-hint"'
  ].join("\n"));
  const tabs = html.match(/<div class="editor-tabs"[\s\S]*?<\/div>/);
  if (!tabs) throw new Error("Mobile tabs missing");
  html = replace(html, tabs[0], [
    '<div class="mini-editor-bar">',
    tabs[0],
    '  <button id="mini-detail-close" type="button" hidden aria-label="关闭详情">',
    '    <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m5 5 10 10M15 5 5 15"/></svg>',
    '  </button>',
    '</div>'
  ].join("\n"));
  html = replace(html, 'aria-label="上传素材">上传</button>', 'aria-label="制作素材，上传图片">制作素材</button>');
  html = replace(html, "下载PNG", "保存 PNG");
  html = replace(html, "下载GIF", "保存 GIF");
  html = replace(html, "</body>", [
    '<dialog id="export-preview" aria-label="导出预览">',
    '  <img alt="已导出的作品">',
    '  <p>请在小红书内打开以保存到相册。</p>',
    '  <button type="button">返回编辑</button>',
    '</dialog>',
    '</body>'
  ].join("\n"));

  await fs.rm(output, { recursive: true, force: true });
  await fs.mkdir(output, { recursive: true });
  await fs.writeFile(path.join(output, "index.html"), html);
  for (const source of ["art.js", "gif.js", "app.js", "minitool/mobile.js"]) {
    const code = await fs.readFile(path.join(root, source), "utf8");
    // Older Canvas implementations reject alpha hex colors in gradient stops.
    const contents = code.replace(/"#([\da-f]{8}|[\da-f]{4})"/gi, (_, hex) => {
      const digits = hex.length === 4 ? [...hex].map(digit => digit + digit).join("") : hex;
      const [red, green, blue, alpha] = digits.match(/../g).map(byte => parseInt(byte, 16));
      return `"rgba(${red},${green},${blue},${alpha / 255})"`;
    });
    await build({
      stdin: { contents, sourcefile: source },
      outfile: path.join(output, path.basename(source)),
      target: ["es2017", "chrome61"],
      define: { MINI_TOOL: "true" },
      minifySyntax: true,
      legalComments: "none"
    });
  }
  const threeLicense = await fs.readFile(path.join(root, "vendor/three/LICENSE"), "utf8");
  await build({
    entryPoints: [path.join(root, "frame-renderer.js")],
    outfile: path.join(output, "frame-renderer.js"),
    bundle: true,
    format: "iife",
    globalName: "miniToolFrameRenderer",
    target: ["es2017", "chrome61"],
    minify: true,
    banner: { js: `/*\n${threeLicense.trim()}\n*/` }
  });
  await fs.copyFile(path.join(root, "style.css"), path.join(output, "style.css"));
  await fs.copyFile(path.join(__dirname, "mobile.css"), path.join(output, "mobile.css"));

  const assets = path.join(root, "assets");
  const target = path.join(output, "assets");
  const artworkFolders = ["paper-diorama", "anime-diorama", "nabi-carnival", "examples"];
  await fs.mkdir(target, { recursive: true });
  for (const name of ["coin-favicon", "editor-tabs", "editor-tab-divider", "editor-footer-divider", "title-glyphs", "workspace-paper"]) {
    await fs.copyFile(path.join(assets, name + ".svg"), path.join(target, name + ".svg"));
  }
  await fs.copyFile(path.join(__dirname, "mobile-paper.svg"), path.join(target, "mobile-paper.svg"));
  for (const folder of artworkFolders) {
    const source = path.join(assets, folder);
    const destination = path.join(target, folder);
    await fs.mkdir(destination, { recursive: true });
    for (const name of await fs.readdir(source)) {
      if (!/^[a-z-]+\.png$/.test(name)) continue;
      await fs.copyFile(path.join(source, name), path.join(destination, name));
    }
  }
  // External macOS volumes can add AppleDouble sidecars when files are copied.
  for (const folder of [output, target, ...artworkFolders.map(name => path.join(target, name))]) {
    for (const name of await fs.readdir(folder)) {
      if (name.startsWith("._") || name === ".DS_Store") await fs.unlink(path.join(folder, name));
    }
  }
  await fs.rm(archive, { force: true });
  execFileSync("zip", ["-q", "-r", archive, ".", "-x", "._*", "*/._*", "*/.DS_Store", ".DS_Store"], { cwd: output });
  console.log(archive);
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
