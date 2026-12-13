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

function pine(ctx, x, y, size, light, dark) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size, size);
  path(ctx, "#453932", "M-3 1L-2-79H2L4 1Z");
  path(ctx, light, "M0-102L20-66L10-69L27-43L15-47L33-16Q15-11 0-14Q-17-10-32-16L-14-47L-26-43L-10-69L-19-66Z");
  path(ctx, dark, "M0-102L20-66L10-69L27-43L15-47L33-16Q15-11 0-14Z");
  ctx.restore();
}

function sampleLayers() {
  const sky = makeArt(368, 368, ctx => {
    const color = ctx.createLinearGradient(0, 0, 0, 368);
    color.addColorStop(0, "#6c8c81");
    color.addColorStop(.7, "#d9b891");
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 368, 368);
    oval(ctx, "#ecc48c", 236, 103, 45, 45);
    oval(ctx, "#f9da9e", 236, 103, 34, 34);
    const stars = [[43,53],[104,70],[157,45],[194,29],[301,57],[332,94],[62,109],[142,97],[277,130]];
    for (const [x,y] of stars) path(ctx, "#f9e5b6", `M${x} ${y-3}l1 2 2 1-2 1-1 2-1-2-2-1 2-1Z`);
    path(ctx, "#829787", "M0 180L57 119L126 189L194 131L250 187L310 120L368 173V368H0Z");
    path(ctx, "#607e72", "M0 227L80 158L143 221L213 165L289 220L340 177L368 194V368H0Z");
    path(ctx, "#4a6a5a", "M0 249L66 213L104 218L183 252L248 231L294 242L368 217V368H0Z");
    paperGrain(ctx, 368, 368, 4);
  });
  const woods = makeArt(356, 224, ctx => {
    path(ctx, "#7c906e", "M0 175Q57 155 107 177T214 174Q281 138 356 162V224H0Z");
    pine(ctx, 38, 190, 1.62, "#476958", "#325344");
    pine(ctx, 82, 194, 1.25, "#547963", "#40634f");
    pine(ctx, 315, 175, 1.36, "#486a54", "#335845");
    pine(ctx, 268, 178, .82, "#587962", "#466858");
    path(ctx, "#a3a47b", "M0 200Q70 184 120 208Q177 225 231 198Q297 173 356 196V224H0Z");
    const grass = [[23,210],[58,183],[103,215],[246,211],[290,192],[333,206]];
    for (const [x,y] of grass) {
      ctx.save();
      ctx.translate(x,y);
      path(ctx, "#536b50", "M0 0Q-6-2-8-8Q-2-7 0-3Q1-9 7-12Q7-5 2 0Z");
      ctx.restore();
    }
    paperGrain(ctx, 356, 224, 23);
  });
  const cabin = makeArt(143, 112, ctx => {
    oval(ctx, "#2e44384d", 75, 104, 63, 8);
    path(ctx, "#996146", "M17 59L51 26L114 53V100L67 108L17 94Z");
    path(ctx, "#bf8258", "M17 59L51 26L67 63V108L17 94Z");
    path(ctx, "#79503c", "M98 38V17L109 18V48Z");
    path(ctx, "#e1b184", "M97 17L111 18V22L97 21Z");
    path(ctx, "#4b4037", "M5 58L47 13L96 22L131 62L65 70L47 29L18 63Z");
    path(ctx, "#664737", "M47 13L96 22L131 62L65 70Z");
    path(ctx, "#9f6650", "M51 21L95 28L122 58L70 63Z");
    path(ctx, "#f2c27c", "M29 67L47 69V86L29 82Z");
    path(ctx, "#684d39", "M37 67L39 67V86L37 85ZM29 73L47 76V78L29 75Z");
    path(ctx, "#5e4536", "M78 76L96 73V102L78 105Z");
    oval(ctx, "#efbc7d", 91, 89, 1.4, 1.4);
    paperGrain(ctx, 143, 112, 91);
  });
  const meadow = makeArt(344, 137, ctx => {
    path(ctx, "#8b9767", "M0 61Q28 54 61 68Q89 85 137 95Q190 110 234 84Q291 49 344 56V137H0Z");
    path(ctx, "#607b55", "M0 87Q30 79 66 101Q89 117 125 116Q189 113 236 101Q286 79 344 84V137H0Z");
    path(ctx, "#c6b185", "M147 137Q189 112 202 102Q214 92 213 91L234 84Q247 94 228 107Q216 117 208 137Z");
    const flowers = [[31,94],[47,104],[56,85],[77,110],[282,96],[292,82],[313,100],[329,91],[105,117],[267,113]];
    for (const [x,y] of flowers) {
      ctx.save();
      ctx.translate(x,y);
      path(ctx, "#3e5e47", "M-1 8V-4H1V8ZM0 4Q-8 3-7-1Q-2-1 0 4ZM0 5Q5-2 8 1Q5 6 0 5Z");
      oval(ctx, "#eacb85", 0, -5, 3, 3);
      ctx.restore();
    }
    paperGrain(ctx, 344, 137, 155);
  });
  const fox = makeArt(104, 81, ctx => {
    oval(ctx, "#293b2947", 58, 73, 43, 6);
    path(ctx, "#b66c48", "M44 60Q26 75 5 60Q21 62 24 48Q33 31 50 47Z");
    path(ctx, "#ecddbb", "M5 60Q19 64 28 56L25 69Q13 67 5 60Z");
    path(ctx, "#b96d47", "M39 47Q45 33 63 38Q77 43 78 64Q76 73 58 73Q37 74 37 62Z");
    path(ctx, "#e1a16a", "M48 37L47 9L64 21Q71 18 80 22L94 11L92 42L101 52Q80 65 61 50Z");
    path(ctx, "#f0dbb7", "M49 36Q64 40 73 53Q85 41 99 48L103 52Q89 63 74 59Q62 53 49 36Z");
    path(ctx, "#a86654", "M51 16L53 31L61 24ZM91 17L83 25L89 32Z");
    oval(ctx, "#312e2a", 70, 38, 2, 2.6);
    oval(ctx, "#312e2a", 91, 38, 2, 2.6);
    oval(ctx, "#312e2a", 98, 51, 3.5, 2.4);
    paperGrain(ctx, 104, 81, 331);
  });
  const item = (art, name, x, y) => ({ art, name, x, y, width: art.width / 2, height: art.height / 2, scale: 1 });
  return [
    { name: "前景", position: .06, pieces: [item(meadow, "野花草坡", 0, 115), item(fox, "小狐狸", -62, 107)] },
    { name: "中景", position: .51, pieces: [item(woods, "松树林", 0, 72), item(cabin, "林间木屋", 32, 91)] },
    { name: "远景", position: .99, pieces: [{ ...item(sky, "夕阳与群山", 0, 0), width: 430 }] }
  ];
}

