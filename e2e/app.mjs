// Drives the app on screen and looks at what Windows shows:
//   .\node_modules\.bin\electron.cmd e2e\app.mjs
// A test backdrop covers a 1600x1000 DIP region at the display's top-right for several minutes.
// Leave the mouse alone. Only that region is captured. Set E2E_SHOTS to keep screenshots.
// E2E_FRAMES_ONLY=1 runs only the redraw and frame checks, which takes about a minute.
// E2E_PALETTE_VISUAL_ONLY=1 runs only the live preview appearance and reopen checks.
// It does not move the real mouse: input is sent to the page and the cursor position is simulated.
import { app, BrowserWindow, desktopCapturer, screen } from "electron";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { attachModule } from "../electron/formation.js";
import { saveHosts } from "../electron/host-state.js";
import { cornerAnchor, HEX_RADIUS, HEX_WIDTH, hexCells, moduleCells } from "../ui/honeycomb.js";

const BACKDROP_PAGE = `<body style="margin:0;width:100vw;height:100vh;overflow:hidden"></body>
<script>
  window.show = (pattern, x, y) => {
    document.body.style.background = pattern === "checker"
      ? "repeating-conic-gradient(#e8e8e8 0% 25%, #202020 0% 50%) 0 0 / 32px 32px"
      : pattern === "frame" ? "#e8e8e8"
      : pattern === "circle" ? "radial-gradient(circle at " + x + "px " + y + "px, #101010 110px, #c8c8c8 111px)"
      : "#808080";
  };
  show("checker");
</script>`;

// Reads the screen as Windows shows it and measures where it differs from a reference picture.
const RECORDER_PAGE = `<script>
  let latest = null, reference = null, frames = null, crop = null, watched = null, count = 0;
  const differs = (a, b, i) => Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 36;
  const inside = (x, y) => {
    if (!watched) return true;
    const include = Array.isArray(watched) ? watched : watched.include;
    const exclude = Array.isArray(watched) ? [] : watched.exclude;
    return include.some((r) => x >= r.x && x < r.x + r.width && y >= r.y && y < r.y + r.height) &&
      !exclude.some((r) => x >= r.x && x < r.x + r.width && y >= r.y && y < r.y + r.height);
  };
  const measure = (data, previous) => {
    const result = { count: 0, changed: 0 };
    const changedBounds = { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity };
    const columns = new Uint16Array(Math.ceil(crop.width / 8));
    const rows = new Uint16Array(Math.ceil(crop.height / 8));
    for (let y = 0; y < data.height; y++) {
      for (let x = 0; x < data.width; x++) {
        const i = (y * data.width + x) * 4;
        const screenX = x * 8 + 4, screenY = y * 8 + 4;
        const included = inside(screenX, screenY);
        if (previous && included && differs(data.pixels, previous.pixels, i)) {
          result.changed++;
          changedBounds.left = Math.min(changedBounds.left, screenX);
          changedBounds.right = Math.max(changedBounds.right, screenX);
          changedBounds.top = Math.min(changedBounds.top, screenY);
          changedBounds.bottom = Math.max(changedBounds.bottom, screenY);
        }
        if (!included || !differs(data.pixels, reference.pixels, i)) continue;
        result.count++;
        columns[x]++;
        rows[y]++;
      }
    }
    const solid = (count) => count > 1;
    result.left = columns.findIndex(solid) * 8 + 4;
    result.right = columns.findLastIndex(solid) * 8 + 4;
    result.top = rows.findIndex(solid) * 8 + 4;
    result.bottom = rows.findLastIndex(solid) * 8 + 4;
    if (result.changed) result.changedBounds = changedBounds;
    return result;
  };
  window.start = async (id, width, height, region) => {
    crop = region;
    const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { mandatory: {
      chromeMediaSource: "desktop", chromeMediaSourceId: id, minWidth: width, maxWidth: width,
      minHeight: height,       maxHeight: height, maxFrameRate: 30 } } });
    const reader = new MediaStreamTrackProcessor({ track: stream.getVideoTracks()[0] }).readable.getReader();
    const canvas = new OffscreenCanvas(Math.ceil(crop.width / 8), Math.ceil(crop.height / 8));
    const context = canvas.getContext("2d", { willReadFrequently: true });
    context.imageSmoothingEnabled = false;
    (async () => {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        context.drawImage(value, crop.x, crop.y, crop.width, crop.height, 0, 0, canvas.width, canvas.height);
        value.close();
        const image = context.getImageData(0, 0, canvas.width, canvas.height);
        const data = { pixels: image.data, width: canvas.width, height: canvas.height };
        if (frames) frames.push(measure(data, latest));
        latest = data;
        count++;
      }
    })();
  };
  window.frameCount = () => count;
  window.stats = () => measure(latest);
  window.keepReference = () => { reference = latest; };
  // The first frame is the picture before anything happens; the capture only delivers changes.
  // Given rectangles, only changes inside them are counted.
  window.record = (rects) => { watched = rects ?? null; frames = [measure(latest)]; };
  window.finish = () => { const result = frames; frames = null; return result; };
</script>`;

function applyTestRegion() {
  const display = screen.getPrimaryDisplay();
  const width = Math.min(Number(process.env.E2E_REGION_WIDTH) || 1600, display.workArea.width);
  const height = Math.min(Number(process.env.E2E_REGION_HEIGHT) || 1000, display.workArea.height);
  const workArea = {
    x: display.workArea.x + display.workArea.width - width,
    y: display.workArea.y,
    width,
    height,
  };
  const testDisplay = { ...display, workArea };
  screen.getPrimaryDisplay = () => testDisplay;
  screen.getDisplayMatching = () => testDisplay;
  screen.getDisplayNearestPoint = () => testDisplay;
  return testDisplay;
}

if (process.env.E2E_BACKDROP) await backdrop();
else if (process.env.E2E_REOPEN) await reopen();
else if (process.env.E2E_FOLDER) await drive();
else {
  // Run in children, so that the temporary profiles are free to delete afterwards.
  const folder = mkdtempSync(path.join(tmpdir(), "hexp-e2e-"));
  const child = (env) => spawnSync(process.execPath, [fileURLToPath(import.meta.url)],
    { stdio: "inherit", timeout: 600000, env: { ...process.env, E2E_FOLDER: folder, ...env } });
  let run = child();
  // A second start of the app with what the first one saved.
  if (!run.error && run.status === 0 && !process.env.E2E_FRAMES_ONLY) run = child({ E2E_REOPEN: "1" });
  rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  if (run.error) console.error(run.error);
  app.exit(run.error || run.status === null ? 1 : run.status);
}

