/* SA Basic Fuel Price Preview: the "Share this forecast" panel at the bottom of the page.

   Identical in docs/ (the public site) and frontend/ (the local dashboard): change
   one, copy it to the other.

   app.js works out the figures (shareModel) and calls window.renderShare(model)
   after every load. This file only words and draws them: a short text to paste into
   WhatsApp or another website, and a picture (1080 x 1350, drawn on a canvas in the
   visitor's browser, nothing is uploaded) with the same figures.

   The model, with money in cents per litre and dates as ISO strings:
     effective   the price-change date
     announced   true once the new prices are out: no estimates, no likely range
     early       true while less than half of the review period is in
     nowLabel    "Now", or "From 6 Jan" when the current price hasn't started yet
     fuels       petrol95, petrol93, diesel005, diesel0005, each { now, next, change, range }
     parts       what the change is made of: { label, note, estimate, values: { fuel: c/l or null } }
     progress    how much of the review period is in, as a sentence
     generatedAt when the data was built */
(() => {
  "use strict";

  const SITE = "https://fuel.psyphin.co.za/";
  const W = 1080, H = 1350;
  const NAMES = {
    petrol95: "Petrol 95", petrol93: "Petrol 93",
    diesel005: "Diesel 0.05% (500ppm)", diesel0005: "Diesel 0.005% (50ppm)",
  };
  const FUELS = Object.keys(NAMES);
  const $ = (sel) => document.querySelector(sel);
  const cssVar = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

  // ------------------------------------------------------------------ wording
  const day = (iso, opts) => new Date(iso + "T00:00:00").toLocaleDateString("en-ZA", opts);
  const longDate = (iso) => `${day(iso, { weekday: "long" })} ${day(iso, { day: "numeric", month: "long", year: "numeric" })}`;
  const price = (c) => `R${(c / 100).toFixed(2)}`;
  // A size: "50c", or "R1.90" from a rand up.
  const size = (c) => Math.round(Math.abs(c)) < 100 ? `${Math.round(Math.abs(c))}c` : price(Math.abs(c));
  const flat = (c) => Math.abs(c) < 0.5;
  const words = (c) => flat(c) ? "no change" : `${c > 0 ? "up" : "down"} ${size(c)}`;
  const signed = (c) => flat(c) ? "0c" : `${c > 0 ? "+" : "\u2212"}${size(c)}`;
  const updated = (iso) => {
    const d = new Date(iso);
    return `${d.getDate()} ${d.toLocaleDateString("en-ZA", { month: "short", year: "numeric" })}, ` +
      d.toLocaleTimeString("en-ZA", { hour: "2-digit", minute: "2-digit", hour12: false });
  };
  const same = (a, b) => a === b || (a !== null && b !== null && Math.abs(a - b) < 0.5);
  const rangeWords = (r) => {
    if (r.lo >= 0) return `up ${size(r.lo)} to ${size(r.hi)}`;
    if (r.hi <= 0) return `down ${size(r.hi)} to ${size(r.lo)}`;
    return `between ${size(r.lo)} down and ${size(r.hi)} up`;
  };

  // One line of "what's included": fuels that move by the same amount are named together.
  function partLine(part) {
    const v = part.values;
    const group = (a, b, both, one, two) => {
      if (v[a] === null || v[b] === null) return [];
      return same(v[a], v[b]) ? [[both, v[a]]] : [[one, v[a]], [two, v[b]]];
    };
    let items = [
      ...group("petrol95", "petrol93", "petrol", "petrol 95", "petrol 93"),
      ...group("diesel005", "diesel0005", "diesel", "diesel 0.05%", "diesel 0.005%"),
    ];
    if (items.every(([, c]) => flat(c))) return `${part.label}: ${part.note}`;  // nothing to add up, or no figure yet
    if (items.length === 2 && same(items[0][1], items[1][1])) items = [["petrol and diesel", items[0][1]]];
    return `${part.label}${part.note ? ` (${part.note})` : ""}: ${items.map(([n, c]) => `${n} ${words(c)}`).join(", ")}`;
  }

  const title = (m) => m.announced ? "SA fuel price change" : m.early ? "Early SA fuel price forecast" : "SA fuel price forecast";
  const basis = "Petrol is the Gauteng pump price (cheaper at the coast). Diesel is the wholesale price, so garages charge more.";
  const caution = (m) => m.announced
    ? "These are the announced prices."
    : "This is an estimate, not the official price. The DMPR announces the real one a day or two before the change." +
      (m.early ? " It's early days, so this can still move a lot." : "");

  // The text. `chat` adds WhatsApp's *bold* and an emoji; without it the text is plain.
  function shareText(m, chat) {
    const b = (s) => chat ? `*${s}*` : s;
    const lines = [`${chat ? "\u26FD " : ""}${b(`${title(m)} for ${longDate(m.effective)}`)}`, ""];
    FUELS.forEach((f) => {
      const x = m.fuels[f];
      lines.push(`${NAMES[f]}: ${b(words(x.change))}, ${price(x.now)} to ${price(x.next)} a litre`);
    });
    if (m.parts.length) {
      lines.push("", b("What's included, per litre"));
      m.parts.forEach((p) => lines.push(`\u2022 ${partLine(p)}`));
    }
    const p = m.fuels.petrol95.range, d5 = m.fuels.diesel005.range, d50 = m.fuels.diesel0005.range;
    if (p && d5 && d50) {
      lines.push("", b("Likely range"), `Petrol: ${rangeWords(p)}`,
        `Diesel 0.05%: ${rangeWords(d5)}`, `Diesel 0.005%: ${rangeWords(d50)}`);
    }
    lines.push("", [caution(m), m.progress].filter(Boolean).join(" "), basis, "", `Updated ${updated(m.generatedAt)}. Latest figures: ${SITE}`);
    return lines.join("\n");
  }

  // ------------------------------------------------------------------ picture
  const logo = new Image();
  const logoReady = new Promise((done) => { logo.onload = logo.onerror = done; });
  logo.src = "assets/logo.jpg";

  // The page's own fonts, loaded before drawing (a canvas doesn't wait for them). With
  // no network the system font is used, so this never blocks for long.
  const fontsReady = () => Promise.race([
    document.fonts ? Promise.all(['600 40px "Sora"', '500 26px "Inter"', '700 26px "Inter"'].map((f) => document.fonts.load(f))).catch(() => {}) : null,
    new Promise((done) => setTimeout(done, 2500)),
  ]);

  const SORA = '"Sora", "Inter", system-ui, sans-serif', INTER = '"Inter", system-ui, sans-serif';

  function drawPicture(m) {
    const canvas = document.createElement("canvas");
    canvas.width = W; canvas.height = H;
    const g = canvas.getContext("2d");
    const col = {
      text: cssVar("--text-primary"), sub: cssVar("--text-secondary"), brand: cssVar("--brand"),
      up: cssVar("--status-critical"), down: cssVar("--status-good"), warn: cssVar("--warning-text"),
    };
    const tone = (c) => flat(c) ? col.text : c > 0 ? col.up : col.down;
    const M = 56;

    // Writes one line, shrinking it if it would run past maxW.
    const write = (s, x, y, { font = INTER, weight = 500, px = 26, color = col.text, align = "left", maxW = W - 2 * M } = {}) => {
      g.textAlign = align;
      g.fillStyle = color;
      do { g.font = `${weight} ${px}px ${font}`; } while (g.measureText(s).width > maxW && --px > 14);
      g.fillText(s, x, y);
      return g.measureText(s).width;
    };
    const wrap = (s, x, y, maxW, lead, style) => {
      g.font = `${style.weight || 500} ${style.px}px ${style.font || INTER}`;
      let line = "";
      s.split(" ").forEach((w) => {
        const next = line ? `${line} ${w}` : w;
        if (g.measureText(next).width > maxW && line) { write(line, x, y, style); y += lead; line = w; } else line = next;
      });
      write(line, x, y, style);
      return y + lead;
    };
    const box = (x, y, w, h, fill, stroke) => {
      const r = 26;
      g.beginPath();
      g.moveTo(x + r, y);
      g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
      g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r);
      g.closePath();
      g.fillStyle = fill; g.fill();
      g.strokeStyle = stroke; g.lineWidth = 2; g.stroke();
    };

    // Background: the page's navy with its blue and violet light.
    g.fillStyle = "#040817"; g.fillRect(0, 0, W, H);
    [[140, 60, 760, "rgba(47,107,255,0.34)"], [1010, 520, 700, "rgba(124,92,255,0.24)"], [200, 1330, 640, "rgba(76,201,255,0.16)"]].forEach(([x, y, r, c]) => {
      const light = g.createRadialGradient(x, y, 0, x, y, r);
      light.addColorStop(0, c); light.addColorStop(1, "rgba(4,8,23,0)");
      g.fillStyle = light; g.fillRect(0, 0, W, H);
    });

    // Header. The logo sits on black, which "screen" makes see-through.
    let left = M;
    if (logo.naturalWidth) {
      g.globalCompositeOperation = "screen";
      g.drawImage(logo, M - 8, 38, 168, 150);
      g.globalCompositeOperation = "source-over";
      left = M + 184;
    }
    write(title(m), left, 96, { font: SORA, weight: 600, px: 50, maxW: W - M - left });
    write(`Changes on ${longDate(m.effective)}`, left, 146, { font: SORA, weight: 600, px: 36, color: col.brand, maxW: W - M - left });
    write(m.announced ? "Announced prices, per litre" : "Estimate, not the official price. Per litre.", left, 184,
      { px: 25, weight: 600, color: m.announced ? col.sub : col.warn, maxW: W - M - left });

    // One card per fuel.
    const gap = 24, cw = (W - 2 * M - gap) / 2, ch = 214;
    FUELS.forEach((f, i) => {
      const x = M + (i % 2) * (cw + gap), y = 220 + Math.floor(i / 2) * (ch + gap), v = m.fuels[f];
      box(x, y, cw, ch, "rgba(16,26,60,0.82)", "rgba(120,170,255,0.26)");
      write(NAMES[f], x + 28, y + 48, { px: 28, weight: 600, color: col.sub, maxW: cw - 56 });
      const change = flat(v.change) ? "No change" : `${v.change > 0 ? "\u25B2" : "\u25BC"} ${size(v.change)}`;
      write(change, x + 28, y + 126, { font: SORA, weight: 600, px: 70, color: tone(v.change), maxW: cw - 56 });
      const w1 = write(`${price(v.now)}  \u2192  `, x + 28, y + 182, { px: 32, color: col.sub });
      write(price(v.next), x + 28 + w1, y + 182, { px: 36, weight: 700, maxW: cw - 56 - w1 });
    });

    // What's included: a row per part, a column per fuel (petrol 93 and 95 share one
    // when they move together).
    let y = 220 + 2 * ch + gap + 28;
    const oneP = same(m.fuels.petrol95.change, m.fuels.petrol93.change) &&
      m.parts.every((p) => same(p.values.petrol95, p.values.petrol93));
    const cols = oneP ? [["petrol95", "Petrol"], ["diesel005", "Diesel 0.05%"], ["diesel0005", "Diesel 0.005%"]]
      : [["petrol95", "Petrol 95"], ["petrol93", "Petrol 93"], ["diesel005", "D 0.05%"], ["diesel0005", "D 0.005%"]];
    const colW = oneP ? 190 : 146;
    const right = (i) => W - M - 28 - (cols.length - 1 - i) * colW;
    const labelW = right(0) - colW + 8 - (M + 28);
    const ranges = !m.announced && FUELS.every((f) => m.fuels[f].range);
    if (m.parts.length) {
      const rowH = 72, h = 66 + m.parts.length * rowH + 62 + (ranges ? 56 : 0) + 12;
      box(M, y, W - 2 * M, h, "rgba(11,19,48,0.82)", "rgba(120,170,255,0.26)");
      write("What's included", M + 28, y + 46, { font: SORA, weight: 600, px: 28, maxW: labelW });
      cols.forEach(([, name], i) => write(name, right(i), y + 46, { px: 24, weight: 600, color: col.sub, align: "right", maxW: colW - 14 }));
      let ry = y + 66;
      const rule = () => { g.fillStyle = "rgba(120,170,255,0.2)"; g.fillRect(M + 28, ry, W - 2 * M - 56, 2); };
      m.parts.forEach((p) => {
        rule();
        write(p.label, M + 28, ry + 34, { px: 27, weight: 600, maxW: labelW });
        write(p.note, M + 28, ry + 60, { px: 21, color: p.estimate ? col.warn : col.sub, maxW: labelW });
        cols.forEach(([f], i) => {
          const c = p.values[f];
          write(c === null ? "\u2014" : signed(c), right(i), ry + 46, { px: 31, weight: 600, color: c === null ? col.sub : tone(c), align: "right", maxW: colW - 14 });
        });
        ry += rowH;
      });
      rule();
      write(m.announced ? "Total change" : "Forecast change", M + 28, ry + 42, { px: 27, weight: 700, maxW: labelW });
      cols.forEach(([f], i) => write(signed(m.fuels[f].change), right(i), ry + 43, { px: 33, weight: 700, color: tone(m.fuels[f].change), align: "right", maxW: colW - 14 }));
      ry += 62;
      if (ranges) {
        write("Likely range", M + 28, ry + 26, { px: 25, weight: 600, color: col.sub, maxW: labelW });
        cols.forEach(([f], i) => {
          const r = m.fuels[f].range;
          write(`${signed(r.lo)} to ${signed(r.hi)}`, right(i), ry + 26, { px: 21, weight: 600, color: col.sub, align: "right", maxW: colW - 12 });
        });
      }
      y += h + 38;
    } else {
      y += 30;
    }

    // Small print and the address.
    const small = { px: 22, color: col.sub };
    y = wrap([caution(m), m.progress].filter(Boolean).join(" "), M, y, W - 2 * M, 30, small);
    wrap(basis, M, y, W - 2 * M, 30, small);
    write("fuel.psyphin.co.za", M, H - 42, { font: SORA, weight: 600, px: 36, color: col.brand, maxW: 560 });
    write(`Updated ${updated(m.generatedAt)}`, W - M, H - 44, { px: 22, color: col.sub, align: "right", maxW: 380 });
    return canvas;
  }

  // -------------------------------------------------------------------- panel
  let shown = null;      // generated_at of the forecast on show, so a tab change redraws nothing
  let picture = null;    // the PNG as a File
  let pictureUrl = null;
  const say = (msg) => { $("#share-status").textContent = msg; };

  async function copyText(text, done) {
    try {
      await navigator.clipboard.writeText(text);
      say(done);
    } catch {
      // Clipboard blocked: select the text on the page so it can be copied by hand.
      const range = document.createRange();
      range.selectNodeContents($("#share-text"));
      const sel = getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      say("Your browser blocked copying. The text is selected: press Ctrl+C, or hold on it and choose Copy.");
    }
  }

  window.renderShare = async function renderShare(model) {
    const panel = $("#share-panel");
    if (!panel) return;
    if (!model) { panel.hidden = true; shown = null; return; }
    if (shown === model.generatedAt) return;
    shown = model.generatedAt;

    const chat = shareText(model, true), plain = shareText(model, false);
    $("#share-text").textContent = plain;
    $("#share-whatsapp").href = `https://wa.me/?text=${encodeURIComponent(chat)}`;
    $("#share-copy-chat").onclick = () => copyText(chat, "Copied. Paste it into your WhatsApp group.");
    $("#share-copy-plain").onclick = () => copyText(plain, "Copied. Paste it into any website or post.");
    say("");
    panel.hidden = false;

    await Promise.all([fontsReady(), logoReady]);
    const blob = await new Promise((done) => drawPicture(model).toBlob(done, "image/png"));
    if (!blob || shown !== model.generatedAt) return;  // newer data arrived meanwhile
    const name = `sa-fuel-price-${model.effective}.png`;
    picture = new File([blob], name, { type: "image/png" });
    if (pictureUrl) URL.revokeObjectURL(pictureUrl);
    pictureUrl = URL.createObjectURL(blob);
    const img = $("#share-image");
    img.src = pictureUrl;
    img.alt = `Picture of the ${title(model)} for ${longDate(model.effective)}: ` +
      FUELS.map((f) => `${NAMES[f]} ${words(model.fuels[f].change)} to ${price(model.fuels[f].next)}`).join(", ") + ".";
    img.hidden = false;
    const save = $("#share-download");
    save.href = pictureUrl;
    save.download = name;
    save.hidden = false;

    // Only offered where the browser can do it: phones share, most computers copy.
    const send = $("#share-send"), copy = $("#share-copy-image");
    const payload = { files: [picture], text: chat };
    send.hidden = !(navigator.canShare && navigator.canShare(payload));
    send.onclick = async () => {
      try { await navigator.share(payload); } catch (e) {
        if (e.name !== "AbortError") say("Sharing didn't work here. Download the picture and send that.");
      }
    };
    copy.hidden = !(navigator.clipboard && navigator.clipboard.write && window.ClipboardItem);
    copy.onclick = async () => {
      try {
        await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
        say("Picture copied. Paste it into a chat or a post.");
      } catch { say("Your browser blocked copying the picture. Download it instead."); }
    };
  };
})();
