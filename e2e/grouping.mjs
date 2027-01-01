// Drives the real app through the grouping behaviour, with a temporary user-data folder:
//   .\node_modules\.bin\electron.cmd e2e\grouping.mjs
// Windows appear on screen for about half a minute. Leave the mouse alone meanwhile.
import { app, BrowserWindow, screen } from "electron";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { HEX_RADIUS, HEX_WIDTH, hexCells, ROW_HEIGHT } from "../ui/honeycomb.js";

const PHASES = ["group", "reopen", "reopen-maximized", "after-interrupt", "missing-display"];
const phase = process.env.E2E_PHASE;

if (!phase) {
  const folder = mkdtempSync(path.join(tmpdir(), "hexp-e2e-"));
  writeFileSync(path.join(folder, "window-state.json"), JSON.stringify({
    main: { x: 600, y: 320, width: 640, height: 400, anchor: { x: 0, y: 0 }, maximized: false },
    toolbox: { x: 1360, y: 340, width: 400, height: 320, anchor: { x: 0, y: 0 }, maximized: false },
  }));
  let failed = 0;
  for (const name of PHASES) {
    console.log(`\n${name}`);
    const run = spawnSync(process.execPath, [fileURLToPath(import.meta.url)],
      { encoding: "utf8", timeout: 90000, env: { ...process.env, E2E_PHASE: name, E2E_FOLDER: folder } });
    process.stdout.write(`${run.stdout}${run.stderr}`);
    // Not the exit code, as one phase ends by being killed.
    if (!/^done 0\r?$/m.test(run.stdout)) failed++;
  }
  rmSync(folder, { recursive: true, force: true });
  console.log(failed ? `\n${failed} phase(s) failed` : "\nall phases passed");
  app.exit(failed ? 1 : 0);
} else {
  await drive();
}

