// NoxEngine native SDK bridge, web side (crates/nox_engine/src/platform_bridge.rs, `web`).
//
// The engine calls noxBridge.call(id, name, argsJson): a JSON answer now, or null and later
// noxBridge.post(id, answer) (polled each frame). Modules (game.json "web": {"modules": [..]},
// platform/web/modules/<name>/module.js or the game's web/modules/<name>/module.js) export a
// default function(config) returning {name, handles(op), call(id, op, args)}; `call` returns an
// answer object, or null to post one later. analytics.*, crash.* and consent.set go to every module
// that handles them; other messages to the first. A message no module handles is answered
// {nox_unhandled: true}: the engine's mock answers it (test ads, analytics in the console).
// clipboard.copy {text} is the page's own: navigator.clipboard, answered {copied} once it settles.
// text.* is the page's own too: the hidden field the browser keyboard types into (below).
(function () {
  const modules = [];
  const results = [];
  // The hidden field the browser's keyboard types into while a game UI text field has focus; the
  // engine mirrors it (layout/field.rs). Same messages as Android's NoxText, plus text.fields
  // {fields: [[node, left, top, right, bottom]]} (fractions of the canvas): a phone browser opens
  // its keyboard only for a focus inside the tap's own handler, so a tap on a field focuses here.
  const text = (() => {
    let input = null, node = "", fields = [], seq = 0, sent = null, keyboard = 0, tabIndex = null, down = null;
    const emit = (ev) => window.noxBridge.post(0, ev);
    const canvas = () => document.getElementById("nox-canvas") || document.querySelector("canvas");
    const points = (s, units) => [...s.slice(0, units)].length;
    const units = (s, points) => [...s].slice(0, points).join("").length;
    const changed = () => {
      if (!node) return;
      const t = input.value, a = input.selectionStart ?? t.length, b = input.selectionEnd ?? t.length;
      if (sent && sent[0] === t && sent[1] === a && sent[2] === b) return;
      sent = [t, a, b];
      seq++;
      emit({ event: "text.change", node, text: t, sel: [points(t, a), points(t, b)], seq });
    };
    const show = (t, sel) => {
      input.value = t;
      const n = [...t].length, at = (i) => units(t, Math.max(0, Math.min(sel ? sel[i] : n, n)));
      const a = at(0), b = at(1);
      input.setSelectionRange(Math.min(a, b), Math.max(a, b), a > b ? "backward" : "forward");
      sent = [t, input.selectionStart, input.selectionEnd];
    };
    const leave = () => { if (node) emit({ event: "text.blur", node }); };
    // The keyboard is what the visual viewport lost at the canvas's bottom, in canvas pixels.
    const measure = () => {
      const c = canvas(), vv = window.visualViewport;
      if (!c || !vv) return;
      const r = c.getBoundingClientRect();
      const h = Math.round(Math.max(0, r.bottom - (vv.offsetTop + vv.height)) * (c.height / Math.max(1, r.height)));
      if (h === keyboard) return;
      const hidden = keyboard > 0 && h === 0;
      keyboard = h;
      emit({ event: "keyboard", height: h });
      if (hidden) leave();
    };
    const tap = (x, y) => {
      const c = canvas();
      // A drag (a scroll) ending over a field isn't a tap: the engine won't focus it.
      if (!c || !fields.length || !down || Math.hypot(x - down[0], y - down[1]) > 12) return;
      const r = c.getBoundingClientRect(), u = (x - r.left) / r.width, v = (y - r.top) / r.height;
      if (fields.some(([, l, t, rt, b]) => u >= l && u <= rt && v >= t && v <= b)) input.focus({ preventScroll: true });
    };
    const create = () => {
      input = document.createElement("input");
      input.type = "text";
      input.autocomplete = "off";
      input.spellcheck = false;
      input.setAttribute("autocorrect", "off");
      input.setAttribute("enterkeyhint", "done");
      // 16px: iOS zooms the page to a smaller field. At the top it never scrolls the page to show it.
      input.style.cssText = "position:fixed;left:0;top:0;width:1px;height:1px;opacity:0;border:0;padding:0;margin:0;font-size:16px;pointer-events:none;-webkit-user-select:text;user-select:text";
      document.body.appendChild(input);
      input.addEventListener("input", changed);
      document.addEventListener("selectionchange", () => document.activeElement === input && changed());
      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter") { e.preventDefault(); if (node) emit({ event: "text.submit", node }); }
        else if (e.key === "Escape") { e.preventDefault(); leave(); }
        else if (e.key === "Tab") { e.preventDefault(); if (node) emit({ event: "text.next", node, back: e.shiftKey }); }
      });
      document.addEventListener("pointerdown", (e) => { down = [e.clientX, e.clientY]; }, true);
      document.addEventListener("pointerup", (e) => tap(e.clientX, e.clientY), true);
      document.addEventListener("touchend", (e) => { const t = e.changedTouches[0]; if (t) tap(t.clientX, t.clientY); }, true);
      if (window.visualViewport) {
        visualViewport.addEventListener("resize", measure);
        visualViewport.addEventListener("scroll", measure);
      }
    };
    const modes = { integer: "numeric", decimal: "decimal", pin: "numeric", email: "email" };
    return (name, args) => {
      if (!input) create();
      if (name === "text.fields") fields = args.fields || [];
      else if (name === "text.focus") {
        node = String(args.node || "");
        input.inputMode = modes[args.content] || "text";
        input.autocapitalize = args.content === "name" ? "words" : "off";
        // winit focuses the canvas on every press, which would close the keyboard for a caret tap;
        // a canvas without tabindex can't take focus, so the field stays until the engine says.
        const c = canvas();
        if (c && c.hasAttribute("tabindex")) {
          tabIndex = c.getAttribute("tabindex");
          c.removeAttribute("tabindex");
        }
        input.focus({ preventScroll: true });
        show(String(args.text || ""), args.sel);
      } else if (name === "text.set") {
        // The player typed again since the edit this answers: theirs is newer.
        if (args.seq === seq) show(String(args.text || ""), args.sel);
      } else if (name === "text.blur") {
        node = "";
        const c = canvas();
        if (c && tabIndex !== null) c.setAttribute("tabindex", tabIndex);
        tabIndex = null;
        if (c && document.activeElement === input) c.focus({ preventScroll: true });
      } else if (name === "text.key" && node) {
        const a = input.selectionStart, b = input.selectionEnd, t = input.value;
        if (args.key === "Backspace") {
          if (a !== b) input.setRangeText("", a, b, "end");
          else if (a > 0) input.setRangeText("", a - (t.slice(0, a).match(/[\uDC00-\uDFFF]$/) && a > 1 ? 2 : 1), a, "end");
        } else if (args.key === "Enter") emit({ event: "text.submit", node });
        else if (args.key === "Tab") emit({ event: "text.next", node, back: false });
        else if (args.text && args.text.codePointAt(0) >= 0x20) input.setRangeText(args.text, a, b, "end");
        changed();
      }
      return JSON.stringify({ ok: true });
    };
  })();
  const fanOut = (op) => op.startsWith("analytics.") || op.startsWith("crash.") || op === "consent.set";
  window.noxBridge = {
    add(factory, config) {
      try {
        const m = factory(config || {});
        modules.push(m);
        console.log("[nox bridge] module " + m.name);
      } catch (e) {
        console.warn("[nox bridge] a module failed to start:", e);
      }
    },
    call(id, name, argsJson) {
      let args = {};
      try { args = JSON.parse(argsJson || "{}"); } catch (e) {}
      if (name === "bridge.modules") return JSON.stringify({ modules: modules.map((m) => m.name) });
      if (name.startsWith("text.")) return text(name, args);
      if (name === "clipboard.copy") {
        if (!navigator.clipboard) return JSON.stringify({ copied: false, reason: "no navigator.clipboard (an insecure page?)" });
        navigator.clipboard.writeText(String(args.text || "")).then(
          () => window.noxBridge.post(id, { copied: true }),
          (e) => window.noxBridge.post(id, { copied: false, reason: String(e) }),
        );
        return null;
      }
      const handling = modules.filter((m) => m.handles(name));
      if (handling.length === 0) return JSON.stringify({ nox_unhandled: true });
      if (!fanOut(name)) {
        const r = handling[0].call(id, name, args);
        return r == null ? null : JSON.stringify(r);
      }
      const sdks = [];
      let error = null;
      for (const m of handling) {
        try {
          const r = m.call(id, name, args) || {};
          if (r.error) error = m.name + ": " + r.error; else sdks.push(m.name);
        } catch (e) {
          error = m.name + ": " + e;
        }
      }
      if (sdks.length === 0) return JSON.stringify({ error: error || "no module took " + name });
      const out = { logged: true, sdk: sdks[0], sdks };
      if (error) out.partial_error = error;
      return JSON.stringify(out);
    },
    post(id, answer) {
      results.push(id + "\t" + JSON.stringify(answer));
    },
    poll() {
      return results.length ? results.shift() : null;
    },
  };
})();