async function reopen() {
  const folder = process.env.E2E_FOLDER;
  app.setPath("userData", path.join(folder, "data"));
  const saved = JSON.parse(readFileSync(path.join(folder, "data", "window-state.json"), "utf8"));
  app.whenReady().then(applyTestRegion);
  await import("../electron/main.js");
  app.whenReady().then(async () => {
    for (let tries = 0; tries < 100 && !BrowserWindow.getAllWindows()[0]?.isVisible(); tries++) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    const [host] = BrowserWindow.getAllWindows();
    const bounds = host.getBounds();
    const { modules, buildMode } = await host.webContents.executeJavaScript("window.electronAPI.getLayout()");
    const opened = modules.map(({ id, width, height, offset }) =>
      ({ id, x: offset.x + bounds.x, y: offset.y + bounds.y, width, height }));
    const expected = saved.__groups[0]?.members.map(({ id, layout }) => ({ id, ...layout.area }));
    const ok = JSON.stringify(opened) === JSON.stringify(expected) && buildMode === false;
    console.log("reopening");
    console.log(`  ${ok ? "ok  " : "FAIL"} a new start shows the saved formation${
      ok ? "" : `: ${JSON.stringify(opened)} expected ${JSON.stringify(expected)}`}`);
    app.exit(ok ? 0 : 1);
  }).catch((error) => {
    console.error(error);
    app.exit(1);
  });
}

// Another application under the host: shows patterns and notes whether Chromium still paints it.
async function backdrop() {
  const folder = process.env.E2E_BACKDROP;
  app.setPath("userData", path.join(folder, "backdrop-data"));
  app.whenReady().then(async () => {
    const { workArea } = applyTestRegion();
    const make = (options) => new BrowserWindow({ ...workArea, frame: false, ...options });
    const window = make({});
    await window.loadFile(path.join(folder, "backdrop.html"));
    window.setAlwaysOnTop(true);
    const handle = window.getNativeWindowHandle().readBigUInt64LE().toString();
    let cover = null;
    let last = "";
    setInterval(async () => {
      let command;
      try {
        command = JSON.parse(readFileSync(path.join(folder, "command.json"), "utf8"));
      } catch {
        command = null;
      }
      if (command && command.id !== last) {
        last = command.id;
        if (typeof command.topmost === "boolean") window.setAlwaysOnTop(command.topmost);
        if (command.pattern) {
          await window.webContents.executeJavaScript(`show(${JSON.stringify(command.pattern)}, ${command.x}, ${command.y})`);
        }
        // A plain opaque window over the backdrop, to prove that being covered is noticed at all.
        if (command.cover && !cover) {
          cover = make({ backgroundColor: "#404040" });
          cover.setAlwaysOnTop(true);
          cover.moveTop();
        } else if (!command.cover && cover) {
          cover.destroy();
          cover = null;
        }
      }
      const visibility = await window.webContents.executeJavaScript("document.visibilityState");
      writeFileSync(path.join(folder, "status.json"), JSON.stringify({ handle, visibility, command: last }));
    }, 100);
  });
}

