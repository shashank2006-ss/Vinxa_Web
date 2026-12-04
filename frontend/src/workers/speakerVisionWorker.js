import { analyzeFrameForActiveSpeaker } from "../services/vision/platformAdapters.js";

let prevBuffer = null;
let prevWidth = 0;
let prevHeight = 0;

self.onmessage = (event) => {
  const { type, frameId, width, height, buffer, platformMode, timestampSec } = event.data || {};
  if (type !== "ANALYZE_FRAME" || !buffer) return;

  const rgba = new Uint8ClampedArray(buffer);
  const canDiff = prevBuffer && prevWidth === width && prevHeight === height;

  const result = analyzeFrameForActiveSpeaker(
    rgba,
    width,
    height,
    canDiff ? prevBuffer : null,
    { platformMode }
  );

  // Store copy for next frame differencing
  prevBuffer = new Uint8ClampedArray(rgba);
  prevWidth = width;
  prevHeight = height;

  self.postMessage({
    type: "FRAME_RESULT",
    frameId,
    timestampSec,
    result,
  });
};
