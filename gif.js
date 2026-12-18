"use strict";

const exportAlphaThreshold = 8;

function encodeSceneGif(width, height, frames, delay) {
  const chunks = [];
  const bytes = (...values) => chunks.push(Uint8Array.from(values));
  const word = value => [value & 255, value >> 8];
  bytes(71, 73, 70, 56, 57, 97, ...word(width), ...word(height), 247, 0, 0);

  const { palette, indices } = sceneGifPalette(frames);
  chunks.push(palette);
  if (frames.length > 1) {
    bytes(33, 255, 11, ...new TextEncoder().encode("NETSCAPE2.0"), 3, 1, 0, 0, 0);
  }
  for (const pixels of frames) {
    bytes(33, 249, 4, 9, ...word(delay), 0, 0);
    bytes(44, 0, 0, 0, 0, ...word(width), ...word(height), 0, 8);
    let block = new Uint8Array(256);
    let blockSize = 0;
    let pending = 0;
    let bitCount = 0;
    function writeByte(value) {
      block[++blockSize] = value;
      if (blockSize === 255) {
        block[0] = blockSize;
        chunks.push(block);
        block = new Uint8Array(256);
        blockSize = 0;
      }
    }
    function writeCode(code) {
      pending |= code << bitCount;
      bitCount += 9;
      while (bitCount >= 8) {
        writeByte(pending & 255);
        pending >>= 8;
        bitCount -= 8;
      }
    }
    const dictionary = new Map();
    let nextCode = 258;
    let prefix = -1;
    writeCode(256);
    for (let offset = 0; offset < pixels.length; offset += 4) {
      const index = pixels[offset + 3] < exportAlphaThreshold ? 0 : indices[gifColorKey(pixels, offset)];
      const key = prefix * 256 + index;
      if (prefix < 0) {
        prefix = index;
      } else if (dictionary.has(key)) {
        prefix = dictionary.get(key);
      } else {
        writeCode(prefix);
        if (nextCode === 510) {
          writeCode(256);
          dictionary.clear();
          nextCode = 258;
        } else {
          dictionary.set(key, nextCode++);
        }
        prefix = index;
      }
    }
    writeCode(prefix);
    writeCode(257);
    if (bitCount) writeByte(pending & 255);
    if (blockSize) {
      block[0] = blockSize;
      chunks.push(block.subarray(0, blockSize + 1));
    }
    bytes(0);
  }
  bytes(59);
  return new Blob(chunks, { type: "image/gif" });
}

function gifColorKey(pixels, offset) {
  return ((pixels[offset] >> 3) << 10) | ((pixels[offset + 1] >> 3) << 5) | (pixels[offset + 2] >> 3);
}

function sceneGifPalette(frames) {
  const histogram = new Float64Array(32768 * 4);
  for (const pixels of frames) {
    for (let offset = 0; offset < pixels.length; offset += 4) {
      if (pixels[offset + 3] < exportAlphaThreshold) continue;
      const bin = gifColorKey(pixels, offset) * 4;
      histogram[bin]++;
      for (let channel = 0; channel < 3; channel++) {
        histogram[bin + channel + 1] += pixels[offset + channel];
      }
    }
  }
  const colors = [];
  for (let bin = 0; bin < histogram.length; bin += 4) {
    const count = histogram[bin];
    if (!count) continue;
    const rgb = [1, 2, 3].map(channel => histogram[bin + channel] / count);
    colors.push({ key: bin / 4, count, rgb });
  }

  function colorBox(entries) {
    const low = [255, 255, 255];
    const high = [0, 0, 0];
    let count = 0;
    for (const entry of entries) {
      count += entry.count;
      for (let channel = 0; channel < 3; channel++) {
        low[channel] = Math.min(low[channel], entry.rgb[channel]);
        high[channel] = Math.max(high[channel], entry.rgb[channel]);
      }
    }
    const spans = high.map((value, channel) => value - low[channel]);
    const axis = spans.indexOf(Math.max(...spans));
    return { entries, count, axis, score: entries.length > 1 ? spans[axis] * Math.sqrt(count) : 0 };
  }

  // Share one scene-derived palette across all frames to keep static colors stable.
  const boxes = colors.length ? [colorBox(colors)] : [];
  while (boxes.length < 255 && boxes.length) {
    const index = boxes.reduce((best, box, i) => box.score > boxes[best].score ? i : best, 0);
    const { entries, count, axis, score } = boxes[index];
    if (!score) break;
    entries.sort((a, b) => a.rgb[axis] - b.rgb[axis]);
    let split = 1;
    let weight = entries[0].count;
    while (split < entries.length - 1 && weight < count / 2) {
      weight += entries[split++].count;
    }
    boxes.splice(index, 1, colorBox(entries.slice(0, split)), colorBox(entries.slice(split)));
  }

  // Color zero is reserved for pixels outside the scene.
  const palette = new Uint8Array(768);
  boxes.forEach(({ entries, count }, index) => {
    for (let channel = 0; channel < 3; channel++) {
      const sum = entries.reduce((total, entry) => total + entry.rgb[channel] * entry.count, 0);
      palette[(index + 1) * 3 + channel] = Math.round(sum / count);
    }
  });
  const indices = new Uint8Array(32768);
  for (const { key, rgb: [r, g, b] } of colors) {
    let bestDistance = Infinity;
    for (let index = 1; index <= boxes.length; index++) {
      const offset = index * 3;
      const distance = 2 * (r - palette[offset]) ** 2
        + 4 * (g - palette[offset + 1]) ** 2 + (b - palette[offset + 2]) ** 2;
      if (distance < bestDistance) {
        bestDistance = distance;
        indices[key] = index;
      }
    }
  }
  return { palette, indices };
}
