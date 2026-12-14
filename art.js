"use strict";

function makeArt(width, height, paint) {
  const art = document.createElement("canvas");
  art.width = width * 2;
  art.height = height * 2;
  const ctx = art.getContext("2d");
  ctx.scale(2, 2);
  paint(ctx);
  return art;
}

function path(ctx, color, data) {
  ctx.fillStyle = color;
  ctx.fill(new Path2D(data));
}

function oval(ctx, color, x, y, rx, ry) {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
}

function paperGrain(ctx, width, height, seed) {
  ctx.save();
  ctx.globalCompositeOperation = "source-atop";
  for (let index = 0; index < width * height / 3; index++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const x = seed % width;
    const y = (seed >>> 11) % height;
    ctx.fillStyle = index % 2 ? "#202c2519" : "#fffbe833";
    ctx.fillRect(x, y, 1, 1);
  }
  ctx.restore();
}

function basePresets() {
  const surface = (colors, seed, paint) => makeArt(480, 290, ctx => {
    const gradient = ctx.createLinearGradient(0, 0, 480, 290);
    colors.forEach((color, i) => gradient.addColorStop(i / (colors.length - 1), color));
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 480, 290);
    paint(ctx);
    paperGrain(ctx, 480, 290, seed);
  });
  return [
    {
      name: "草地", shape: "oval", color: "#929e63", edge: "#b6bd8c",
      texture: surface(["#c3ca86", "#9fa96c", "#899458"], 61, ctx => {
        oval(ctx, "#cdd49760", 154, 73, 127, 38);
        oval(ctx, "#657f5540", 340, 190, 98, 34);
        path(ctx, "#e1d3a478", "M145 290Q195 220 262 191T330 92Q344 73 384 56Q361 81 356 105Q358 165 291 208T209 290Z");
        for (const [x, y] of [[107,172],[176,206],[314,162],[373,219],[229,100],[309,240]]) {
          oval(ctx, "#f5e8ab", x, y, 3, 2);
          oval(ctx, "#6b8555", x + 6, y + 3, 2, 1);
        }
      })
    },
    {
      name: "沙洲", shape: "rounded", color: "#baa079", edge: "#dac39e",
      texture: surface(["#f1e1b7", "#d4b991", "#e4ca9e"], 24, ctx => {
        path(ctx, "#e9d7ab", "M0 209Q104 127 245 178T480 102V290H0Z");
        path(ctx, "#f6e7c0", "M0 235Q124 161 240 211T480 153V290H0Z");
      })
    },
    {
      name: "湖蓝", shape: "oval", color: "#618b89", edge: "#a1c2bc",
      texture: surface(["#c6e1d1", "#83b2a8", "#669a9b"], 82, ctx => {
        for (const [x, y, w] of [[125,88,70],[313,78,48],[375,194,54],[179,218,86],[232,155,38]]) {
          oval(ctx, "#edf7e850", x, y, w, 3);
          oval(ctx, "#edf7e83a", x + 18, y + 10, w * .55, 2);
        }
      })
    }
  ];
}

const surfaceMaterials = {
  paper: {
    name: "纸质", light: .13, shadow: .42, opacity: 1, reflection: 0,
    edgeWidth: 2, edgeColor: "#f5e5cd75", sideOpacity: 1
  },
  acrylic: {
    name: "亚克力", light: .38, shadow: .24, opacity: .43, reflection: .70,
    edgeWidth: 4, edgeColor: "#f5fcfff0", sideOpacity: .38
  },
  resin: {
    name: "树脂", light: .30, shadow: .36, opacity: .96, reflection: .46,
    edgeWidth: 5, edgeColor: "#fff4dcb8", sideOpacity: .93
  }
};

function paperTexture() {
  const tile = document.createElement("canvas");
  tile.width = tile.height = 96;
  paperGrain(tile.getContext("2d"), 96, 96, 31);
  return tile;
}

