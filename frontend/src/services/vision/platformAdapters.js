/**
 * Modular Browser Visual Active-Speaker Detection Adapters
 * Pure pixel-buffer computer vision (HSV color-ring segmentation + grid/edge detection + frame differencing)
 * Designed to run inside a Web Worker on downsampled frames (e.g., 480x270) with zero UI blocking.
 */

export const PLATFORM_VISUAL_PROFILES = {
  zoom: {
    id: "zoom",
    label: "Zoom (Browser)",
    // Zoom highlights the active speaker tile with a bright green/yellow-green border
    matchesHue: (h, s, v) =>
      ((h >= 75 && h <= 155 && s >= 0.42 && v >= 0.42) ||
        (h >= 45 && h < 75 && s >= 0.55 && v >= 0.58)),
    nameplateRegion: { x: 0.02, y: 0.76, w: 0.68, h: 0.21 },
    indicatorRegion: { x: 0.02, y: 0.76, w: 0.16, h: 0.21 },
  },
  google_meet: {
    id: "google_meet",
    label: "Google Meet",
    // Google Meet uses Google Blue (#1a73e8 / #8ab4f8 / #4285f4) outline + top-right blue wave badge
    matchesHue: (h, s, v) => h >= 195 && h <= 232 && s >= 0.42 && v >= 0.45,
    nameplateRegion: { x: 0.02, y: 0.78, w: 0.72, h: 0.20 },
    indicatorRegion: { x: 0.80, y: 0.04, w: 0.17, h: 0.18 },
  },
  ms_teams: {
    id: "ms_teams",
    label: "Microsoft Teams (Browser)",
    // Teams Web highlights speaking tiles with purple/indigo outline (#5b5fc7 / #7b83eb)
    matchesHue: (h, s, v) => h >= 230 && h <= 278 && s >= 0.32 && v >= 0.38,
    nameplateRegion: { x: 0.02, y: 0.77, w: 0.72, h: 0.20 },
    indicatorRegion: { x: 0.02, y: 0.77, w: 0.18, h: 0.20 },
  },
};

export function rgbToHsv(r, g, b) {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;

  let h = 0;
  if (d !== 0) {
    if (max === rn) h = ((gn - bn) / d) % 6;
    else if (max === gn) h = (bn - rn) / d + 2;
    else h = (rn - gn) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }

  const s = max === 0 ? 0 : d / max;
  return { h, s, v: max };
}

function classifyPlatformAtPixel(r, g, b, mode = "auto") {
  const { h, s, v } = rgbToHsv(r, g, b);
  if (mode !== "auto" && mode !== "generic" && PLATFORM_VISUAL_PROFILES[mode]) {
    return PLATFORM_VISUAL_PROFILES[mode].matchesHue(h, s, v) ? mode : null;
  }
  if (PLATFORM_VISUAL_PROFILES.zoom.matchesHue(h, s, v)) return "zoom";
  if (PLATFORM_VISUAL_PROFILES.google_meet.matchesHue(h, s, v)) return "google_meet";
  if (PLATFORM_VISUAL_PROFILES.ms_teams.matchesHue(h, s, v)) return "ms_teams";
  return null;
}

/**
 * Find contiguous horizontal segments of matching border hue, then pair matching top/bottom runs
 * and verify left/right vertical edges to locate exact speaking participant tile rectangles.
 */