const frameFinishes = {
  paper: { light: .13, shadow: .42, gloss: 0 },
  clay: { light: .24, shadow: .32, gloss: 0 },
  metal: { light: .49, shadow: .68, gloss: .78 },
  plush: { light: .22, shadow: .44, gloss: 0 },
  resin: { light: .42, shadow: .39, gloss: .49 },
  fabric: { light: .14, shadow: .48, gloss: 0 }
};
const frameTextures = new Map();

function frameTexture(material) {
  if (frameTextures.has(material)) return frameTextures.get(material);
  const tile = document.createElement("canvas");
  tile.width = tile.height = 96;
  const brush = tile.getContext("2d");
  let seed = 31;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  if (material === "fabric") {
    for (let i = 0; i < 96; i += 4) {
      brush.fillStyle = "#ffffff32";
      brush.fillRect(i, 0, 1, 96);
      brush.fillRect(0, i, 96, 1);
      brush.fillStyle = "#2413073b";
      brush.fillRect(i + 2, 0, 1, 96);
      brush.fillRect(0, i + 2, 96, 1);
    }
  } else {
    const flecks = {
      paper: [1.2, 1, "#ffffff34", "#30211933"],
      clay: [3.8, 2.4, "#ffffff22", "#38231c24"],
      metal: [19, .45, "#ffffff32", "#14171436"],
      plush: [1.5, 6.5, "#ffffff60", "#26180e50"],
      resin: [1.2, 1.2, "#ffffff44", "#44393216"]
    };
    const [width, height, highlight, shadow] = flecks[material];
    for (let i = 0; i < 1400; i++) {
      const x = random() * 96;
      const y = random() * 96;
      brush.fillStyle = i % 2 ? highlight : shadow;
      brush.fillRect(x, y, width * random() + .3, height * random() + .3);
    }
  }
  frameTextures.set(material, tile);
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
