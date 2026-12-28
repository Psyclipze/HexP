// Supplies the pictures for the taskbar thumbnail and its hover preview. Windows would otherwise copy
// the whole window, which covers the screen and is mostly empty.
const WM_DWMSENDICONICTHUMBNAIL = 0x0323;
const WM_DWMSENDICONICLIVEPREVIEWBITMAP = 0x0326;
// Stands in for the blurred background, which cannot be captured. Blue, green, red.
const BACKDROP = [38, 29, 27];

// honeycombRect returns the part of the window the thumbnail should show.
export function applyPreview(window, native, honeycombRect) {
  const handle = window.getNativeWindowHandle();
  // The last picture of the page, kept because a minimized window cannot be captured.
  let snapshot = null;
  let timer = null;

  const send = (image, live) => {
    const { width, height } = image.getSize();
    const pixels = image.toBitmap();
    // Puts the backdrop behind everything inside the cells and leaves the rest see-through.
    for (let pixel = 0; pixel < pixels.length; pixel += 4) {
      const alpha = pixels[pixel + 3];
      if (!alpha) continue;
      for (let channel = 0; channel < 3; channel++) {
        pixels[pixel + channel] += Math.round(BACKDROP[channel] * (255 - alpha) / 255);
      }
      pixels[pixel + 3] = 255;
    }
    native.setPreview(handle, pixels, width, height, live);
  };

  const capture = async () => {
    if (window.isDestroyed() || window.isMinimized()) return;
    try {
      const image = await window.webContents.capturePage();
      if (window.isDestroyed() || image.isEmpty()) return;
      const scale = image.getSize().width / window.getContentBounds().width;
      const rect = honeycombRect();
      snapshot = {
        page: image,
        honeycomb: image.crop(Object.fromEntries(
          Object.entries(rect).map(([key, value]) => [key, Math.round(value * scale)]))),
      };
      native.invalidatePreview(handle);
    } catch (error) {
      console.error("Could not capture the window preview:", error);
    }
  };
  // Waits for the page to have painted, and for changes to stop.
  const refresh = () => {
    clearTimeout(timer);
    timer = setTimeout(capture, 150);
  };

  native.enablePreview(handle);
  window.hookWindowMessage(WM_DWMSENDICONICTHUMBNAIL, (_wParam, lParam) => {
    if (!snapshot) return;
    const { width, height } = snapshot.honeycomb.getSize();
    // Windows states the largest size it accepts.
    const scale = Math.min(1, lParam.readUInt16LE(2) / width, lParam.readUInt16LE(0) / height);
    send(snapshot.honeycomb.resize({
      width: Math.max(1, Math.floor(width * scale)),
      height: Math.max(1, Math.floor(height * scale)),
      quality: "best",
    }), false);
  });
  window.hookWindowMessage(WM_DWMSENDICONICLIVEPREVIEWBITMAP, () => {
    if (snapshot) send(snapshot.page, true);
  });
  window.on("show", refresh);
  window.on("restore", refresh);
  window.on("closed", () => clearTimeout(timer));

  return { refresh };
}