function detectHighlightedRectangles(rgba, width, height, mode) {
  const yMin = Math.floor(height * 0.03);
  const yMax = Math.floor(height * 0.92);
  const minRunWidth = Math.max(24, Math.floor(width * 0.08));
  const minTileHeight = Math.max(24, Math.floor(height * 0.08));

  const horizontalRuns = [];

  for (let y = yMin; y < yMax; y += 2) {
    let runStart = -1;
    let runPlatform = null;
    let gap = 0;

    for (let x = 2; x < width - 2; x++) {
      const idx = (y * width + x) * 4;
      const plat = classifyPlatformAtPixel(rgba[idx], rgba[idx + 1], rgba[idx + 2], mode);

      if (plat && (!runPlatform || runPlatform === plat)) {
        if (runStart < 0) {
          runStart = x;
          runPlatform = plat;
        }
        gap = 0;
      } else if (runStart >= 0) {
        gap++;
        if (gap > 3) {
          const runLen = x - gap - runStart;
          if (runLen >= minRunWidth) {
            horizontalRuns.push({
              y,
              x1: runStart,
              x2: x - gap,
              platform: runPlatform,
            });
          }
          runStart = -1;
          runPlatform = null;
          gap = 0;
        }
      }
    }
    if (runStart >= 0) {
      const runLen = width - 2 - runStart;
      if (runLen >= minRunWidth) {
        horizontalRuns.push({ y, x1: runStart, x2: width - 2, platform: runPlatform });
      }
    }
  }

  // Deduplicate adjacent scanlines representing the same border thickness (2-6px)
  const mergedRuns = [];
  for (const r of horizontalRuns) {
    const prev = mergedRuns.find(
      (m) =>
        m.platform === r.platform &&
        Math.abs(m.y - r.y) <= 6 &&
        Math.abs(m.x1 - r.x1) <= 12 &&
        Math.abs(m.x2 - r.x2) <= 12
    );
    if (!prev) {
      mergedRuns.push({ ...r });
    } else {
      prev.x1 = Math.min(prev.x1, r.x1);
      prev.x2 = Math.max(prev.x2, r.x2);
    }
  }

  const candidates = [];

  // Pair top & bottom horizontal runs of similar x-span and check left/right vertical border support
  for (let i = 0; i < mergedRuns.length; i++) {
    const top = mergedRuns[i];
    for (let j = i + 1; j < mergedRuns.length; j++) {
      const bot = mergedRuns[j];
      if (bot.platform !== top.platform) continue;
      const h = bot.y - top.y;
      if (h < minTileHeight || h > height * 0.88) continue;

      const x1 = Math.min(top.x1, bot.x1);
      const x2 = Math.max(top.x2, bot.x2);
      const w = x2 - x1;
      if (Math.abs(top.x1 - bot.x1) > w * 0.18 || Math.abs(top.x2 - bot.x2) > w * 0.18) {
        continue;
      }

      // Sample left & right vertical borders along a +-3px band
      let leftHits = 0;
      let rightHits = 0;
      let samples = 0;
      for (let sy = top.y + 4; sy < bot.y - 4; sy += 3) {
        samples++;
        let lFound = false;
        let rFound = false;
        for (let dx = -3; dx <= 3; dx++) {
          const lx = Math.max(0, Math.min(width - 1, x1 + dx));
          const rx = Math.max(0, Math.min(width - 1, x2 + dx));
          const li = (sy * width + lx) * 4;
          const ri = (sy * width + rx) * 4;
          if (!lFound && classifyPlatformAtPixel(rgba[li], rgba[li + 1], rgba[li + 2], top.platform)) {
            lFound = true;
          }
          if (!rFound && classifyPlatformAtPixel(rgba[ri], rgba[ri + 1], rgba[ri + 2], top.platform)) {
            rFound = true;
          }
        }
        if (lFound) leftHits++;
        if (rFound) rightHits++;
      }

      if (samples < 4) continue;
      const sideScore = (leftHits + rightHits) / (2 * samples);
      if (sideScore >= 0.42) {
        const borderConfidence = Math.min(1, 0.45 + sideScore * 0.55);
        candidates.push({
          platform: top.platform,
          box: {
            x: x1 / width,
            y: top.y / height,
            w: w / width,
            h: h / height,
          },
          pixelBox: { x1, y1: top.y, x2, y2: bot.y, w, h },
          borderConfidence,
        });
      }
    }
  }

  // Suppress nested/overlapping duplicate boxes (keep highest confidence)
  candidates.sort((a, b) => b.borderConfidence - a.borderConfidence);
  const deduped = [];
  for (const c of candidates) {
    const overlaps = deduped.some((d) => {
      const ix1 = Math.max(d.box.x, c.box.x);
      const iy1 = Math.max(d.box.y, c.box.y);
      const ix2 = Math.min(d.box.x + d.box.w, c.box.x + c.box.w);
      const iy2 = Math.min(d.box.y + d.box.h, c.box.y + c.box.h);
      if (ix2 <= ix1 || iy2 <= iy1) return false;
      const interArea = (ix2 - ix1) * (iy2 - iy1);
      const minArea = Math.min(d.box.w * d.box.h, c.box.w * c.box.h);
      return interArea / minArea > 0.6;
    });
    if (!overlaps) {
      deduped.push(c);
    }
  }

  return deduped;
}

/**
 * Compute normalized frame-difference activity (0..1) inside a normalized ROI box.
 */
function computeRegionActivity(rgba, prevRgba, width, height, regionBox) {
  if (!prevRgba || prevRgba.length !== rgba.length) return 0;
  const x1 = Math.max(0, Math.floor(regionBox.x * width));
  const y1 = Math.max(0, Math.floor(regionBox.y * height));
  const x2 = Math.min(width - 1, Math.floor((regionBox.x + regionBox.w) * width));
  const y2 = Math.min(height - 1, Math.floor((regionBox.y + regionBox.h) * height));

  let diffSum = 0;
  let count = 0;
  for (let y = y1; y <= y2; y += 2) {
    for (let x = x1; x <= x2; x += 2) {
      const i = (y * width + x) * 4;
      const d =
        Math.abs(rgba[i] - prevRgba[i]) +
        Math.abs(rgba[i + 1] - prevRgba[i + 1]) +
        Math.abs(rgba[i + 2] - prevRgba[i + 2]);
      diffSum += d / (3 * 255);
      count++;
    }
  }
  return count > 0 ? Math.min(1, (diffSum / count) * 4.5) : 0;
}