async function drive() {
  const folder = process.env.E2E_FOLDER;
  app.setPath("userData", folder);
  const stateFile = path.join(folder, "window-state.json");
  const expectedFile = path.join(folder, "expected.json");
  const state = () => JSON.parse(readFileSync(stateFile, "utf8"));
  if (phase === "missing-display") {
    const saved = state();
    for (const member of saved.__groups[0].members) member.layout.area.x += 20000;
    saved.main.x += 20000;
    saved.toolbox.x += 20000;
    writeFileSync(stateFile, JSON.stringify(saved));
  }
  await import("../electron/main.js");

  let failures = 0;
  const check = (name, ok, detail = "") => {
    if (!ok) failures++;
    console.log(`  ${ok ? "ok  " : "FAIL"} ${name}${ok || !detail ? "" : `: ${detail}`}`);
  };
  const finish = () => {
    console.log(`done ${failures}`);
    app.exit(failures ? 1 : 0);
  };
  const sleep = (ms = 250) => new Promise((resolve) => setTimeout(resolve, ms));
  const win = (name) => BrowserWindow.getAllWindows()
    .find((each) => each.webContents.getURL().includes(`window=${name}`));
  const call = async (name, code, wait) => {
    await win(name).webContents.executeJavaScript(`window.electronAPI.${code}`);
    await sleep(wait);
  };
  const waitFor = async (name) => {
    for (let tries = 0; tries < 50 && !win(name)?.isVisible(); tries++) await sleep(100);
    await sleep(700);
  };
  let cursor = { x: 900, y: 500 };

  const layout = async (name) => {
    const value = await win(name).webContents.executeJavaScript("window.electronAPI.getLayout()");
    const bounds = win(name).getBounds();
    return {
      ...value,
      area: { x: bounds.x + value.offset.x, y: bounds.y + value.offset.y, width: value.width, height: value.height },
      others: value.neighbours.map(({ x, y }) => ({ x: x + bounds.x, y: y + bounds.y })),
    };
  };
  const cells = async (name) => {
    const { width, height, anchor, area, maximized, others } = await layout(name);
    const all = hexCells(width, height, anchor, area, maximized);
    return maximized
      ? all.filter((cell) => !others.some((other) => Math.hypot(other.x - cell.x, other.y - cell.y) < HEX_RADIUS))
      : all;
  };
  const near = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const measure = async () => {
    const [main, toolbox] = [await cells("main"), await cells("toolbox")];
    let closest = Infinity;
    let contacts = 0;
    for (const a of main) {
      for (const b of toolbox) {
        const distance = near(a, b);
        closest = Math.min(closest, distance);
        if (distance < HEX_WIDTH + 1) contacts++;
      }
    }
    return { closest, contacts, main, toolbox };
  };
  const joined = async (name, contacts) => {
    const now = await measure();
    check(name, Math.abs(now.closest - HEX_WIDTH) < 0.01 && (contacts === undefined || now.contacts === contacts),
      `closest ${now.closest.toFixed(2)}, contacts ${now.contacts}, expected ${contacts ?? "any"}`);
    return now;
  };
  const drag = async (name, dx, dy, edges = {}, steps = 4) => {
    const start = { ...cursor };
    await call(name, `startDrag(${JSON.stringify(edges)})`, 100);
    for (let step = 1; step <= steps; step++) {
      cursor = { x: Math.round(start.x + dx * step / steps), y: Math.round(start.y + dy * step / steps) };
      await call(name, "moveDrag()", 60);
    }
    await call(name, "endDrag()", 400);
    cursor = start;
  };
  const areas = async () => [(await layout("main")).area, (await layout("toolbox")).area];
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const samePlaces = (a, b) => a.length === b.length && a.every((cell, index) => near(cell, b[index]) < 0.01);
  const finishAfterQuit = (last) => app.on("will-quit", (event) => {
    event.preventDefault();
    last?.();
    finish();
  });

  app.whenReady().then(async () => {
    screen.getCursorScreenPoint = () => ({ ...cursor });
    const { workArea } = screen.getPrimaryDisplay();
    await waitFor("main");
    const expected = phase === "group" ? null : JSON.parse(readFileSync(expectedFile, "utf8"));

    if (phase === "group") {
      await call("main", "openToolbox()", 200);
      await waitFor("toolbox");
      // Main's even rows end at 1220, so the toolbox fits from 1240.
      await drag("toolbox", 1245 - 1360, 0);
      let now = await joined("snaps on release");
      check("group is saved", state().__groups?.[0]?.members.length === 2);
      const { contacts } = now;

      for (const [label, dx, dy, edges] of [
        ["right edge outwards", 130, 0, { right: true }],
        ["right edge inwards", -90, 0, { right: true }],
        ["left edge", -70, 0, { left: true }],
        ["top edge", 0, -150, { top: true }],
        ["bottom edge", 0, 150, { bottom: true }],
        ["corner", 75, 80, { right: true, bottom: true }],
      ]) {
        const size = (await layout("main")).area;
        await drag("main", dx, dy, edges);
        const after = (await layout("main")).area;
        check(`${label} resizes main`, after.width !== size.width || after.height !== size.height);
        await joined(`${label} keeps the join`, contacts);
      }
      const [mainBefore, toolboxBefore] = await areas();
      await drag("toolbox", 80, 0, { right: true });
      const [mainAfter, toolboxAfter] = await areas();
      check("the toolbox's outer edge resizes main", mainAfter.width === mainBefore.width + 80);
      check("the toolbox keeps its size",
        toolboxAfter.width === toolboxBefore.width && toolboxAfter.height === toolboxBefore.height);
      await joined("and the join stays", contacts);

      now = await measure();
      const seam = now.toolbox.find((cell) =>
        now.main.some((one) => near(cell, { x: one.x + HEX_WIDTH, y: one.y }) < 0.01));
      let edgesSent;
      win("main").webContents.ipc.on("drag-start", (_event, edges) => {
        edgesSent = edges;
      });
      const press = async (point) => {
        const bounds = win("main").getBounds();
        const at = { x: Math.round(point.x - bounds.x), y: Math.round(point.y - bounds.y), button: "left",
          clickCount: 1 };
        edgesSent = null;
        win("main").webContents.sendInputEvent({ type: "mouseDown", ...at });
        await sleep(200);
        win("main").webContents.sendInputEvent({ type: "mouseUp", ...at });
        await sleep(200);
        return edgesSent;
      };
      const atJoin = await press({ x: seam.x - 30, y: seam.y });
      check("pressing at the join does not resize", atJoin && !atJoin.right, JSON.stringify(atJoin));
      const leftCell = now.main.reduce((a, b) => (b.x < a.x ? b : a));
      const atSide = await press({ x: leftCell.x - 10, y: leftCell.y + 2 * ROW_HEIGHT });
      check("pressing at an outer side resizes", atSide?.left === true, JSON.stringify(atSide));

      // Which window Windows gives the pointer to on either side of the join.
      const handle = (name) => win(name).getNativeWindowHandle().readBigUInt64LE().toString();
      const user32 = "Add-Type -Name U -Namespace N -MemberDefinition '" +
        "[StructLayout(LayoutKind.Sequential)] public struct P { public int X; public int Y; } " +
        '[DllImport("user32.dll")] public static extern System.IntPtr WindowFromPoint(P p); ' +
        '[DllImport("user32.dll")] public static extern System.IntPtr GetAncestor(System.IntPtr h, uint f); ' +
        `[DllImport("user32.dll")] public static extern bool PostMessage(System.IntPtr h, uint m, System.IntPtr w, System.IntPtr l);';`;
      const powershell = (script) =>
        execFileSync("powershell", ["-NoProfile", "-Command", user32 + script], { encoding: "utf8" });
      const onJoin = now.toolbox.flatMap((cell) => {
        const beside = now.main.find((one) => near(cell, { x: one.x + HEX_WIDTH, y: one.y }) < 0.01);
        return beside ? [[beside, "main"], [cell, "toolbox"]] : [];
      });
      for (const name of ["main", "toolbox"]) {
        win(name).setAlwaysOnTop(true);
        win(name).moveTop();
      }
      await sleep(500);
      const hit = powershell(onJoin.map(([cell]) =>
        `$p = New-Object N.U+P; $p.X = ${Math.round(cell.x)}; $p.Y = ${Math.round(cell.y)}; ` +
        "[N.U]::GetAncestor([N.U]::WindowFromPoint($p), 2).ToInt64();").join(" ")).trim().split(/\s+/);
      const wrong = onJoin.filter(([, name], index) => hit[index] !== handle(name)).length;
      check("each side of the join gets its own clicks", onJoin.length > 0 && !wrong,
        `${wrong} of ${onJoin.length} points`);
      for (const name of ["main", "toolbox"]) win(name).setAlwaysOnTop(false);

      const normal = await measure();
      const normalAreas = await areas();
      await call("toolbox", "toggleMaximize()", 900);
      const full = await measure();
      const everywhere = hexCells(workArea.width, workArea.height,
        { x: workArea.width % HEX_WIDTH, y: 0 }, workArea, true);
      check("maximizing from the toolbox maximizes main, not the toolbox",
        (await layout("main")).maximized && !(await layout("toolbox")).maximized);
      check("no overlap when maximized", full.closest > HEX_WIDTH - 0.01, `closest ${full.closest}`);
      check("the two fill the screen exactly", full.main.length + full.toolbox.length === everywhere.length,
        `${full.main.length} + ${full.toolbox.length} of ${everywhere.length}`);
      check("the toolbox is against the right edge",
        workArea.x + workArea.width - Math.max(...full.toolbox.map((cell) => cell.x)) <= 1.5 * HEX_WIDTH);
      const saved = state().__groups[0].members;
      check("saved as maximized with the earlier layout", saved[0].layout.maximized &&
        saved[0].layout.area.width === normalAreas[0].width && saved[1].layout.area.x === normalAreas[1].x);
      await call("main", "toggleMaximize()", 900);
      check("restore returns both areas", same(await areas(), normalAreas), JSON.stringify(await areas()));
      check("restore returns the same cells", samePlaces((await measure()).toolbox, normal.toolbox));

      await call("main", "toggleMaximize()", 900);
      cursor = { x: 900, y: 40 };
      await drag("main", 100, 300);
      check("dragging the maximized main restores", !(await layout("main")).maximized);
      await joined("and keeps the join", normal.contacts);
      await call("main", "toggleMaximize()", 900);
      const docked = (await areas())[1];
      cursor = { x: docked.x + 100, y: docked.y + 100 };
      await drag("toolbox", -400, 120);
      check("dragging the docked toolbox restores", !(await layout("main")).maximized);
      await joined("and keeps the join", normal.contacts);
      check("the toolbox stays where it was dragged", (await areas())[1].x === docked.x - 400);

      await call("toolbox", "minimizeWindow()", 800);
      check("minimizing the toolbox minimizes both", win("main").isMinimized() && win("toolbox").isMinimized());
      win("main").restore();
      await sleep(800);
      check("restoring main restores both", !win("main").isMinimized() && !win("toolbox").isMinimized());
      // What a click on the taskbar button sends.
      const systemCommand = (name, command) =>
        powershell(`[N.U]::PostMessage([IntPtr]${handle(name)}, 0x0112, [IntPtr]${command}, [IntPtr]::Zero) | Out-Null`);
      systemCommand("main", 0xF020);
      await sleep(900);
      check("a system minimize takes both", win("main").isMinimized() && win("toolbox").isMinimized());
      systemCommand("toolbox", 0xF120);
      await sleep(900);
      check("a system restore brings both", !win("main").isMinimized() && !win("toolbox").isMinimized());
      await joined("still joined", normal.contacts);

      await call("main", "toggleMaximize()", 900);
      await call("toolbox", "separateWindow()", 900);
      check("separating while maximized keeps main maximized", (await layout("main")).maximized);
      check("and main fills the screen again", (await cells("main")).length === everywhere.length);
      check("the saved group is gone", state().__groups.length === 0);
      await call("main", "toggleMaximize()", 900);
      await sleep(1500);

      const join = async () => {
        const [main, toolbox] = await areas();
        const right = Math.max(...(await cells("main")).map((cell) => cell.x));
        cursor = { x: 900, y: 500 };
        await drag("toolbox", right + HEX_WIDTH / 2 + 5 - toolbox.x, main.y + 20 - toolbox.y);
      };
      await join();
      await joined("rejoins deliberately");
      win("toolbox").close();
      await sleep(700);
      check("closing the toolbox closes only it", Boolean(win("main")) && !win("toolbox"));
      check("and removes it from the saved group", state().__groups.length === 0);
      await call("main", "openToolbox()", 200);
      await waitFor("toolbox");
      await join();
      await joined("joins again");
      await drag("main", -120, 60);
      writeFileSync(expectedFile, JSON.stringify({ areas: await areas(), contacts: (await measure()).contacts }));
      finishAfterQuit(() => {
        check("closing main closes the app", BrowserWindow.getAllWindows().length === 0);
        check("and keeps the group for next time", state().__groups?.[0]?.members.length === 2);
      });
      win("main").close();
      return;
    }

    await waitFor("toolbox");
    check("both windows open again", Boolean(win("main")) && Boolean(win("toolbox")));
    check("no duplicates", BrowserWindow.getAllWindows().length === 2);

    if (phase === "reopen") {
      check("at the same places", same(await areas(), expected.areas), JSON.stringify(await areas()));
      await joined("joined", expected.contacts);
      await call("main", "openToolbox()");
      check("opening the toolbox again adds nothing", BrowserWindow.getAllWindows().length === 2);
      await call("main", "toggleMaximize()", 900);
      finishAfterQuit();
      app.quit();
      return;
    }

    if (phase === "reopen-maximized") {
      check("reopens maximized", (await layout("main")).maximized && !(await layout("toolbox")).maximized);
      check("without overlap", (await measure()).closest > HEX_WIDTH - 0.01);
      await call("toolbox", "toggleMaximize()", 900);
      check("restores the earlier places", same(await areas(), expected.areas), JSON.stringify(await areas()));
      await joined("joined", expected.contacts);
      await drag("main", 90, -40);
      writeFileSync(expectedFile, JSON.stringify({ areas: await areas(), contacts: expected.contacts }));
      // Stops without any window being closed, as stopping from VS Code does.
      console.log(`done ${failures}`);
      await sleep(500);
      process.kill(process.pid);
      return;
    }

    if (phase === "after-interrupt") {
      check("keeps the places from before the interruption", same(await areas(), expected.areas),
        JSON.stringify(await areas()));
      await joined("joined", expected.contacts);
      finishAfterQuit();
      app.quit();
      return;
    }
    const visible = (area) => area.x < workArea.x + workArea.width && area.x + area.width > workArea.x;
    check("a group saved on a missing screen opens on this one", (await areas()).every(visible),
      JSON.stringify(await areas()));
    await joined("joined", expected.contacts);
    finish();
  }).catch((error) => {
    console.error(error);
    app.exit(1);
  });
}