async function drive() {
  const folder = process.env.E2E_FOLDER;
  const testStarted = Date.now();
  app.setPath("userData", path.join(folder, "data"));
  writeFileSync(path.join(folder, "backdrop.html"), BACKDROP_PAGE);
  writeFileSync(path.join(folder, "recorder.html"), RECORDER_PAGE);
  const other = spawn(process.execPath, [fileURLToPath(import.meta.url)],
    { env: { ...process.env, E2E_BACKDROP: folder }, stdio: "ignore" });
  let failures = 0;
  const check = (name, ok, detail = "") => {
    if (!ok) failures++;
    console.log(`  ${ok ? "ok  " : "FAIL"} ${name}${ok || !detail ? "" : `: ${detail}`}`);
  };
  const sleep = (ms = 250) => new Promise((resolve) => setTimeout(resolve, ms));
  const waitUntil = async (condition, timeout = 2500) => {
    const start = Date.now();
    while (!condition() && Date.now() - start < timeout) await sleep(50);
    return condition();
  };
  let finishing;
  const finish = () => {
    if (finishing) return finishing;
    finishing = (async () => {
      if (other.exitCode === null) {
        const closed = new Promise((resolve) => other.once("exit", resolve));
        if (!other.killed) other.kill();
        await closed;
      }
      console.log(`done ${failures} (${Math.round((Date.now() - testStarted) / 1000)}s)`);
      app.exit(failures ? 1 : 0);
    })();
    return finishing;
  };
  // Both set once the test region is known; the simulated cursor has to stay inside it.
  let cursor;
  let rest;
  let display;
  let realCursor;

  // Registered ahead of the app's own start-up, which then finds the test region and this state. The app
  // has to be imported before Electron is ready for its start-up switches to apply.
  app.whenReady().then(() => {
    display = applyTestRegion();
    const { workArea } = display;
    realCursor = screen.getCursorScreenPoint.bind(screen);
    screen.getCursorScreenPoint = () => ({ ...cursor });
    rest = { x: workArea.x + 600, y: workArea.y + 500 };
    cursor = { ...rest };
    // Starts from a saved formation with the toolbox joined.
    const area = {
      x: workArea.x + Math.round((workArea.width - 700) / 2),
      y: workArea.y + Math.round((workArea.height - 500) / 2),
      width: 700,
      height: 500,
    };
    mkdirSync(path.join(folder, "data"), { recursive: true });
    saveHosts(path.join(folder, "data", "window-state.json"), [{
      modules: attachModule([{ id: "main", area, anchor: { x: 0, y: 0 } }], { id: "toolbox", width: 280, height: 240 }),
      restore: null,
    }]);
  });
  await import("../electron/main.js");

  app.whenReady().then(async () => {
    const { workArea, bounds: screenBounds, scaleFactor } = display;
    const status = () => {
      try {
        return JSON.parse(readFileSync(path.join(folder, "status.json"), "utf8"));
      } catch {
        return null;
      }
    };
    let commands = 0;
    const tell = async (command) => {
      const id = `${++commands}`;
      writeFileSync(path.join(folder, "command.json"), JSON.stringify({ id, ...command }));
      for (let tries = 0; tries < 50 && status()?.command !== id; tries++) await sleep(100);
      await sleep(300);
    };
    for (let tries = 0; tries < 100 && !status(); tries++) await sleep(100);
    const hostReady = await waitUntil(() =>
      BrowserWindow.getAllWindows().length > 0 && BrowserWindow.getAllWindows()[0].isVisible(), 10000);
    if (!hostReady) throw new Error("The app's window did not become visible");
    const host = BrowserWindow.getAllWindows()[0];
    host.setAlwaysOnTop(true);
    host.moveTop();
    await sleep(800);
    const page = (code) => host.webContents.executeJavaScript(code);
    const call = async (code, wait = 300) => {
      await page(`window.electronAPI.${code}`);
      await sleep(wait);
    };
    await call("toggleBuildMode()", 450);

    // The modules in screen coordinates, with their cells.
    const modules = async (target = host) => {
      const bounds = target.getBounds();
      const list = (await target.webContents.executeJavaScript("window.electronAPI.getLayout()")).modules.map((module) => {
        const offset = { x: module.offset.x + bounds.x, y: module.offset.y + bounds.y };
        return { ...module, offset, area: { ...offset, width: module.width, height: module.height } };
      });
      for (const module of list) {
        const taken = list.filter((each) => each !== module)
          .flatMap((each) => hexCells(each.width, each.height, each.anchor, each.offset));
        module.cells = moduleCells(module, taken);
      }
      return Object.fromEntries(list.map((module) => [module.id, module]));
    };
    const near = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
    const joinOf = async () => {
      const { main, toolbox } = await modules();
      const distances = main.cells.flatMap((a) => toolbox.cells.map((b) => near(a, b)));
      return {
        closest: Math.min(...distances),
        contacts: distances.filter((distance) => distance < HEX_WIDTH + 1).length,
      };
    };
    const joined = async (name) => {
      const now = await joinOf();
      check(name, Math.abs(now.closest - HEX_WIDTH) < 0.01 && now.contacts > 5,
        `closest ${now.closest.toFixed(2)}, contacts ${now.contacts}`);
    };
    const areas = async () => Object.values(await modules()).map((module) => module.area);
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

    const toPage = (point) => {
      const bounds = host.getBounds();
      return { x: Math.round(point.x - bounds.x), y: Math.round(point.y - bounds.y) };
    };
    const mouse = async (type, point, extra = {}, wait = 60) => {
      host.webContents.sendInputEvent({ type, ...toPage(point), button: "left", clickCount: 1, ...extra });
      await sleep(wait);
    };
    let started;
    host.webContents.ipc.on("drag-start", (_event, edges, module) => {
      started = { edges: Object.keys(edges).filter((edge) => edges[edge]), module };
    });
    const press = async (point) => {
      started = null;
      await mouse("mouseDown", point, {}, 150);
      await mouse("mouseUp", point, {}, 200);
      return started;
    };
    const drag = async (dx, dy, edges = {}, module = "main", steps = 8) => {
      const start = { ...cursor };
      await call(`startDrag(${JSON.stringify(edges)}, "${module}")`, 150);
      for (let step = 1; step <= steps; step++) {
        cursor = { x: Math.round(start.x + dx * step / steps), y: Math.round(start.y + dy * step / steps) };
        await call("moveDrag()", 50);
      }
      await call("endDrag()", 400);
      cursor = start;
    };

    // Screen capture.
    const grab = async () => {
      const [source] = await desktopCapturer.getSources({
        types: ["screen"],
        thumbnailSize: { width: screenBounds.width * scaleFactor, height: screenBounds.height * scaleFactor },
      });
      const image = source.thumbnail.crop({
        x: Math.round((workArea.x - screenBounds.x) * scaleFactor),
        y: Math.round((workArea.y - screenBounds.y) * scaleFactor),
        width: Math.round(workArea.width * scaleFactor),
        height: Math.round(workArea.height * scaleFactor),
      });
      const pixels = image.toBitmap();
      const { width } = image.getSize();
      return {
        image,
        // The green channel at a point in screen coordinates.
        green: (x, y) => pixels[(Math.round((y - workArea.y) * scaleFactor) * width +
          Math.round((x - workArea.x) * scaleFactor)) * 4 + 1],
      };
    };
    const shot = (name, picture) => {
      if (process.env.E2E_SHOTS) writeFileSync(path.join(process.env.E2E_SHOTS, `${name}.png`), picture.image.toPNG());
    };
    const median = (values) => values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)];

    // Moves the formation away from the region's right and bottom edges, for the movement checks.
    const makeRoom = async () => {
      const list = await modules();
      const cells = Object.values(list).flatMap((module) => module.cells);
      const shiftX = Math.max(0, 240 - (workArea.x + workArea.width - Math.max(...cells.map((cell) => cell.x))));
      const shiftY = Math.max(0, 120 - (workArea.y + workArea.height - Math.max(...cells.map((cell) => cell.y))));
      if (shiftX || shiftY) {
        const { area } = list.main;
        cursor = { x: Math.round(area.x + area.width / 2), y: Math.round(area.y + area.height / 2) };
        await drag(-shiftX, -shiftY);
      }
    };

    if (!process.env.E2E_FRAMES_ONLY) {
      console.log("palette appearance");
      await tell({ pattern: "checker", topmost: false });
      host.setAlwaysOnTop(false);
      host.show();
      host.focus();
      await sleep(300);
      const before = await grab();
      const existing = await areas();
      const tool = await page(`(() => {
        const button = document.querySelector(".placeholder-tool");
        button.addEventListener("pointerdown", (event) => {
          window.palettePointerId = event.pointerId;
        }, { once: true });
        const rect = button.getBoundingClientRect();
        return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
      })()`);
      const bounds = host.getBounds();
      cursor = { x: Math.round(bounds.x + tool.x), y: Math.round(bounds.y + tool.y) };
      await mouse("mouseDown", cursor, {}, 700);
      await waitUntil(() => BrowserWindow.getAllWindows().some((window) =>
        window !== host && window.isVisible()), 10000);
      const preview = BrowserWindow.getAllWindows().find((window) => window !== host);
      if (!preview) throw new Error("The palette preview did not appear");
      await sleep(300);
      const checkPreview = async (name) => {
        const captured = await page(
          `document.querySelector(".placeholder-tool").hasPointerCapture(window.palettePointerId)`);
        check("the preview does not take focus and the toolbox retains pointer capture",
          !preview.isFocused() && captured, `preview focused ${preview.isFocused()}, captured ${captured}`);
        const [module] = Object.values(await modules(preview));
        const handle = preview.getNativeWindowHandle().readBigUInt64LE().toString();
        const region = JSON.parse(execFileSync("powershell", ["-NoProfile", "-Command",
          "Add-Type -Name R -Namespace N -MemberDefinition '" +
          "[StructLayout(LayoutKind.Sequential)] public struct B { public int Left, Top, Right, Bottom; } " +
          '[DllImport("gdi32.dll")] public static extern System.IntPtr CreateRectRgn(int l,int t,int r,int b); ' +
          '[DllImport("user32.dll")] public static extern int GetWindowRgn(System.IntPtr h,System.IntPtr r); ' +
          '[DllImport("gdi32.dll")] public static extern int GetRgnBox(System.IntPtr r,out B b); ' +
          '[DllImport("gdi32.dll")] public static extern bool DeleteObject(System.IntPtr r); ' +
          `'; $r=[N.R]::CreateRectRgn(0,0,0,0); try { ` +
          `if ([N.R]::GetWindowRgn([IntPtr]${handle},$r) -lt 2) { throw 'No preview region' }; ` +
          `$b=New-Object N.R+B; [N.R]::GetRgnBox($r,[ref]$b) | Out-Null; ` +
          `@{width=$b.Right-$b.Left;height=$b.Bottom-$b.Top} | ConvertTo-Json -Compress ` +
          `} finally { [N.R]::DeleteObject($r) | Out-Null }`], { encoding: "utf8" }).trim());
        check("the palette host's native region stays around its cells",
          region.width <= module.width + 2 && region.height <= module.height + 2,
          JSON.stringify(region));
        const picture = await grab();
        const outside = [];
        for (let y = workArea.y + 40; y < workArea.y + workArea.height - 40; y += 80) {
          for (let x = workArea.x + 40; x < workArea.x + workArea.width - 40; x += 80) {
            if ([...existing, module.area].some((area) => x >= area.x - 30 &&
              x <= area.x + area.width + 30 && y >= area.y - 30 && y <= area.y + area.height + 30)) continue;
            outside.push(Math.abs(picture.green(x, y) - before.green(x, y)));
          }
        }
        const change = Math.max(0, ...outside);
        check(name, outside.length > 50 && change <= 3, `outside change ${change}, ${outside.length} samples`);
        const visible = module.cells.filter((cell) =>
          Math.abs(picture.green(cell.x, cell.y) - before.green(cell.x, cell.y)) > 6).length;
        check("the dragged module itself is visible", visible > 5, `${visible} changed cell centres`);
      };
      await checkPreview("creating a palette module leaves the rest of the screen unchanged");
      cursor = { x: workArea.x + workArea.width - 180, y: workArea.y + workArea.height - 180 };
      await mouse("mouseMove", cursor, { modifiers: ["leftButtonDown"] }, 700);
      await checkPreview("moving a palette module leaves the rest of the screen unchanged");
      await call("cancelPlaceholderDrag()", 300);
      await mouse("mouseUp", cursor, {}, 100);
      cursor = { ...rest };
      await tell({ topmost: true });
      host.setAlwaysOnTop(true);
      host.moveTop();
      if (process.env.E2E_PALETTE_VISUAL_ONLY) {
        await finish();
        return;
      }
    }

    // E2E_FRAMES_ONLY=1 skips straight to the frame checks.
    interactions: {
    if (process.env.E2E_FRAMES_ONLY) {
      await makeRoom();
      await tell({ pattern: "frame" });
      break interactions;
    }

    console.log("one host");
    check("one native window holds both modules",
      BrowserWindow.getAllWindows().length === 1 && Object.keys(await modules()).join() === "main,toolbox");
    await joined("the modules touch on one grid without overlap");
    const buttonCount = () => page("document.querySelectorAll('.window-button[data-action]:not([hidden])').length");
    check("the host has one set of controls and the toolbox has Split", await buttonCount() === 6);

    // Windows decides who gets a click from the window's shape.
    const handle = host.getNativeWindowHandle().readBigUInt64LE().toString();
    const hitTest = (points) => execFileSync("powershell", ["-NoProfile", "-Command",
      "Add-Type -Name U -Namespace N -MemberDefinition '" +
      "[StructLayout(LayoutKind.Sequential)] public struct P { public int X; public int Y; } " +
      '[DllImport("user32.dll")] public static extern System.IntPtr WindowFromPoint(P p); ' +
      '[DllImport("user32.dll")] public static extern System.IntPtr GetAncestor(System.IntPtr h, uint f); ' +
      `[DllImport("user32.dll")] public static extern bool SetProcessDPIAware();'; [N.U]::SetProcessDPIAware() | Out-Null; ` +
      points.map((point) => {
        const { x, y } = screen.dipToScreenPoint({ x: Math.round(point.x), y: Math.round(point.y) });
        return `$p = New-Object N.U+P; $p.X = ${x}; $p.Y = ${y}; [N.U]::GetAncestor([N.U]::WindowFromPoint($p), 2).ToInt64();`;
      }).join(" ")], { encoding: "utf8" }).trim().split(/\s+/);

    let now = await modules();
    const inside = [...now.main.cells, ...now.toolbox.cells].filter((_cell, index) => index % 11 === 0);
    const { main, toolbox } = now;
    const outside = [
      { x: main.area.x - 12, y: main.area.y + 200 },
      { x: main.area.x + 300, y: main.area.y - 12 },
      { x: main.area.x + 300, y: main.area.y + main.area.height + 12 },
      { x: toolbox.area.x + toolbox.area.width + 12, y: toolbox.area.y + 100 },
      // Below the shorter toolbox, beside main.
      { x: toolbox.area.x + 150, y: main.area.y + main.area.height - 15 },
    ];
    const hits = hitTest([...inside, ...outside]);
    check("clicks on either module reach the host",
      hits.slice(0, inside.length).every((hit) => hit === handle));
    check("clicks outside the shape reach the application behind",
      hits.slice(inside.length).every((hit) => hit === status().handle),
      `${hits.slice(inside.length)} expected ${status().handle}`);

    console.log("input");
    for (const id of ["main", "toolbox"]) {
      const added = await page(`window.electronAPI.createTextTool(${JSON.stringify(id)}, "input", { q: 0, r: 2 })`);
      if (!added.ok) throw new Error(`Could not add ${id} input: ${added.error}`);
    }
    await sleep(200);
    const typeInto = async (id, text) => {
      const box = await page(`(() => { const r = document.querySelector('input[aria-label="${id} input"]')
        .getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
      const bounds = host.getBounds();
      started = null;
      await mouse("mouseDown", { x: box.x + bounds.x, y: box.y + bounds.y }, {}, 100);
      await mouse("mouseUp", { x: box.x + bounds.x, y: box.y + bounds.y }, {}, 100);
      for (const character of text) host.webContents.sendInputEvent({ type: "char", keyCode: character });
      await sleep(200);
      return page(`document.querySelector('input[aria-label="${id} input"]').value`);
    };
    host.focus();
    check("typing works in the main module", await typeInto("main", "abc") === "abc");
    check("typing works in the toolbox module", await typeInto("toolbox", "xyz") === "xyz");
    check("clicking into a module's contents does not start a drag", started === null);

    console.log("splitting and rejoining");
    const splitButton = () => page(`document.querySelector('.window-button[title="Split"]').click()`);
    await splitButton();
    const firstDetachReady = await waitUntil(() =>
      BrowserWindow.getAllWindows().some((window) => window !== host && window.isVisible()), 10000);
    if (!firstDetachReady) throw new Error("The split host did not become visible");
    let detachedHost = BrowserWindow.getAllWindows().find((window) => window !== host);
    let detached = detachedHost && (await modules(detachedHost)).toolbox;
    check("Split creates a separate host without recreating the module",
      BrowserWindow.getAllWindows().length === 2 && Object.keys(await modules()).join() === "main" &&
      detached?.id === "toolbox");
    check("the detached toolbox retains its live input",
      await detachedHost?.webContents.executeJavaScript(
        `document.querySelector('input[aria-label="toolbox input"]').value`,
      ) === "xyz");
    const detachedArea = detached.area;
    await detachedHost.webContents.executeJavaScript("window.electronAPI.toggleMaximize()");
    await sleep(350);
    check("a detached module maximizes independently",
      (await modules(detachedHost)).toolbox.maximized);
    await detachedHost.webContents.executeJavaScript("window.electronAPI.toggleMaximize()");
    await sleep(350);
    check("restoring the detached module returns its original layout",
      same((await modules(detachedHost)).toolbox.area, detachedArea));
    await detachedHost?.webContents.executeJavaScript(`window.electronAPI.joinModule("toolbox")`);
    const firstJoinReady = await waitUntil(() =>
      BrowserWindow.getAllWindows().length === 1, 5000);
    check("programmatic join returns the same toolbox to the main host",
      firstJoinReady && Object.keys(await modules()).join() === "main,toolbox" &&
      await page(`document.querySelector('input[aria-label="toolbox input"]').value`) === "xyz");

    await splitButton();
    const secondDetachReady = await waitUntil(() =>
      BrowserWindow.getAllWindows().some((window) => window !== host && window.isVisible()), 10000);
    if (!secondDetachReady) throw new Error("The split host did not become visible");
    detachedHost = BrowserWindow.getAllWindows().find((window) => window !== host);
    detached = (await modules(detachedHost)).toolbox;
    const mainModule = (await modules()).main;
    const target = attachModule([mainModule], {
      id: "toolbox",
      width: detached.width,
      height: detached.height,
    }).find((module) => module.id === "toolbox");
    const currentCell = hexCells(detached.width, detached.height, detached.anchor, detached.area)[0];
    const targetCell = hexCells(target.area.width, target.area.height, target.anchor, target.area)[0];
    await sleep(2100);
    const snapStart = { ...currentCell };
    cursor = snapStart;
    await detachedHost.webContents.executeJavaScript(`window.electronAPI.startDrag({}, "toolbox")`);
    const snapDx = targetCell.x - currentCell.x;
    const snapDy = targetCell.y - currentCell.y;
    for (let step = 1; step <= 8; step++) {
      cursor = {
        x: Math.round(snapStart.x + snapDx * step / 8),
        y: Math.round(snapStart.y + snapDy * step / 8),
      };
      await detachedHost.webContents.executeJavaScript("window.electronAPI.moveDrag()");
      await sleep(50);
    }
    await detachedHost.webContents.executeJavaScript("window.electronAPI.endDrag()");
    await sleep(800);
    check("dragging a detached toolbox to the grid rejoins it",
      BrowserWindow.getAllWindows().length === 1 && Object.keys(await modules()).join() === "main,toolbox" &&
      await page(`document.querySelector('input[aria-label="toolbox input"]').value`) === "xyz");
    cursor = { ...rest };

    const splitOff = async () => {
      await splitButton();
      if (!await waitUntil(() =>
        BrowserWindow.getAllWindows().some((window) => window !== host && window.isVisible()), 10000)) {
        throw new Error("The split host did not become visible");
      }
      return BrowserWindow.getAllWindows().find((window) => window !== host);
    };
    detachedHost = await splitOff();
    const stays = (await modules(detachedHost)).toolbox;
    const attached = attachModule([(await modules()).main], { id: "toolbox", width: stays.width, height: stays.height })
      .find((module) => module.id === "toolbox");
    const cellOf = ({ area, anchor }) => hexCells(area.width, area.height, anchor, area)[0];
    await sleep(2100);
    await drag(cellOf(stays).x - cellOf(attached).x, cellOf(stays).y - cellOf(attached).y);
    const together = await waitUntil(() => BrowserWindow.getAllWindows().length === 1, 5000);
    check("dragging main onto a detached toolbox joins them where the toolbox is",
      together && same((await modules()).toolbox.area, stays.area),
      JSON.stringify({ toolbox: (await modules()).toolbox?.area, was: stays.area }));
    await joined("on one grid");
    // Back to the middle, so that there is room to resize.
    await drag(Math.round(workArea.x + (workArea.width - 700) / 2) - (await modules()).main.area.x, 0);

    // A press in main, moved across the join into the toolbox and released there.
    now = await modules();
    const from = now.main.cells.find((cell) => cell.x > now.main.area.x + now.main.area.width - 100 &&
      cell.y > now.main.area.y + 200);
    const before = await areas();
    const startCursor = { x: Math.round(from.x), y: Math.round(from.y) };
    cursor = { ...startCursor };
    started = null;
    // Opening the shape at drag start makes Windows report the real mouse, without a button, which would
    // drop the simulated press. A real press has the real mouse where the press is.
    host.setIgnoreMouseEvents(true);
    await mouse("mouseDown", cursor, {}, 150);
    for (let step = 1; step <= 6; step++) {
      // The pointer runs ahead of the window into the toolbox, as when events queue up.
      cursor = { x: startCursor.x + step * 10, y: startCursor.y + step * 5 };
      await mouse("mouseMove", { x: startCursor.x + step * 25, y: startCursor.y }, { modifiers: ["leftButtonDown"] }, 80);
    }
    await mouse("mouseUp", { x: startCursor.x + 150, y: startCursor.y }, {}, 300);
    host.setIgnoreMouseEvents(false);
    const after = await areas();
    check("a drag captured in one module carries on over the other",
      started?.module === "main" && after.every((area, index) =>
        area.x === before[index].x + 60 && area.y === before[index].y + 30),
      `${JSON.stringify(started)} ${JSON.stringify(after)}`);

    now = await modules();
    const seam = now.toolbox.cells.find((cell) =>
      now.main.cells.some((one) => near(cell, { x: one.x + HEX_WIDTH, y: one.y }) < 0.01) &&
      cell.y > now.toolbox.area.y + 150);
    for (const [label, point] of [["main", { x: seam.x - 30, y: seam.y }], ["toolbox", { x: seam.x - 5, y: seam.y }]]) {
      const pressed = await press(point);
      check(`the join does not resize from the ${label} side`,
        pressed?.module === label && pressed.edges.length === 0, JSON.stringify(pressed));
    }
    const leftCell = now.main.cells.reduce((a, b) => (b.x < a.x ? b : a));
    const rightCell = now.toolbox.cells.reduce((a, b) => (b.x > a.x ? b : a));
    let pressed = await press({ x: leftCell.x - 10, y: now.main.area.y + 200 });
    check("main's outer side resizes", pressed?.edges.join() === "left", JSON.stringify(pressed));
    pressed = await press({ x: rightCell.x + 10, y: now.toolbox.area.y + 150 });
    check("the toolbox's outer side resizes", pressed?.edges.join() === "right", JSON.stringify(pressed));

    console.log("moving and resizing");
    const initial = await areas();
    for (const [label, dx, dy, edges] of [
      ["right edge outwards", 130, 0, { right: true }],
      ["right edge inwards", -90, 0, { right: true }],
      ["left edge", -80, 0, { left: true }],
      ["top edge", 0, -140, { top: true }],
      ["bottom edge", 0, 150, { bottom: true }],
      ["corner", -75, -80, { left: true, top: true }],
    ]) {
      const old = await modules();
      await drag(dx, dy, edges);
      const next = await modules();
      check(`${label} resizes main and not the toolbox`,
        !same(next.main.area, old.main.area) && next.toolbox.width === old.toolbox.width &&
        next.toolbox.height === old.toolbox.height,
        JSON.stringify({ old: old.main.area, next: next.main.area, toolbox: [next.toolbox.width, next.toolbox.height] }));
      await joined(`${label} keeps the join`);
    }
    // Clicks the module's own button with that name, as the page sees a click.
    const click = async (module, title) => {
      const found = await page(`[...document.querySelectorAll('.window-button')]
        .filter((b) => !b.hidden && b.dataset.moduleId === '${module}' && b.title === '${title}').map((b) => {
          const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })`);
      const bounds = host.getBounds();
      const point = found.map(({ x, y }) => ({ x: x + bounds.x, y: y + bounds.y }))
        .at(0);
      if (!point) throw new Error(`No ${title} button on ${module}`);
      started = null;
      await mouse("mouseDown", point, {}, 100);
      await mouse("mouseUp", point, {}, 250);
      if (started) throw new Error(`Clicking ${title} on ${module} started a drag`);
    };
    await click("toolbox", "Split");
    await waitUntil(() => BrowserWindow.getAllWindows().some((window) => window !== host && window.isVisible()), 10000);
    const separateToolbox = BrowserWindow.getAllWindows().find((window) => window !== host);
    await separateToolbox.webContents.executeJavaScript(`document.querySelector('[data-action="close"]').click()`);
    await waitUntil(() => BrowserWindow.getAllWindows().length === 1, 5000);
    check("closing a separated toolbox closes only its window", BrowserWindow.getAllWindows().length === 1 &&
      Object.keys(await modules()).join() === "main" && await buttonCount() === 5);
    await click("main", "Toolbox");
    const reopened = await waitUntil(() =>
      BrowserWindow.getAllWindows().some((window) => window !== host && window.isVisible()), 10000);
    check("main's toolbox button opens it in its own window", reopened);
    const own = BrowserWindow.getAllWindows().find((window) => window !== host);
    await own.webContents.executeJavaScript(`window.electronAPI.joinModule("toolbox")`);
    await waitUntil(() => BrowserWindow.getAllWindows().length === 1, 5000);
    await joined("and programmatic join attaches it");
    for (const module of ["main"]) {
      const old = await areas();
      await click(module, "Maximize");
      const afterMaximize = await modules();
      check(`${module}'s maximize button maximizes the formation`, afterMaximize.main.maximized);
      await click(module, "Restore");
      check("and its restore button puts it back", same(await areas(), old));
      host.setAlwaysOnTop(false);
      await click(module, "Minimize");
      const minimized = await waitUntil(() => host.isMinimized());
      check(`${module}'s minimize button minimizes the host`, minimized);
      if (minimized) host.restore();
      const restored = await waitUntil(() => !host.isMinimized() && host.isVisible());
      host.setAlwaysOnTop(true);
      check("restoring brings both modules back", restored);
      await joined("still joined");
    }
    console.log("maximize");
    const normal = await areas();
    const everywhere = hexCells(workArea.width, workArea.height, cornerAnchor(workArea.width), workArea, true);
    await call("toggleMaximize()", 900);
    now = await modules();
    const overlaps = now.main.cells.filter((a) => now.toolbox.cells.some((b) => near(a, b) < HEX_RADIUS));
    check("maximized, the modules fill the screen without overlapping",
      now.main.maximized && !overlaps.length &&
      now.main.cells.length + now.toolbox.cells.length === everywhere.length,
      `${now.main.cells.length} + ${now.toolbox.cells.length} of ${everywhere.length}`);
    if (process.env.E2E_SHOTS) shot("maximized", await grab());
    await call("toggleMaximize()", 900);
    check("restore returns both modules", same(await areas(), normal), JSON.stringify(await areas()));
    for (const [module, at] of [["main", { x: rest.x, y: workArea.y + 40 }], ["toolbox", null]]) {
      const beforeMaximize = await areas();
      await call("toggleMaximize()", 900);
      const docked = (await modules())[module].area;
      cursor = at ?? { x: docked.x + 100, y: docked.y + 100 };
      await drag(-150, 160, {}, module);
      now = await modules();
      check(`dragging the maximized ${module} restores`, !now.main.maximized);
      await joined("and keeps the join");
      if (module === "toolbox") {
        check("a dragged toolbox carries on from where it was docked and main comes to it",
          now.toolbox.area.x === docked.x - 150 && now.main.width === beforeMaximize[0].width,
          `${now.toolbox.area.x} expected ${docked.x - 150}`);
      }
    }
    cursor = { ...rest };

    await call("toggleMaximize()", 900);
    const dockedAt = (await modules()).toolbox.area;
    const apart = await splitOff();
    now = await modules();
    const moved = (await modules(apart)).toolbox.area;
    check("splitting a maximized formation keeps main maximized and moves the toolbox inward",
      now.main.maximized && !now.toolbox && Math.hypot(moved.x - dockedAt.x, moved.y - dockedAt.y) > 50,
      JSON.stringify({ dockedAt, moved }));
    await call("toggleMaximize()", 900);
    await apart.webContents.executeJavaScript(`window.electronAPI.joinModule("toolbox")`);
    await waitUntil(() => BrowserWindow.getAllWindows().length === 1, 5000);
    await joined("and programmatic join brings it back");

    console.log("other applications");
    await tell({ cover: true });
    check("the test notices an application being covered", status().visibility === "hidden", status().visibility);
    await tell({ cover: false });
    host.moveTop();
    await sleep(600);
    check("the application behind is painting at rest", status().visibility === "visible");
    await call("startDrag({}, 'main')", 100);
    cursor = { x: rest.x + 60, y: rest.y + 20 };
    await call("moveDrag()", 900);
    check("and while the host is dragged", status().visibility === "visible", status().visibility);
    await call("endDrag()", 400);
    await call("toggleMaximize()", 1200);
    check("and while it is maximized", status().visibility === "visible", status().visibility);
    await call("toggleMaximize()", 900);
    cursor = { ...rest };

    console.log("appearance");
    // Return to the compact starting layout before measuring movement and resizing.
    now = await modules();
    cursor = { x: Math.round(now.main.area.x + now.main.width / 2), y: Math.round(now.main.area.y + now.main.height / 2) };
    await drag(initial[0].width - now.main.width, initial[0].height - now.main.height,
      { right: true, bottom: true });
    now = await modules();
    await drag(initial[0].x - now.main.area.x, initial[0].y - now.main.area.y);
    now = await modules();
    const resetAreas = await areas();
    const baselineRestored = resetAreas[0].x === initial[0].x && resetAreas[0].y === initial[0].y &&
      Math.abs(resetAreas[0].width - initial[0].width) < HEX_WIDTH &&
      Math.abs(resetAreas[0].height - initial[0].height) < HEX_WIDTH &&
      resetAreas[1].width === initial[1].width && resetAreas[1].height === initial[1].height;
    check("frame tests restore a grid-equivalent starting layout", baselineRestored, JSON.stringify(resetAreas));
    await makeRoom();
    now = await modules();
    cursor = { x: Math.round(now.main.area.x + now.main.width / 2), y: Math.round(now.main.area.y + now.main.height / 2) };
    if (process.env.E2E_SHOTS) shot("checker", await grab());

    const row = now.toolbox.cells.find((cell) =>
      now.main.cells.some((one) => near(cell, { x: one.x + HEX_WIDTH, y: one.y }) < 0.01) &&
      cell.y > now.toolbox.area.y + 180);
    const joinX = row.x - HEX_WIDTH / 2;
    // A dark shape 80px to one side of the join shows whether the blur mixes across it.
    await tell({ pattern: "circle", x: Math.round(joinX - 80 - workArea.x), y: Math.round(row.y - workArea.y) });
    let picture = await grab();
    shot("blur-circle", picture);
    const profile = [];
    // Cells are 40px wide, so the samples stay clear of the upright outlines at 0 and 40px.
    const offsets = [-34, -30, -26, -22, -18, -14, -10, -6, 6, 10, 14, 18, 22, 26, 30, 34];
    for (const dx of offsets) {
      const values = [-7, -5, -3, 3, 5, 7].map((dy) => picture.green(joinX + dx, row.y + dy));
      profile.push(median(values));
    }
    // The change per pixel across the join, compared with that on either side of it.
    const slope = (a, b) => Math.abs(profile[offsets.indexOf(b)] - profile[offsets.indexOf(a)]) / (b - a);
    const across = slope(-6, 6);
    const beside = Math.max(slope(-22, -6), slope(6, 22));
    console.log(`  green at ${offsets[0]}..${offsets.at(-1)}px from the join: ${profile.join(" ")}`);
    check("the blur runs smoothly across the join",
      Math.abs(profile.at(-1) - profile[0]) > 20 && across <= beside * 1.5 + 0.3,
      `per pixel ${across.toFixed(2)} across, ${beside.toFixed(2)} beside`);

    await tell({ pattern: "gray" });
    picture = await grab();
    const brightness = (x) => median([-8, -6, -4, -2, 0, 2, 4, 6, 8].map((dy) =>
      Math.max(...[-1, 0, 1].map((dx) => picture.green(x + dx, row.y + dy)))));
    const joinLine = brightness(joinX);
    const innerLine = brightness(joinX - HEX_WIDTH);
    const fill = picture.green(joinX - HEX_WIDTH / 2, row.y);
    console.log(`  outline green: join ${joinLine}, inside a module ${innerLine}, fill ${fill}`);
    check("the outline at the join is no brighter than elsewhere",
      innerLine > fill + 10 && Math.abs(joinLine - innerLine) <= 3);

    await tell({ pattern: "checker" });
    const flat = await page("[...document.querySelectorAll('#honeycomb-cells path')].map((p) => p.getAttribute('d'))");
    await mouse("mouseMove", { x: joinX, y: row.y }, {}, 700);
    const tilted = await page("[...document.querySelectorAll('#honeycomb-cells path')].map((p) => p.getAttribute('d'))");
    const order = [...(await modules()).main.cells, ...(await modules()).toolbox.cells];
    const changed = order.filter((_cell, index) => flat[index] !== tilted[index]);
    check("the hover tilt continues across the join",
      changed.some((cell) => cell.x < joinX) && changed.some((cell) => cell.x > joinX));
    if (process.env.E2E_SHOTS) shot("hover-join", await grab());
    await mouse("mouseMove", { x: initial[0].x - 40, y: initial[0].y - 40 }, {}, 100);
    await page("document.body.dispatchEvent(new PointerEvent('pointerleave'))");
    await sleep(700);
    await tell({ pattern: "frame" });
    }

    console.log("frames");
    let redraws = 0;
    const countRedraw = () => redraws++;
    await sleep(500);
    host.webContents.ipc.on("honeycomb-drawn", countRedraw);
    await sleep(500);
    host.webContents.ipc.removeListener("honeycomb-drawn", countRedraw);
    check("a resting host stops redrawing", redraws === 0, `${redraws} redraws in 500ms`);
    const recorder = new BrowserWindow({ show: false, webPreferences: { backgroundThrottling: false } });
    await recorder.loadFile(path.join(folder, "recorder.html"));
    const [source] = await desktopCapturer.getSources({ types: ["screen"], thumbnailSize: { width: 0, height: 0 } });
    const physical = (value) => Math.round(value * scaleFactor);
    // Room around the formation for its tested movement and resize range.
    const cells = Object.values(await modules()).flatMap((module) => module.cells);
    const withMargin = (values, start, length) => {
      const low = Math.max(start, Math.min(...values) - 180);
      return { low: physical(low - start), size: physical(Math.min(start + length, Math.max(...values) + 180) - low) };
    };
    const columns = withMargin(cells.map((cell) => cell.x), screenBounds.x, screenBounds.width);
    const rows = withMargin(cells.map((cell) => cell.y), screenBounds.y, screenBounds.height);
    const region = { x: columns.low, y: rows.low, width: columns.size, height: rows.size };
    await recorder.webContents.executeJavaScript(`start(${JSON.stringify(source.id)},
      ${physical(screenBounds.width)}, ${physical(screenBounds.height)}, ${JSON.stringify(region)})`);
    const inRecorder = (code) => recorder.webContents.executeJavaScript(code);
    // The reference is the backdrop alone.
    host.hide();
    await sleep(1000);
    await inRecorder("keepReference()");
    host.showInactive();
    host.moveTop();
    const visibleDeadline = Date.now() + 5000;
    let visibleCount = 0;
    while (Date.now() < visibleDeadline && visibleCount < 2500) {
      await sleep(200);
      visibleCount = (await inRecorder("stats()")).count;
    }
    if (visibleCount < 2500) {
      throw new Error("The screen recorder did not capture the visible formation");
    }

    const record = async (action, watched) => {
      const before = JSON.stringify(realCursor());
      const point = realCursor();
      const cursorX = physical(point.x - screenBounds.x) - region.x;
      const cursorY = physical(point.y - screenBounds.y) - region.y;
      const scope = {
        include: Array.isArray(watched) ? watched :
          watched?.include ?? [{ x: 0, y: 0, width: region.width, height: region.height }],
        exclude: [
          ...(Array.isArray(watched) ? [] : watched?.exclude ?? []),
          { x: cursorX - 16, y: cursorY - 16, width: 32, height: 32 },
        ],
      };
      await inRecorder(`record(${JSON.stringify(scope)})`);
      await sleep(100);
      await action();
      await sleep(300);
      if (JSON.stringify(realCursor()) !== before) console.log("  (the real mouse moved during this recording)");
      return inRecorder("finish()");
    };
    // The real pointer is captured too, so only what lies inside the modules is compared.
    const moduleRects = (await areas()).map((area) => ({
      x: physical(area.x - screenBounds.x) - region.x,
      y: physical(area.y - screenBounds.y) - region.y,
      width: physical(area.width),
      height: physical(area.height),
    }));
    await page("document.activeElement instanceof HTMLInputElement && document.activeElement.blur()");
    await sleep(700);
    const activeElement = await page("document.activeElement.tagName");
    check("frame test has no focused input", activeElement !== "INPUT", activeElement);
    const pressRelease = await record(async () => {
      await call("startDrag({}, 'main')", 100);
      await call("endDrag()", 100);
    }, moduleRects);
    const noise = Math.max(0, ...pressRelease.map((frame) => frame.changed));
    const noisiest = pressRelease.reduce((best, frame) => frame.changed > best.changed ? frame : best);
    if (noise) {
      const idle = await record(async () => {}, moduleRects);
      const idleNoise = Math.max(0, ...idle.map((frame) => frame.changed));
      console.log(`  no-op capture changed ${idleNoise} samples in ${idle.length} frames`);
    }
    check("pressing and releasing changes no pixels", noise === 0,
      `${noise} samples changed in ${pressRelease.length} frames${
        noisiest.changedBounds ? ` around ${JSON.stringify(noisiest.changedBounds)}` : ""}`);

    // Every frame has to lie between the pictures before and after, and only move one way.
    const smooth = (name, frames) => {
      const [first, last] = [frames[0], frames.at(-1)];
      if (frames.length < 2) return check(name, false, "nothing changed");
      // Otherwise an empty or unchanging picture would pass.
      const moved = Math.max(...["left", "right", "top", "bottom"].map((key) => Math.abs(last[key] - first[key])));
      if (!(Math.min(first.count, last.count) > 2500 && moved > 60)) {
        return check(name, false, `formation not seen to change: ${JSON.stringify([first, last])}`);
      }
      const problems = [];
      const floor = Math.min(first.count, last.count) * 0.97;
      for (const key of ["left", "right", "top", "bottom"]) {
        const direction = Math.sign(last[key] - first[key]);
        const low = Math.min(first[key], last[key]) - 8;
        const high = Math.max(first[key], last[key]) + 8;
        let furthest = first[key];
        for (const [index, frame] of frames.entries()) {
          if (frame[key] < low || frame[key] > high) problems.push(`frame ${index} ${key} ${frame[key]} outside`);
          if (direction && (frame[key] - furthest) * direction < -8) problems.push(`frame ${index} ${key} went back`);
          if (direction && (frame[key] - furthest) * direction > 0) furthest = frame[key];
        }
      }
      for (const [index, frame] of frames.entries()) {
        if (frame.count < floor) problems.push(`frame ${index} shows ${frame.count} of ${Math.round(floor)}`);
      }
      return check(`${name} (${frames.length} frames)`, !problems.length,
        problems.length ? `${problems.slice(0, 5).join("; ")}; endpoints ${JSON.stringify([first, last])}` : "");
    };
    for (const [name, dx, dy, edges] of [
      ["moving right and down", 160, 80, {}],
      ["moving back", -160, -80, {}],
      ["widening to the right", 200, 0, { right: true }],
      ["narrowing from the right", -200, 0, { right: true }],
      ["widening to the left", -160, 0, { left: true }],
      ["narrowing from the left", 160, 0, { left: true }],
      ["heightening upwards", 0, -120, { top: true }],
      ["lowering the top edge", 0, 120, { top: true }],
    ]) {
      const before = await areas();
      const frames = await record(() => drag(dx, dy, edges, "main", 10));
      const after = await areas();
      if (name === "widening to the right") {
        console.log(`  resize geometry: ${JSON.stringify({ before: before[0], after: after[0] })}`);
      }
      smooth(`${name} is steady`, frames);
    }
    for (const name of ["maximizing", "restoring"]) {
      smooth(`${name} is steady`, await record(() => call("toggleMaximize()", 450)));
    }
    recorder.destroy();

    console.log("closing");
    const quit = new Promise((resolve) => {
      app.once("will-quit", (event) => {
        event.preventDefault();
        check("main's close button closes the app", BrowserWindow.getAllWindows().length === 0);
        finish().then(resolve);
      });
    });
    await page(`[...document.querySelectorAll('.window-button')]
      .find((b) => b.dataset.moduleId === 'main' && b.title === 'Close').click()`);
    const closed = await Promise.race([quit, sleep(5000).then(() => false)]);
    if (closed === false) throw new Error("The main close button did not close the test app");
  }).catch(async (error) => {
    console.error(error);
    failures++;
    await finish();
  });
}