/**
 * Heuristic check for full-screen slide/code presentation sharing (high uniform brightness/edges)
 * where participant tiles may be collapsed or absent.
 */
function estimateScreenShareLikelihood(rgba, width, height) {
  let nearWhiteOrEditorBg = 0;
  let total = 0;
  const x1 = Math.floor(width * 0.12);
  const x2 = Math.floor(width * 0.85);
  const y1 = Math.floor(height * 0.12);
  const y2 = Math.floor(height * 0.82);

  for (let y = y1; y < y2; y += 6) {
    for (let x = x1; x < x2; x += 6) {
      const i = (y * width + x) * 4;
      const r = rgba[i];
      const g = rgba[i + 1];
      const b = rgba[i + 2];
      // Typical bright document/slide surface
      if (r > 235 && g > 235 && b > 235) {
        nearWhiteOrEditorBg++;
      }
      total++;
    }
  }
  return total > 0 ? nearWhiteOrEditorBg / total : 0;
}

export function computeNameplateBox(tileBox, platform) {
  const profile = PLATFORM_VISUAL_PROFILES[platform] || PLATFORM_VISUAL_PROFILES.google_meet;
  const rel = profile.nameplateRegion;
  return {
    x: Math.max(0, tileBox.x + tileBox.w * rel.x),
    y: Math.max(0, tileBox.y + tileBox.h * rel.y),
    w: Math.min(1 - tileBox.x, tileBox.w * rel.w),
    h: Math.min(1 - tileBox.y, tileBox.h * rel.h),
  };
}

/**
 * Main frame analysis entrypoint for active-speaker detection.
 */
export function analyzeFrameForActiveSpeaker(
  rgba,
  width,
  height,
  prevRgba = null,
  { platformMode = "auto" } = {}
) {
  const detectedTiles = detectHighlightedRectangles(rgba, width, height, platformMode);
  const whiteDocRatio = estimateScreenShareLikelihood(rgba, width, height);
  const isLikelyScreenShare = whiteDocRatio > 0.62 && detectedTiles.length === 0;

  if (detectedTiles.length === 0) {
    return {
      status: "uncertain",
      reason: isLikelyScreenShare ? "SCREEN_SHARE_NO_TILES" : "NO_ACTIVE_BORDER_DETECTED",
      detectedPlatform: platformMode === "auto" ? "generic" : platformMode,
      activeTile: null,
      tiles: [],
      simultaneousSpeakers: false,
      isLikelyScreenShare,
      confidence: 0,
    };
  }

  // Enrich each tile with nameplate ROI + speaking-indicator motion activity
  const enriched = detectedTiles.map((tile) => {
    const profile = PLATFORM_VISUAL_PROFILES[tile.platform] || PLATFORM_VISUAL_PROFILES.google_meet;
    const indRel = profile.indicatorRegion;
    const indicatorBox = {
      x: tile.box.x + tile.box.w * indRel.x,
      y: tile.box.y + tile.box.h * indRel.y,
      w: tile.box.w * indRel.w,
      h: tile.box.h * indRel.h,
    };
    const activity = computeRegionActivity(rgba, prevRgba, width, height, indicatorBox);
    const totalScore = Math.min(1, tile.borderConfidence * 0.85 + activity * 0.15);

    return {
      ...tile,
      tileKey: `${Math.round(tile.box.x * 10)}-${Math.round(tile.box.y * 10)}-${Math.round(
        tile.box.w * 10
      )}`,
      nameplateBox: computeNameplateBox(tile.box, tile.platform),
      activity,
      totalScore,
    };
  });

  enriched.sort((a, b) => b.totalScore - a.totalScore);

  const primary = enriched[0];
  const secondary = enriched[1];

  // Guard against simultaneous active speaker borders
  if (secondary && secondary.borderConfidence >= 0.60 && primary.totalScore - secondary.totalScore < 0.14) {
    return {
      status: "uncertain",
      reason: "MULTIPLE_SIMULTANEOUS_SPEAKERS",
      detectedPlatform: primary.platform,
      activeTile: null,
      tiles: enriched,
      simultaneousSpeakers: true,
      isLikelyScreenShare: false,
      confidence: 0.35,
    };
  }

  return {
    status: "active_detected",
    reason: "ACTIVE_BORDER_DETECTED",
    detectedPlatform: primary.platform,
    activeTile: primary,
    tiles: enriched,
    simultaneousSpeakers: false,
    isLikelyScreenShare: false,
    confidence: Number(primary.totalScore.toFixed(3)),
  };
}
