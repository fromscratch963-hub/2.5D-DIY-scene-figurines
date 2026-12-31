import * as THREE from "./vendor/three/three.module.min.js";

const segments = 10;
const textureUnits = 128;

function roundedLoop(halfWidth, halfHeight, radius) {
  return [[1, 1], [-1, 1], [-1, -1], [1, -1]].flatMap(([sx, sy], quadrant) =>
    Array.from({ length: segments + 1 }, (_, step) => {
      const angle = (quadrant + step / segments) * Math.PI / 2;
      const nx = Math.cos(angle);
      const ny = Math.sin(angle);
      return [sx * (halfWidth - radius) + radius * nx,
        sy * (halfHeight - radius) + radius * ny, nx, ny];
    }));
}

function openFrameGeometry(bars) {
  const positions = [];
  const uv = [];
  const geometry = new THREE.BufferGeometry();
  for (const [left, top, right, bottom, front, back] of bars) {
    const box = new THREE.BoxGeometry(right - left, bottom - top, back - front);
    box.translate((left + right) / 2, -(top + bottom) / 2, -(front + back) / 2);
    for (const { start, count, materialIndex } of box.groups) {
      const face = materialIndex >= 4;
      const horizontal = materialIndex === 2 || materialIndex === 3;
      geometry.addGroup(positions.length / 3, count, face ? 0 : 1);
      for (let i = start; i < start + count; i++) {
        const index = box.index.getX(i);
        const position = box.attributes.position;
        const x = position.getX(index);
        const y = position.getY(index);
        const z = position.getZ(index);
        positions.push(x, y, z);
        uv.push((face || horizontal ? x : z) / textureUnits, (horizontal ? z : y) / textureUnits);
      }
    }
    box.dispose();
  }
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geometry.computeVertexNormals();
  return geometry;
}

function frameGeometry({ width, height, depth, material }, rim) {
  const resin = material === "resin";
  const bevel = resin ? 8 : 1.1;
  const bevelSteps = resin ? 12 : 3;
  const outerRadius = resin ? 20 : 3.4;
  const innerRadius = resin ? 12 : 2.1;
  const positions = [];
  const normals = [];
  const uv = [];
  const indices = [];
  const geometry = new THREE.BufferGeometry();
  const perimeterSize = 4 * (segments + 1);

  function strip(rows, slot, flip, face) {
    const first = positions.length / 3;
    const indexStart = indices.length;
    for (const { loop, z, radial, forward } of rows) {
      let distance = 0;
      for (let i = 0; i <= perimeterSize; i++) {
        const [x, y, nx, ny] = loop[i % perimeterSize];
        if (i) {
          const [px, py] = loop[i - 1];
          distance += Math.hypot(x - px, y - py);
        }
        positions.push(x, y, z);
        normals.push(nx * radial, ny * radial, forward);
        if (face) uv.push(x / textureUnits, y / textureUnits);
        else uv.push(distance / textureUnits, -z / textureUnits);
      }
    }
    const stride = perimeterSize + 1;
    for (let row = 0; row < rows.length - 1; row++) {
      for (let i = 0; i < perimeterSize; i++) {
        const a = first + row * stride + i;
        const b = a + 1;
        const c = b + stride;
        const d = a + stride;
        if (flip) indices.push(a, d, b, b, d, c);
        else indices.push(a, b, d, b, c, d);
      }
    }
    geometry.addGroup(indexStart, indices.length - indexStart, slot);
  }

  function profile(inner) {
    const sign = inner ? -1 : 1;
    const wall = inner ? rim : 0;
    const radius = inner ? innerRadius : outerRadius;
    const samples = Array.from({ length: bevelSteps + 1 }, (_, i) => {
      const angle = Math.PI * i / (2 * bevelSteps);
      const inset = bevel * (1 - Math.cos(angle));
      return {
        loop: roundedLoop(width / 2 - wall - sign * inset,
          height / 2 - wall - sign * inset, radius - sign * inset),
        z: bevel * (Math.sin(angle) - 1),
        radial: sign * Math.cos(angle),
        forward: Math.sin(angle)
      };
    });
    const back = samples.slice().reverse().map(row => ({
      ...row, z: -depth - row.z, forward: -row.forward
    }));
    return [...back, ...samples];
  }

  const outside = profile(false);
  const inside = profile(true);
  strip(outside, 1, false, false);
  strip(inside, 1, true, false);
  strip([outside.at(-1), inside.at(-1)], 0, false, true);
  strip([outside[0], inside[0]], 0, true, true);
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(indices);
  return geometry;
}

