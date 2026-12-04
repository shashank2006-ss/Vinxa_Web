import test from "node:test";
import assert from "node:assert/strict";
import { analyzeFrameForActiveSpeaker } from "../src/services/vision/platformAdapters.js";

function createFrame(width, height, bg = [18, 22, 30]) {
  const buf = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    buf[i * 4] = bg[0];
    buf[i * 4 + 1] = bg[1];
    buf[i * 4 + 2] = bg[2];
    buf[i * 4 + 3] = 255;
  }
  return buf;
}

function drawRectBorder(buf, width, height, x1, y1, x2, y2, rgb, thickness = 3) {
  for (let y = Math.max(0, y1); y <= Math.min(height - 1, y2); y++) {
    for (let x = Math.max(0, x1); x <= Math.min(width - 1, x2); x++) {
      const onTopBottom = Math.abs(y - y1) < thickness || Math.abs(y - y2) < thickness;
      const onLeftRight = Math.abs(x - x1) < thickness || Math.abs(x - x2) < thickness;
      if (onTopBottom || onLeftRight) {
        const i = (y * width + x) * 4;
        buf[i] = rgb[0];
        buf[i + 1] = rgb[1];
        buf[i + 2] = rgb[2];
        buf[i + 3] = 255;
      }
    }
  }
}

test("Zoom adapter detects green active-speaker border and computes nameplate ROI", () => {
  const w = 480;
  const h = 270;
  const frame = createFrame(w, h);
  // Tile 1 (top-left) highlighted with Zoom green (#24C946)
  drawRectBorder(frame, w, h, 20, 20, 220, 130, [36, 201, 70], 3);

  const res = analyzeFrameForActiveSpeaker(frame, w, h, null, { platformMode: "auto" });
  assert.equal(res.status, "active_detected");
  assert.equal(res.detectedPlatform, "zoom");
  assert.ok(res.activeTile);
  assert.ok(res.confidence >= 0.75);
  assert.ok(res.activeTile.nameplateBox.y > res.activeTile.box.y);
});

test("Google Meet adapter detects blue active-speaker outline (#1A73E8)", () => {
  const w = 480;
  const h = 270;
  const frame = createFrame(w, h);
  // Tile 2 (top-right) highlighted with Google Meet blue
  drawRectBorder(frame, w, h, 250, 20, 450, 130, [26, 115, 232], 3);

  const res = analyzeFrameForActiveSpeaker(frame, w, h, null, { platformMode: "auto" });
  assert.equal(res.status, "active_detected");
  assert.equal(res.detectedPlatform, "google_meet");
  assert.ok(res.activeTile.box.x > 0.45);
});

test("Microsoft Teams adapter detects purple/indigo active-speaker outline (#5B5FC7)", () => {
  const w = 480;
  const h = 270;
  const frame = createFrame(w, h);
  // Tile 3 (bottom-left) highlighted with Teams purple
  drawRectBorder(frame, w, h, 20, 140, 220, 240, [91, 95, 199], 3);

  const res = analyzeFrameForActiveSpeaker(frame, w, h, null, { platformMode: "auto" });
  assert.equal(res.status, "active_detected");
  assert.equal(res.detectedPlatform, "ms_teams");
  assert.ok(res.activeTile.box.y > 0.45);
});

test("Simultaneous speakers report uncertain instead of fabricating one winner", () => {
  const w = 480;
  const h = 270;
  const frame = createFrame(w, h);
  drawRectBorder(frame, w, h, 20, 20, 220, 130, [36, 201, 70], 3);
  drawRectBorder(frame, w, h, 250, 20, 450, 130, [36, 201, 70], 3);

  const res = analyzeFrameForActiveSpeaker(frame, w, h, null, { platformMode: "zoom" });
  assert.equal(res.status, "uncertain");
  assert.equal(res.simultaneousSpeakers, true);
  assert.equal(res.reason, "MULTIPLE_SIMULTANEOUS_SPEAKERS");
});

test("Screen share / white slide without tiles reports uncertain with screen share flag", () => {
  const w = 480;
  const h = 270;
  const frame = createFrame(w, h, [248, 249, 250]);

  const res = analyzeFrameForActiveSpeaker(frame, w, h, null, { platformMode: "auto" });
  assert.equal(res.status, "uncertain");
  assert.equal(res.isLikelyScreenShare, true);
  assert.equal(res.reason, "SCREEN_SHARE_NO_TILES");
});