function builtInStickers() {
  const star = makeArt(88, 88, ctx => {
    const shape = "M44 5Q48 3 50 9L56 29L78 29Q86 29 83 36L65 51L72 73Q74 81 66 79L44 65L23 79Q15 82 17 73L23 51L6 37Q1 30 10 29L32 29L39 9Q40 6 44 5Z";
    ctx.strokeStyle = "#fff4d0";
    ctx.lineWidth = 6;
    ctx.lineJoin = "round";
    ctx.stroke(new Path2D(shape));
    path(ctx, "#f4bc50", shape);
    oval(ctx, "#593932", 35, 43, 2.3, 3.5);
    oval(ctx, "#593932", 53, 43, 2.3, 3.5);
    path(ctx, "#b36f37", "M38 49Q44 55 50 49Q48 58 44 57Q40 57 38 49Z");
    paperGrain(ctx, 88, 88, 21);
  });
  const cloud = makeArt(116, 72, ctx => {
    const shape = "M25 62Q5 61 5 46Q5 31 24 30Q29 11 47 10Q66 7 75 26Q83 19 94 25Q103 29 103 40Q114 44 110 55Q106 62 94 63Z";
    ctx.lineWidth = 7;
    ctx.strokeStyle = "#fffdf2";
    ctx.stroke(new Path2D(shape));
    path(ctx, "#a4c6ce", shape);
    path(ctx, "#d3e3dc", "M10 41Q16 31 28 33Q33 17 47 15Q62 12 71 30Q85 24 94 29L98 36Q78 29 71 36Q62 22 49 23Q36 23 31 40Q19 35 10 41Z");
    oval(ctx, "#57717c", 48, 44, 2, 2.7);
    oval(ctx, "#57717c", 65, 44, 2, 2.7);
    paperGrain(ctx, 116, 72, 58);
  });
  const surround = makeArt(512, 450, ctx => {
    const silhouette = new Path2D("M15 62Q3 24 39 14Q51 1 68 14Q113 7 157 15Q194 2 234 14Q282 3 322 15Q367 5 406 14Q445 2 464 13Q507 9 499 65Q511 94 497 125Q507 169 498 213Q509 251 497 292Q510 329 500 371Q511 422 475 435Q460 449 440 435Q396 448 359 434Q312 445 270 435Q227 446 182 434Q142 448 101 435Q73 448 47 436Q7 441 14 392Q3 355 15 316Q5 278 14 234Q4 192 15 154Q4 108 15 62Z M46 71Q46 46 71 46H441Q466 46 466 71V379Q466 404 441 404H71Q46 404 46 379Z");
    const shade = ctx.createLinearGradient(0, 0, 512, 450);
    shade.addColorStop(0, "#ffce81");
    shade.addColorStop(.5, "#ed985f");
    shade.addColorStop(1, "#cb644a");
    ctx.fillStyle = shade;
    ctx.fill(silhouette, "evenodd");
    ctx.strokeStyle = "#9e493e";
    ctx.lineWidth = 2;
    ctx.stroke(silhouette);
    ctx.fillStyle = "#fff0be";
    for (const y of [30, 420]) {
      for (let x = 70; x <= 450; x += 47) oval(ctx, "#fff0be", x, y, 3, 3);
    }
    for (const x of [30, 482]) {
      for (let y = 76; y <= 390; y += 50) oval(ctx, "#ffe4af", x, y, 3, 3);
    }
    paperGrain(ctx, 512, 450, 311);
  });
  return [
    { name: "暖光星星", art: star, width: 69, height: 69 },
    { name: "微笑云朵", art: cloud, width: 83, height: 52 },
    { name: "波浪装饰框", art: surround, width: 512, height: 450, surround: true }
  ];
}

const paperDioramaCutouts = [
  { id: "moomin", name: "姆明", height: 104 },
  { id: "snorkmaiden", name: "史诺奇小姐", height: 103 },
  { id: "pappa", name: "姆明爸爸", height: 116 },
  { id: "mamma", name: "姆明妈妈", height: 109 },
  { id: "snufkin", name: "史力奇", height: 111 },
  { id: "little-my", name: "小美", height: 67 },
  { id: "stinky", name: "史丁奇", height: 72 },
  { id: "groke", name: "莫兰", height: 161 },
  { id: "hemulen", name: "赫姆伦", height: 140 },
  { id: "mymble", name: "咪宝", height: 112 },
  { id: "hattifatteners", name: "电精灵三人组", height: 52 },
  { id: "stars", name: "手绘双星", height: 44, sticker: true }
];

function paperDioramaBacking() {
  return makeArt(608, 192, ctx => {
    const shade = ctx.createLinearGradient(0, 0, 0, 192);
    shade.addColorStop(0, "#141413");
    shade.addColorStop(1, "#252523");
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, 608, 192);
    paperGrain(ctx, 608, 192, 92);
  });
}

function paperDioramaPages() {
  const heading = makeArt(720, 100, ctx => {
    ctx.fillStyle = "#8d9a83";
    ctx.fillRect(0, 0, 720, 100);
    ctx.fillStyle = "#292a26";
    ctx.fillRect(0, 59, 720, 41);
    ctx.font = "600 32px Georgia, serif";
    ctx.fillText("DEPARTING THE ISLE.", 26, 45);
    ctx.font = "16px Georgia, serif";
    ctx.fillStyle = "#e7e8d8";
    ctx.fillText("A VOYAGE OF LOVE, COURAGE, AND RETURN", 28, 85);
    paperGrain(ctx, 720, 100, 41);
  });
  const notes = makeArt(680, 380, ctx => {
    ctx.fillStyle = "#8e9e87";
    ctx.fillRect(0, 0, 680, 380);
    ctx.fillStyle = "#e6e7d3";
    ctx.font = '24px "Songti SC", serif';
    ctx.fillText("没有比舒舒服服地待着", 38, 47);
    ctx.font = "12px Georgia, serif";
    ctx.fillText("NOTES FROM THE VALLEY", 40, 73);
    const entries = [
      ["姆明", ["对世界好奇，也喜欢归家。", "和朋友待在一起，", "就是一件很舒服的事。"]],
      ["史力奇", ["带一只背包，沿着水走。", "春天再回到山谷。"]],
      ["小美", ["想到什么，就去做什么。", "小小个子，也有大勇气。"]],
      ["山谷", ["风吹过草地，", "今天慢慢过。"]]
    ];
    entries.forEach(([name, lines], index) => {
      const x = 43 + index % 2 * 316;
      const y = 104 + Math.floor(index / 2) * 127;
      ctx.save();
      ctx.translate(x, y);
      ctx.strokeStyle = "#56634f";
      ctx.lineWidth = 1.2;
      ctx.stroke(new Path2D("M3 50Q1 9 47 7Q111 9 132 0Q149 13 211 8Q270 13 272 51Q275 97 219 103Q111 113 52 105Q6 100 3 50Z"));
      ctx.fillStyle = "#303c2e";
      ctx.font = 'bold 17px "Songti SC", serif';
      ctx.fillText(name, 22, 34);
      ctx.font = '14px "Songti SC", serif';
      lines.forEach((line, row) => ctx.fillText(line, 22 + row * 2, 56 + row * 16));
      ctx.restore();
    });
    paperGrain(ctx, 680, 380, 132);
  });
  return [{ name: "书页标题条", art: heading, width: 584, height: 81, sticker: true },
    { name: "鼠尾草绿手记页", art: notes, width: 330, height: 184 }];
}