function boardLoop(base, inset) {
  const w = base.width / 2 - inset;
  const h = base.depth / 2 - inset;
  if (base.shape !== "oval") {
    return roundedLoop(w, h, Math.min(base.width, base.depth) * .16 - inset);
  }
  return Array.from({ length: 128 }, (_, index) => {
    const angle = index * Math.PI / 64;
    const x = Math.cos(angle);
    const y = Math.sin(angle);
    const length = Math.hypot(x / w, y / h);
    return [w * x, h * y, x / w / length, y / h / length];
  });
}

function boardFace(base, inset, z) {
  const positions = [0, 0, z];
  const uv = [.5, .5];
  const indices = [];
  const loop = boardLoop(base, inset);
  loop.forEach(([x, y], index) => {
    positions.push(x, y, z);
    uv.push(x / base.width + .5, y / base.depth + .5);
    indices.push(0, index + 1, (index + 1) % loop.length + 1);
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry.rotateX(-Math.PI / 2);
}

function boardEdge(base, bevel) {
  const positions = [];
  const normals = [];
  const uv = [];
  const indices = [];
  const steps = 8;
  const upper = Array.from({ length: steps + 1 }, (_, index) => {
    const angle = Math.PI * index / (2 * steps);
    const inset = bevel * (1 - Math.cos(angle));
    return {
      points: boardLoop(base, inset),
      z: bevel * (Math.sin(angle) - 1),
      radial: Math.cos(angle),
      forward: Math.sin(angle)
    };
  });
  const lower = upper.slice().reverse().map(row => ({
    ...row, z: -base.thickness - row.z, forward: -row.forward
  }));
  const rows = [...lower, ...upper];
  const count = rows[0].points.length;
  let distance = 0;
  const reference = boardLoop(base, 0);
  const u = [...reference, reference[0]].map(([x, y], index) => {
    if (index) {
      const [px, py] = reference[index - 1];
      distance += Math.hypot(x - px, y - py);
    }
    return distance / textureUnits;
  });
  rows.forEach(({ points, z, radial, forward }, row) => {
    for (let i = 0; i <= count; i++) {
      const [x, y, nx, ny] = points[i % count];
      positions.push(x, y, z);
      normals.push(nx * radial, ny * radial, forward);
      uv.push(u[i], -z / textureUnits);
      if (row === rows.length - 1 || i === count) continue;
      const a = row * (count + 1) + i;
      const b = a + count + 1;
      indices.push(a, a + 1, b, a + 1, b + 1, b);
    }
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(indices);
  return geometry.rotateX(-Math.PI / 2);
}

function fiberMap(cutEdge) {
  const tile = document.createElement("canvas");
  tile.width = tile.height = 256;
  const brush = tile.getContext("2d");
  let seed = cutEdge ? 83 : 31;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const pixels = brush.createImageData(tile.width, tile.height);
  for (let y = 0; y < tile.height; y++) {
    const ply = cutEdge ? Math.sin(y * Math.PI / 4) * 9 : 0;
    for (let x = 0; x < tile.width; x++) {
      const i = (y * tile.width + x) * 4;
      const tone = Math.round(224 + ply + (random() - .5) * 20);
      pixels.data.set([tone, tone, tone, 255], i);
    }
  }
  brush.putImageData(pixels, 0, 0);
  for (let i = 0; i < 1700; i++) {
    const x = random() * tile.width;
    const y = random() * tile.height;
    const length = .5 + random() * (cutEdge ? 7 : 3);
    brush.strokeStyle = i % 2 ? "rgba(255, 252, 247, .416)" : "rgba(116, 105, 81, .267)";
    brush.lineWidth = .45 + random() * .5;
    brush.beginPath();
    brush.moveTo(x, y);
    brush.lineTo(x + length, y + (random() - .5) * (cutEdge ? .5 : 4));
    brush.stroke();
  }
  const map = new THREE.CanvasTexture(tile);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 4;
  return map;
}

function studioEnvironment(renderer) {
  const studio = new THREE.Scene();
  studio.background = new THREE.Color().setRGB(.42, .42, .42);
  const cards = [
    { position: [-420, 480, 540], size: [620, 340], color: [5.2, 4.8, 4.4] },
    { position: [460, 165, 380], size: [190, 540], color: [2.5, 2.85, 3.2] },
    { position: [0, 610, -470], size: [550, 220], color: [3.0, 3.3, 3.6] }
  ];
  for (const { position, size, color } of cards) {
    const card = new THREE.Mesh(new THREE.PlaneGeometry(...size),
      new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(...color), side: THREE.DoubleSide }));
    card.position.set(...position);
    card.lookAt(0, 0, 0);
    studio.add(card);
  }
  const pmrem = new THREE.PMREMGenerator(renderer);
  const environment = pmrem.fromScene(studio, .015, 1, 1800);
  pmrem.dispose();
  for (const card of studio.children) {
    card.geometry.dispose();
    card.material.dispose();
  }
  return environment;
}

export function createSceneRenderer(context) {
  const renderer = new THREE.WebGLRenderer({ canvas: context?.canvas, context, alpha: true, antialias: true, preserveDrawingBuffer: true });
  renderer.setClearColor(0, 0);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  const scene = new THREE.Scene();
  const environment = studioEnvironment(renderer);
  scene.environment = environment.texture;
  scene.environmentIntensity = 1.05;
  const key = new THREE.DirectionalLight(0xffeedf, 1.1);
  key.position.set(-380, 500, 500);
  scene.add(key);
  const fill = new THREE.DirectionalLight(0xf0f5ff, .62);
  fill.position.set(490, 130, 280);
  scene.add(fill);
  const ambient = new THREE.HemisphereLight(0xf3f9ff, 0xd1b8a1, 1.05);
  scene.add(ambient);
  const boardScene = new THREE.Scene();
  boardScene.environment = scene.environment;
  boardScene.environmentIntensity = scene.environmentIntensity;
  const boardKeyLight = key.clone();
  boardScene.add(boardKeyLight, fill.clone(), ambient.clone());
  const paperFace = fiberMap(false);
  const paperCut = fiberMap(true);
  const paperMaterials = [paperFace, paperCut].map((bumpMap, index) => {
    const map = bumpMap.clone();
    map.colorSpace = THREE.SRGBColorSpace;
    map.needsUpdate = true;
    return new THREE.MeshPhysicalMaterial({
      map, bumpMap, bumpScale: index ? .24 : .18,
      roughness: .93, specularIntensity: .22, sheen: .12,
      sheenRoughness: 1, sheenColor: 0xe8d8bd
    });
  });
  const resinMaterial = new THREE.MeshPhysicalMaterial({
    roughness: .29, metalness: 0, clearcoat: .68, clearcoatRoughness: .23,
    specularIntensity: .78, ior: 1.47
  });
  const mesh = new THREE.Mesh();
  scene.add(mesh);
  const print = document.createElement("canvas");
  const printMap = new THREE.CanvasTexture(print);
  printMap.colorSpace = THREE.SRGBColorSpace;
  printMap.anisotropy = 8;
  const printMaterials = {
    paper: new THREE.MeshPhysicalMaterial({
      map: printMap, bumpMap: paperFace, bumpScale: .11,
      roughness: .95, specularIntensity: .16
    }),
    acrylic: new THREE.MeshBasicMaterial({
      map: printMap, transparent: true, toneMapped: false, depthWrite: false
    }),
    resin: new THREE.MeshPhysicalMaterial({
      map: printMap, roughness: .32, clearcoat: .66, clearcoatRoughness: .25, ior: 1.47
    })
  };
  const acrylicEdge = new THREE.MeshPhysicalMaterial({
    color: 0xe1f2ef, roughness: .13, clearcoat: 1, clearcoatRoughness: .09,
    ior: 1.49, transparent: true, opacity: .46, depthWrite: false
  });
  // Polished acrylic stays clearer head-on and reflects more at grazing angles.
  acrylicEdge.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace("#include <opaque_fragment>", `
      float grazing = pow(1.0 - clamp(normal.z, 0.0, 1.0), 2.0);
      diffuseColor.a *= mix(0.42, 1.35, grazing);
      #include <opaque_fragment>
    `);
  };
  const acrylicCoat = acrylicEdge.clone();
  acrylicCoat.onBeforeCompile = acrylicEdge.onBeforeCompile;
  acrylicCoat.opacity = .11;
  const paperBoardEdge = paperMaterials[1].clone();
  const resinBoardEdge = resinMaterial.clone();
  const boardEdges = { paper: paperBoardEdge, acrylic: acrylicEdge, resin: resinBoardEdge };
  const edgeMesh = new THREE.Mesh();
  const printMesh = new THREE.Mesh();
  const coatMesh = new THREE.Mesh(undefined, acrylicCoat);
  printMesh.renderOrder = 1;
  edgeMesh.renderOrder = 2;
  coatMesh.renderOrder = 3;
  boardScene.add(edgeMesh, printMesh, coatMesh);
  let boardKey = "";
  let printKey;
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 2200);
  const basis = new THREE.Matrix4();
  const perspectiveWarp = new THREE.Matrix4();
  const viewWarp = new THREE.Matrix4();
  const right = new THREE.Vector3();
  const up = new THREE.Vector3();
  const back = new THREE.Vector3();
  const occluders = new Map();
  let geometryKey = "";

  function updateOccluders(layers, frame, rim, projection) {
    const w = frame.width - rim * 2;
    const h = frame.height - rim * 2;
    const { cosYaw, sinYaw, cosPitch, sinPitch, perspectiveStrength } = projection;
    const active = new Set();
    for (const layer of layers) {
      active.add(layer.key);
      let entry = occluders.get(layer.key);
      if (!entry) {
        const mask = document.createElement("canvas");
        const map = new THREE.CanvasTexture(mask);
        const material = new THREE.MeshBasicMaterial({ map, alphaTest: .40, colorWrite: false });
        const plane = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material);
        plane.renderOrder = -1;
        scene.add(plane);
        entry = { mask, map, plane };
        occluders.set(layer.key, entry);
      }
      const { mask, map, plane } = entry;
      const pieces = layer.pieces;
      // Back-project the front opening onto this layer. Artwork clipped from the
      // 2D preview must not punch through the frame in the depth pass.
      const openingScale = 1 + layer.z * perspectiveStrength;
      const openingX = -layer.z * sinYaw / cosYaw + w * (1 - openingScale) / 2;
      const openingY = layer.z * sinPitch / (cosYaw * cosPitch) + h * (1 - openingScale) / 2;
      const changed = mask.width !== w || mask.height !== h ||
        openingX !== entry.openingX || openingY !== entry.openingY || openingScale !== entry.openingScale ||
        pieces.length !== entry.pieces?.length ||
        pieces.some(({ art, x, y, width, height }, i) => {
          const previous = entry.pieces[i];
          return art !== previous.art || x !== previous.x || y !== previous.y ||
            width !== previous.width || height !== previous.height;
        });
      if (changed) {
        if (mask.width !== w) mask.width = w;
        if (mask.height !== h) mask.height = h;
        const ctx = mask.getContext("2d");
        ctx.clearRect(0, 0, w, h);
        ctx.save();
        ctx.beginPath();
        ctx.rect(openingX, openingY, w * openingScale, h * openingScale);
        ctx.clip();
        for (const { art, x, y, width, height } of pieces) {
          ctx.drawImage(art, w / 2 + x, h / 2 + y, width, height);
        }
        ctx.restore();
        entry.openingX = openingX;
        entry.openingY = openingY;
        entry.openingScale = openingScale;
        entry.pieces = pieces;
        map.needsUpdate = true;
      }
      plane.scale.set(w, h, 1);
      plane.position.z = -layer.z;
    }
    for (const [key, { plane, map }] of occluders) {
      if (active.has(key)) continue;
      scene.remove(plane);
      plane.geometry.dispose();
      plane.material.dispose();
      map.dispose();
      occluders.delete(key);
    }
  }

  function renderPass(pass, width, height, projection) {
    const { scale, centerX, centerY, cosYaw, sinYaw, cosPitch, sinPitch, perspectiveStrength } = projection;
    // Match the editor's orthographic basis and top-left screen origin.
    right.set(cosYaw, 0, -sinYaw);
    up.set(-sinYaw * sinPitch, cosPitch, -cosYaw * sinPitch);
    back.crossVectors(right, up);
    camera.position.copy(back).multiplyScalar(1000);
    camera.quaternion.setFromRotationMatrix(basis.makeBasis(right, up, back));
    camera.left = -centerX / scale;
    camera.right = (width - centerX) / scale;
    camera.top = centerY / scale;
    camera.bottom = (centerY - height) / scale;
    camera.updateProjectionMatrix();
    if (perspectiveStrength) {
      // World z is the negative of the editor's depth coordinate.
      perspectiveWarp.identity();
      perspectiveWarp.elements[11] = -perspectiveStrength;
      camera.updateMatrixWorld();
      viewWarp.copy(camera.matrixWorldInverse).multiply(perspectiveWarp).multiply(camera.matrixWorld);
      camera.projectionMatrix.multiply(viewWarp);
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    }
    const canvas = renderer.domElement;
    if (canvas.width !== width || canvas.height !== height) renderer.setSize(width, height, false);
    renderer.render(pass, camera);
    return canvas;
  }

  function updatePrint(base) {
    const source = base.art || base.texture;
    const dimensions = [base.width, base.depth, base.color, base.material].join("/");
    if (printKey?.source === source && printKey.dimensions === dimensions) return;
    printKey = { source, dimensions };
    const scale = 1024 / Math.max(base.width, base.depth);
    print.width = Math.round(base.width * scale);
    print.height = Math.round(base.depth * scale);
    const ctx = print.getContext("2d");
    if (base.material !== "acrylic") {
      ctx.fillStyle = base.color;
      ctx.fillRect(0, 0, print.width, print.height);
    }
    if (source) {
      const fit = Math.max(print.width / source.width, print.height / source.height);
      const w = source.width * fit;
      const h = source.height * fit;
      ctx.drawImage(source, (print.width - w) / 2, (print.height - h) / 2, w, h);
    }
    printMap.needsUpdate = true;
  }

  return {
    drawFrame(width, height, projection, frame, rim, layers, ray, drawBacking, bars) {
      if (renderer.getContext().isContextLost()) return null;
      const nextKey = [frame.width, frame.height, frame.depth, rim, frame.material, frame.openSides, frame.openTop].join("/");
      if (nextKey !== geometryKey) {
        mesh.geometry.dispose();
        mesh.geometry = bars ? openFrameGeometry(bars) : frameGeometry(frame, rim);
        mesh.material = frame.material === "paper" ? paperMaterials : [resinMaterial, resinMaterial];
        geometryKey = nextKey;
      }
      if (frame.material === "paper") {
        paperMaterials[0].color.set(frame.color);
        paperMaterials[1].color.set(frame.color).lerp(new THREE.Color(0xb89c77), .29).multiplyScalar(.84);
      } else {
        resinMaterial.color.set(frame.color);
      }
      key.position.set(-ray.x, ray.y, 1).multiplyScalar(700);
      const hasArtwork = layers.some(layer => layer.pieces.length);
      updateOccluders(hasArtwork ? layers : [], frame, rim, projection);
      if (hasArtwork) {
        // The depth-only masks can reveal art but cannot supply its color.
        // Copy an intact frame before reusing the WebGL canvas for the depth pass.
        for (const { plane } of occluders.values()) plane.visible = false;
        try {
          drawBacking(renderPass(scene, width, height, projection));
        } finally {
          for (const { plane } of occluders.values()) plane.visible = true;
        }
      }
      return renderPass(scene, width, height, projection);
    },

    drawBase(width, height, projection, base, ray) {
      if (renderer.getContext().isContextLost()) return null;
      const acrylic = base.material === "acrylic";
      const nextKey = [base.width, base.depth, base.thickness, base.shape, base.material].join("/");
      if (nextKey !== boardKey) {
        const bevel = base.material === "paper" ? .22 :
          Math.min(base.thickness * .32, acrylic ? 1.5 : 4.5);
        edgeMesh.geometry.dispose();
        printMesh.geometry.dispose();
        coatMesh.geometry.dispose();
        edgeMesh.geometry = boardEdge(base, bevel);
        const inset = acrylic ? Math.max(5.5, bevel + 3) : bevel;
        // Keep the print just under the clear front surface, with a bare rim.
        printMesh.geometry = boardFace(base, inset, acrylic ? -Math.min(2.4, base.thickness * .25) : 0);
        coatMesh.visible = acrylic;
        if (acrylic) coatMesh.geometry = boardFace(base, bevel, 0);
        edgeMesh.material = boardEdges[base.material];
        printMesh.material = printMaterials[base.material];
        boardKey = nextKey;
      }
      paperBoardEdge.color.set(base.edge).lerp(new THREE.Color(0xc4a580), .55);
      resinBoardEdge.color.set(base.color);
      boardKeyLight.position.set(-ray.x, ray.y, 1).multiplyScalar(700);
      updatePrint(base);
      return renderPass(boardScene, width, height, projection);
    }
  };
}
