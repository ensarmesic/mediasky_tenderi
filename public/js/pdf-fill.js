/*
 * Upisivanje u originalne PDF priloge tenderske dokumentacije.
 * Stranice se prikazuju pomoću pdf.js; iz teksta stranice se prepoznaju oznake ("Broj ponude: ____",
 * "IDB/JIB" s praznom ćelijom, "Cijena naše ponude bez PDV-a ... ____ KM") i na njih se predlažu vrijednosti
 * iz podataka firme, tendera i kalkulatora. Korisnik ih ispravlja, pomjera, briše ili dodaje nove,
 * a pdf-lib upisuje tekst u kopiju originalnih stranica (sve ostalo ostaje kao u TD).
 */
(function () {
  "use strict";

  const VENDOR = "/js/vendor/";
  const FONT_URL = "/fonts/Carlito-Regular.ttf";
  const FONT_CSS = "TkCarlito";

  /* ------------------------------------------------------------ učitavanje biblioteka */

  const scripts = new Map();
  function loadScript(src, globalName) {
    if (window[globalName]) return Promise.resolve(window[globalName]);
    if (!scripts.has(src)) {
      scripts.set(src, new Promise((resolve, reject) => {
        const el = document.createElement("script");
        el.src = src;
        el.onload = () => (window[globalName] ? resolve(window[globalName]) : reject(new Error(`${globalName} nije učitan.`)));
        el.onerror = () => { scripts.delete(src); reject(new Error("Alat za PDF se nije učitao. Provjerite vezu i pokušajte ponovo.")); };
        document.head.appendChild(el);
      }));
    }
    return scripts.get(src);
  }

  async function libraries() {
    const [pdfjs, PDFLib, fontkit] = await Promise.all([
      loadScript(`${VENDOR}pdf.min.js?v=3.11.174`, "pdfjsLib"),
      loadScript(`${VENDOR}pdf-lib.min.js?v=1.17.1`, "PDFLib"),
      loadScript(`${VENDOR}fontkit.umd.min.js?v=1.1.1`, "fontkit"),
    ]);
    pdfjs.GlobalWorkerOptions.workerSrc = `${VENDOR}pdf.worker.min.js?v=3.11.174`;
    return { pdfjs, PDFLib, fontkit };
  }

  let fontBytes = null;
  async function loadFontBytes() {
    if (!fontBytes) {
      fontBytes = fetch(FONT_URL).then((r) => {
        if (!r.ok) throw new Error("Font za upis se nije učitao.");
        return r.arrayBuffer();
      }).catch((error) => { fontBytes = null; throw error; });
    }
    return fontBytes;
  }

  const sources = new Map();
  function sourceBytes(doc) {
    if (!sources.has(doc.id)) {
      sources.set(doc.id, fetch(doc.url, { credentials: "same-origin" }).then((r) => {
        if (!r.ok) throw new Error("Tenderska dokumentacija se ne može preuzeti.");
        return r.arrayBuffer();
      }).catch((error) => { sources.delete(doc.id); throw error; }));
    }
    return sources.get(doc.id);
  }

  /* ------------------------------------------------------------ prepoznavanje polja */

  /** Mala slova bez dijakritika i s jednim razmakom ("E – mail" -> "e - mail"). */
  function norm(text) {
    return String(text || "").toLowerCase().replace(/đ/g, "d").normalize("NFD").replace(/[̀-ͯ]/g, "")
      .replace(/[–—]/g, "-").replace(/\s+/g, " ").trim();
  }

  /** Tekst stranice grupisan u redove (od vrha prema dnu), s pozicijama dijelova u PDF koordinatama. */
  function textLines(content) {
    const items = content.items
      .filter((it) => typeof it.str === "string" && it.str.trim() !== "")
      .map((it) => ({
        str: it.str,
        x: it.transform[4],
        y: it.transform[5],
        w: it.width,
        size: Math.max(6, Math.min(16, Math.hypot(it.transform[2], it.transform[3]) || it.height || 10)),
      }))
      .sort((a, b) => b.y - a.y || a.x - b.x);
    const lines = [];
    for (const item of items) {
      const line = lines.find((l) => Math.abs(l.y - item.y) <= 2.5);
      if (line) line.items.push(item);
      else lines.push({ y: item.y, items: [item] });
    }
    lines.forEach((line) => {
      line.items.sort((a, b) => a.x - b.x);
      // pdf.js dijeli riječi na dijelove ("Uk" + "upna"): razmak samo gdje između dijelova stvarno ima mjesta.
      line.text = line.items.reduce((text, it, i) => {
        if (i === 0) return it.str;
        const prev = line.items[i - 1];
        const gap = it.x - (prev.x + prev.w);
        return text + (gap > it.size * 0.12 && !/\s$/.test(text) && !/^\s/.test(it.str) ? " " : "") + it.str;
      }, "").replace(/\s+/g, " ").trim();
      line.norm = norm(line.text);
      line.x = line.items[0].x;
      line.right = Math.max(...line.items.map((it) => it.x + it.w));
      line.size = line.items[0].size;
    });
    lines.sort((a, b) => b.y - a.y);
    return lines;
  }

  /** "______ + ____/100": crta za iznos slovima i crta za feninge su dva polja. */
  function plusBetween(line, from, to) {
    return line.items.some((it) => [...it.str].some((ch, i) => {
      const x = it.x + (it.w / Math.max(1, it.str.length)) * (i + 0.5);
      return ch === "+" && x > from - 2 && x < to + 2;
    }));
  }

  /** Crte za upis ("_____", "[___/____/___]") u redu, s pozicijom i širinom. */
  function blankRuns(line) {
    const runs = [];
    for (const it of line.items) {
      const re = /_{2,}/g;
      let m;
      while ((m = re.exec(it.str))) {
        const unit = it.w / Math.max(1, it.str.length);
        const x = it.x + unit * m.index;
        const w = unit * m[0].length;
        runs.push({ x, w, y: it.y, size: it.size, used: false, segments: [{ x, w }] });
      }
    }
    // "___/____/___" je jedno polje (datum).
    const merged = [];
    for (const run of runs.sort((a, b) => a.x - b.x)) {
      const last = merged[merged.length - 1];
      if (last && run.x - (last.x + last.w) < 14 && Math.abs(run.y - last.y) < 2 && !plusBetween(line, last.x + last.w, run.x)) {
        last.w = run.x + run.w - last.x;
        last.segments.push(...run.segments);
      } else {
        merged.push({ ...run, segments: [...run.segments] });
      }
    }
    return merged.filter((run) => run.w >= 8);
  }

  /** Naziv ugovornog organa bez adrese i IDB-a: "Grad Lukavac – Služba za investicije i razvoj, Trg slobode 1 (IDB …)" -> "Grad Lukavac – Služba za investicije i razvoj". */
  const authorityName = (text) => String(text || "").replace(/\s*\([^)]*\)/g, "").split(",")[0].trim();
  const money = (v) => (v ? String(v).replace(/\s*KM$/i, "") : "");
  const join = (...parts) => parts.map((p) => String(p || "").trim()).filter(Boolean).join(", ");

  /**
   * Pravila: pattern se traži u normalizovanom redu. kind "blank" = vrijednosti idu na crte u tom redu
   * (i u "span" sljedećih redova), "cell" = prazna ćelija desno od oznake, "auto" = crta ako postoji, inače ćelija.
   */
  function rules(v) {
    return [
      { re: /obavjestenja (na|sa) portal/, kind: "blank", values: [v["tender.broj_obavjestenja"]], hints: ["broj obavještenja"] },
      { re: /obavjestenja o nabavci/, kind: "blank", values: [v["tender.broj_obavjestenja"], v["tender.datum_obavjestenja"]], hints: ["broj obavještenja", "datum objave"] },
      { re: /^broj nabavke\b/, kind: "blank", values: [v["tender.broj"]], hints: ["broj nabavke"] },
      { re: /^(broj ponude|ponuda br)/, kind: "auto", values: [""], hints: ["broj ponude"] },
      { re: /^datum\b/, kind: "blank", values: [""], hints: ["datum"] },
      { re: /^procenat ponudenog popusta/, kind: "blank", span: 1, values: [String(v["ponuda.popust_procenat"] || "").replace(/\s*%$/, ""), money(v["ponuda.popust"])], hints: ["% popusta", "iznos popusta"] },
      { re: /^popustom bez pdv/, kind: "cell", values: [money(v["ponuda.cijena_s_popustom"])] },
      { re: /sa ukljucenim popustom|sa popustom bez pdv/, kind: "auto", values: [money(v["ponuda.cijena_s_popustom"])] },
      { re: /^popust\b|popust koji dajemo/, kind: "auto", values: [money(v["ponuda.popust"])] },
      { re: /^(\d\.\s*)?cijena nase ponude bez pdv|^ukupna cijena u km bez pdv|^ukupno bez pdv/, kind: "auto", values: [money(v["ponuda.cijena_bez_pdv"])] },
      { re: /^pdv na cijenu|^pdv \(|^iznos pdv/, kind: "auto", values: [money(v["ponuda.pdv"])] },
      { re: /ukupna cijena za ugovor|^ukupno cijena u km sa|^ukupno sa pdv/, kind: "auto", values: [money(v["ponuda.ukupno"])] },
      { re: /^\(?slovima.*\/\s*100/, kind: "blank", values: [money(v["ponuda.slovima"]).replace(/\s+i\s+\d{2}\/100$/, ""), (/(\d{2})\/100/.exec(v["ponuda.slovima"] || "") || [])[1]], hints: ["iznos slovima", "feninga"] },
      { re: /^\(?slovima/, kind: "blank", values: [money(v["ponuda.slovima"])], hints: ["iznos slovima"] },
      { re: /rok placanja/, kind: "blank", values: [v["ponuda.rok_placanja"]], hints: ["broj dana"] },
      { re: /ova ponuda vazi/, kind: "blank", span: 2, values: [v["ponuda.rok_vazenja"], v["ponuda.rok_vazenja_slovima"], v["ponuda.vazi_do"]], hints: ["broj dana", "dana slovima", "datum"] },
      { re: /ime i prezime osobe koja je ovlastena|ovlastena osoba za potpis/, kind: "blank", span: 1, values: [v["firma.ovlasteno_lice"]], hints: ["ime i prezime"] },
      { re: /^mjesto i datum/, kind: "blank", values: [v["mjesto"] ? `${v["mjesto"]}, ` : ""], hints: ["mjesto i datum"] },
      // Varijanta obrasca u kojoj položaj i naziv firme imaju svaki svoju crtu.
      { re: /^ja,? nizepotpisani/, page: /naznaciti polozaj/, kind: "blank", span: 6,
        values: [v["firma.ovlasteno_lice"], v["firma.lk_broj"], v["firma.lk_izdata"], v["firma.funkcija"], v["firma.naziv"], v["firma.id_broj"], v["mjesto"], v["firma.adresa"]],
        hints: ["ime i prezime", "broj lične karte", "izdata od", "položaj", "naziv firme", "ID broj", "grad/općina", "ulica i broj"] },
      { re: /^ja,? nizepotpisani/, kind: "blank", span: 4,
        values: [v["firma.ovlasteno_lice"], v["firma.lk_broj"], v["firma.lk_izdata"], join(v["firma.funkcija"], v["firma.naziv"]), v["firma.id_broj"], v["mjesto"], v["firma.adresa"]],
        hints: ["ime i prezime", "broj lične karte", "izdata od", "položaj, naziv firme", "ID broj", "grad/općina", "ulica i broj"] },
      { re: /navesti tacan naziv ugovornog organa/, kind: "blank", values: [authorityName(v["tender.ugovorni_organ"])], hints: ["ugovorni organ"] },
      { re: /objavljeno obavjestenje o javnoj nabavci/, kind: "blank", values: [v["tender.broj_obavjestenja"]], hints: ["broj obavještenja"] },
      { re: /sluzbenom glasniku bih.? broj/, kind: "blank", values: [""], hints: ["broj Sl. glasnika"] },
      { re: /^(\d\.\s*)?kandidat\s*\/\s*ponudac\b/, kind: "blank", values: [v["firma.naziv"]], hints: ["naziv firme"] },
      { re: /^naziv ugovora\b/, kind: "auto", values: [v["tender.naziv"]] },
      { re: /^naziv i sjediste ponudaca/, kind: "cell", values: [join(v["firma.naziv"], v["firma.sjediste"])] },
      { re: /^naziv (ponudaca|dobavljaca)\b/, kind: "auto", values: [v["firma.naziv"]] },
      { re: /^adresa za dostavu poste/, kind: "cell", values: [v["firma.sjediste"]] },
      { re: /^adresa:?$/, kind: "cell", values: [join(v["firma.adresa"], v["firma.mjesto"])] },
      { re: /^(idb\s*\/\s*jib|id broj|jib|identifikacioni broj)\b/, kind: "auto", values: [v["firma.id_broj"]] },
      { re: /^pdv broj/, kind: "auto", values: [v["firma.pdv_broj"]] },
      { re: /ziro racun|transakcijsk/, kind: "auto", values: [v["firma.racun"]] },
      { re: /^(da li je )?ponudac u sistemu pdv|^u sistemu pdv/, kind: "auto", values: [v["firma.u_sistemu_pdv"]] },
      { re: /^e ?-? ?mail[^@]*$/, kind: "auto", values: [v["firma.email"]] },
      { re: /^ime i prezime:?$/, kind: "cell", values: [v["firma.kontakt_osoba"]] },
      { re: /^kontakt osoba[:\s_]*$/, kind: "auto", values: [v["firma.kontakt_osoba"]] },
      { re: /^(broj telefona|telefon)\b/, kind: "auto", values: [v["firma.telefon"]] },
      { re: /^(broj faksa|faks|fax)\b/, kind: "auto", values: [v["firma.faks"]] },
    ];
  }

  /**
   * Vertikalne linije tabela (ivice ćelija) iz sadržaja stranice, u PDF koordinatama:
   * pravougaonici (tanki = linija, veći = ivice ćelije) i duži moveTo/lineTo, uz praćenje transformacija (cm).
   */
  async function verticalLines(page, OPS) {
    const list = await page.getOperatorList();
    const out = [];
    let ctm = [1, 0, 0, 1, 0, 0];
    const stack = [];
    const mul = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
    const pt = (x, y) => [ctm[0] * x + ctm[2] * y + ctm[4], ctm[1] * x + ctm[3] * y + ctm[5]];
    const addVertical = (x, y1, y2) => { if (Math.abs(y2 - y1) > 4) out.push({ x, y1: Math.min(y1, y2), y2: Math.max(y1, y2) }); };
    for (let i = 0; i < list.fnArray.length; i++) {
      const fn = list.fnArray[i];
      const args = list.argsArray[i];
      if (fn === OPS.save) stack.push(ctm);
      else if (fn === OPS.restore) ctm = stack.pop() || [1, 0, 0, 1, 0, 0];
      else if (fn === OPS.transform) ctm = mul(ctm, args);
      else if (fn === OPS.constructPath) {
        const [ops, coords] = args;
        let c = 0;
        let cur = null;
        for (const op of ops) {
          if (op === OPS.rectangle) {
            const [x, y, w, h] = coords.slice(c, c + 4); c += 4;
            const a = pt(x, y);
            const b = pt(x + w, y + h);
            const left = Math.min(a[0], b[0]);
            const right = Math.max(a[0], b[0]);
            if (right - left < 2.5) addVertical((left + right) / 2, a[1], b[1]);
            else if (Math.abs(b[1] - a[1]) > 4) { addVertical(left, a[1], b[1]); addVertical(right, a[1], b[1]); }
          } else if (op === OPS.moveTo) {
            cur = pt(coords[c], coords[c + 1]); c += 2;
          } else if (op === OPS.lineTo) {
            const next = pt(coords[c], coords[c + 1]); c += 2;
            if (cur && Math.abs(next[0] - cur[0]) < 1.5) addVertical((next[0] + cur[0]) / 2, cur[1], next[1]);
            cur = next;
          } else if (op === OPS.curveTo) {
            cur = pt(coords[c + 4], coords[c + 5]); c += 6;
          } else if (op === OPS.curveTo2 || op === OPS.curveTo3) {
            cur = pt(coords[c + 2], coords[c + 3]); c += 4;
          }
        }
      }
    }
    return out;
  }

  /** Ćelija desno od oznake: prva vertikalna linija iza teksta oznake koja prolazi kroz taj red, i sljedeća iza nje. */
  function cellRight(line, verticals) {
    const crossing = verticals.filter((v) => v.y1 - 3 <= line.y && line.y <= v.y2 + 3).map((v) => v.x).sort((a, b) => a - b);
    const start = crossing.find((x) => x >= line.right - 1);
    if (start === undefined) return null;
    // Desna ivica ćelije: prva linija bar 40 pt dalje (dvostruke linije i sjenčenje su bliže).
    const end = crossing.find((x) => x > start + 40);
    return { start, end: end === undefined ? Infinity : end };
  }

  /** Lijeva ivica desne kolone tabele na stranici: gdje počinje tekst iza oznaka u istim redovima. */
  function valueColumn(lines, labelX) {
    const counts = new Map();
    for (const line of lines) {
      if (Math.abs(line.x - labelX) > 3) continue;
      const second = line.items.find((it) => it.x > labelX + 90);
      if (second) {
        const key = Math.round(second.x / 4) * 4;
        counts.set(key, (counts.get(key) || 0) + 1);
      }
    }
    if (counts.size) return [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
    const widest = Math.max(...lines.filter((l) => Math.abs(l.x - labelX) <= 3).map((l) => l.right));
    return widest + 14;
  }

  /** Vrijednosti za jedan prilog. U obrazac jednog lota nikad ne ide zbir svih lotova: bez cijena tog lota iznosi ostaju prazni. */
  function partValues(data, lot) {
    const values = { ...(data.values || {}) };
    if (!lot) return values;
    Object.keys(values).filter((key) => /^ponuda\.(cijena|popust|pdv|ukupno|slovima)/.test(key)).forEach((key) => { values[key] = ""; });
    return { ...values, ...(data.lots?.[lot] || {}) };
  }

  /** Red "LOT 2" u tabeli cijena po lotovima (bez PDV-a, popust, s popustom, PDV, ukupno). */
  function lotRowFields(line, lots, verticals) {
    const lot = /^lot\s*-?\s*(\d{1,2})$/.exec(line.norm)?.[1];
    const sums = lot && lots?.[lot];
    if (!sums) return [];
    // Linije visoke skoro kao stranica su okvir lista, a ne ivice ćelija.
    const edges = verticals.filter((v) => v.y2 - v.y1 < 600 && v.y1 - 3 <= line.y && line.y <= v.y2 + 3 && v.x >= line.right - 1).map((v) => v.x)
      .sort((a, b) => a - b).filter((x, i, all) => i === 0 || x - all[i - 1] > 10);
    if (edges.length !== 6) return [];
    return ["cijena_bez_pdv", "popust", "cijena_s_popustom", "pdv", "ukupno"].map((key, i) => (
      { x: edges[i] + 5, y: line.y, size: Math.min(11, line.size), text: money(sums[`ponuda.${key}`]), hint: "", maxWidth: edges[i + 1] - edges[i] - 8 }));
  }

  /** Tekst odmah lijevo i desno od crte, bez razmaka i crta ("01/2-04-89-____/26" -> ["01/2-04-89-", "/26"]). */
  function around(line, run) {
    // Dijelovi reda su odvojene riječi: između njih ide razmak.
    const chars = line.items.flatMap((it) => [...it.str, " "].map((ch, i) => ({ ch, x: it.x + (it.w / Math.max(1, it.str.length)) * (i + 0.5) })))
      .sort((a, b) => a.x - b.x);
    const left = chars.filter((c) => c.x < run.x).map((c) => c.ch).join("");
    const right = chars.filter((c) => c.x > run.x + run.w).map((c) => c.ch).join("");
    return [/[^\s_]*$/.exec(left.replace(/[\s_]+$/, ""))[0], /^[^\s_,;)]*/.exec(right.replace(/^[\s_]+/, ""))[0]];
  }

  /** Dio broja ili datuma koji je na obrascu već odštampan ne upisuje se ponovo. */
  function withoutPrinted(value, [before, after]) {
    let text = value;
    if (before.length > 2 && /\d/.test(before) && text.startsWith(before)) text = text.slice(before.length);
    const tail = after.replace(/\.$/, "");
    if (tail.length > 2 && /\d/.test(tail) && text.replace(/\.$/, "").endsWith(tail)) text = text.replace(/\.$/, "").slice(0, -tail.length);
    return text;
  }

  function detectFields(lines, values, categories, verticals = [], lots = null) {
    const fields = [];
    // Tabela po lotovima samo kad su kolone zaista cijena, popust i PDV.
    if (lots && lines.some((l) => /popust/.test(l.norm)) && lines.some((l) => /iznos pdv/.test(l.norm))) lines.forEach((line) => fields.push(...lotRowFields(line, lots, verticals)));
    const runsByLine = lines.map(blankRuns);
    const used = new Set();
    const ruleList = rules(values);
    const recap = categories.map((c) => ({ key: norm(c.title).replace(/^([ivxlcdm]+|\d+)[.)\s-]+/, ""), net: c.net }));
    // Zbirovi kategorija samo u rekapitulaciji (ispod njenog naslova), ne u naslovima kategorija tabele stavki.
    const pageText = lines.map((l) => l.norm).join(" ");
    const recapStart = lines.findIndex((l) => /rekapitulacij/.test(l.norm));

    lines.forEach((line, index) => {
      if (used.has(index)) return;
      const label = line.norm.replace(/^\[|\]$/g, "");
      let rule = ruleList.find((r) => r.re.test(label) && (!r.page || r.page.test(pageText)));
      let values;
      let hints = [];
      if (rule) {
        values = rule.values;
        hints = rule.hints || [];
      } else {
        // Rekapitulacija obrasca za cijenu: "II ZEMLJANI RADOVI" s praznom ćelijom.
        const key = label.replace(/^([ivxlcdm]+|\d+)[.)\s-]+/, "");
        const match = recapStart >= 0 && index > recapStart ? recap.find((c) => c.key && key === c.key) : null;
        if (!match) return;
        rule = { kind: "cell", recap: true };
        values = [match.net];
      }

      // Crte u istom redu (i one malo pomjerene po visini, < 4 pt) pa u sljedećih "span" redova.
      const near = lines.map((l, k) => k).filter((k) => k !== index && Math.abs(lines[k].y - line.y) < 4);
      const sameRow = [index, ...near].flatMap((k) => runsByLine[k]).filter((r) => !r.used).sort((a, b) => a.x - b.x);
      const runs = [...sameRow];
      for (let k = 1; k <= (rule.span || 0) && index + k < lines.length; k++) {
        if (near.includes(index + k)) continue;
        runs.push(...runsByLine[index + k].filter((r) => !r.used));
      }
      const useBlanks = rule.kind === "blank" || (rule.kind === "auto" && sameRow.length > 0);
      if (useBlanks) {
        values.forEach((value, i) => {
          const run = runs[i];
          if (!run) return;
          run.used = true;
          const size = Math.min(11, run.size);
          const runLine = lines.find((l) => Math.abs(l.y - run.y) < 2.5);
          if (value && runLine) value = withoutPrinted(String(value), around(runLine, run));
          const date = /^(\d{1,2})\.(\d{1,2})\.(\d{4})\.?$/.exec(String(value || ""));
          // "[___/____/___]": dan, mjesec i godina svaki na svoju crtu.
          const short = /^(\d{1,2})\.(\d{1,2})$/.exec(String(value || ""));
          if (short && run.segments.length === 2) {
            run.segments.forEach((seg, k) => fields.push({ x: seg.x + 1, y: run.y + 1.5, size, text: short[k + 1], hint: "" }));
            return;
          }
          if (date && run.segments.length === 3) {
            run.segments.forEach((seg, k) => fields.push({ x: seg.x + 1, y: run.y + 1.5, size, text: date[k + 1], hint: "" }));
            return;
          }
          fields.push({ x: run.x + 3, y: run.y + 1.5, size, text: value || "", hint: hints[i] || "", maxWidth: run.w });
        });
        return;
      }
      if (rule.kind === "blank") return;
      // Ćelija: desno od oznake, u ćeliji koju omeđuju linije tabele; preskače se ako u njoj već ima teksta.
      const hint = (rule.hints || [])[0] || line.text.replace(/[:\s]+$/, "").slice(0, 28);
      const cell = cellRight(line, verticals);
      // Ćelija mora biti zatvorena linijom i s desne strane; red koji ide do ivice tabele (npr. naslov
      // kategorije u tabeli stavki) nije polje za upis.
      if (cell && cell.end === Infinity) return;
      if (cell) {
        const filled = lines.some((l) => Math.abs(l.y - line.y) <= 2.5 && l.items.some((it) => it.x > cell.start + 1 && it.x < cell.end - 1));
        if (filled) return;
        fields.push({ x: cell.start + 6, y: line.y, size: Math.min(11, line.size), text: values[0] || "", hint, maxWidth: Number.isFinite(cell.end) ? cell.end - cell.start - 10 : 0 });
        return;
      }
      // Bez linija tabele (rijetko) kolona se procjenjuje iz susjednih redova; rekapitulacija tada ne.
      if (rule.recap || verticals.length) return;
      const column = valueColumn(lines, line.x);
      if (column <= line.right - 1 || line.items.some((it) => it.x >= column - 4)) return;
      fields.push({ x: column + 2, y: line.y, size: Math.min(11, line.size), text: values[0] || "", hint });
    });
    return fields;
  }

  /* ------------------------------------------------------------ editor */

  let measureCtx = null;
  function textWidth(text, px) {
    measureCtx ||= document.createElement("canvas").getContext("2d");
    measureCtx.font = `${px}px ${FONT_CSS}, Calibri, Arial, sans-serif`;
    return measureCtx.measureText(text).width;
  }

  function el(tag, cls, html) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (html !== undefined) node.innerHTML = html;
    return node;
  }

  /**
   * @param {{title:string, fileName:string, parts:Array<{doc:{id:number,url:string}, from:number, to:number}>, valuesUrl:string}} options
   */
  async function open(options) {
    const { escapeHtml, showToast, api, ICONS } = window.Tk;
    const overlay = el("div", "tk-pdffill");
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.innerHTML = `
      <div class="tk-pdffill-bar">
        <div class="tk-pdffill-title"><strong>${escapeHtml(options.title)}</strong>
          <span>Podaci su upisani na originalne stranice. Kliknite u polje da ga ispravite, prevucite <b>⠿</b> da ga pomjerite, kliknite na prazno mjesto da dodate tekst.</span></div>
        <div class="tk-pdffill-actions">
          <button type="button" class="tk-btn tk-btn-sm" data-fill-close>${ICONS.close || "×"}<span>Zatvori</span></button>
          <button type="button" class="tk-btn tk-btn-primary tk-btn-sm" data-fill-save disabled>${ICONS.download}<span>Preuzmi popunjen PDF</span></button>
        </div>
      </div>
      <div class="tk-pdffill-body"><div class="tk-pdffill-loading"><span class="tk-spinner"></span> Učitavam stranice i podatke…</div></div>`;
    document.body.appendChild(overlay);
    document.body.classList.add("tk-pdffill-open");
    const body = overlay.querySelector(".tk-pdffill-body");
    const saveBtn = overlay.querySelector("[data-fill-save]");

    const pages = []; // {part, number, view:[x0,y0,x1,y1], scale, layer, fields:[]}
    let dirty = false;

    const close = () => {
      if (dirty && !window.confirm("Zatvoriti bez preuzimanja? Upisani tekst neće biti sačuvan.")) return;
      document.removeEventListener("keydown", onKey);
      overlay.remove();
      document.body.classList.remove("tk-pdffill-open");
    };
    const onKey = (event) => { if (event.key === "Escape" && !event.target.closest?.(".tk-fill-field")) close(); };
    document.addEventListener("keydown", onKey);
    overlay.querySelector("[data-fill-close]").addEventListener("click", close);

    try {
      const [{ pdfjs, PDFLib, fontkit }, data] = await Promise.all([libraries(), api(options.valuesUrl)]);
      await document.fonts.load(`12px ${FONT_CSS}`).catch(() => {});
      body.innerHTML = "";
      const width = Math.min(body.clientWidth - 48, 980);

      for (const part of options.parts) {
        const bytes = await sourceBytes(part.doc);
        const pdf = await pdfjs.getDocument({ data: bytes.slice(0), isEvalSupported: false }).promise;
        for (let number = part.from; number <= Math.min(part.to, pdf.numPages); number++) {
          const page = await pdf.getPage(number);
          const base = page.getViewport({ scale: 1 });
          const scale = width / base.width;
          const viewport = page.getViewport({ scale });
          const wrap = el("div", "tk-pdffill-page");
          wrap.style.width = `${viewport.width}px`;
          wrap.style.height = `${viewport.height}px`;
          const canvas = document.createElement("canvas");
          const ratio = Math.min(2, window.devicePixelRatio || 1);
          canvas.width = Math.floor(viewport.width * ratio);
          canvas.height = Math.floor(viewport.height * ratio);
          canvas.style.width = `${viewport.width}px`;
          canvas.style.height = `${viewport.height}px`;
          const layer = el("div", "tk-pdffill-layer");
          wrap.append(canvas, layer);
          body.appendChild(wrap);
          await page.render({ canvasContext: canvas.getContext("2d"), viewport, transform: ratio !== 1 ? [ratio, 0, 0, ratio, 0, 0] : null }).promise;

          const info = { part, number, view: page.view, scale, layer, fields: [] };
          pages.push(info);
          if (!page.rotate) {
            const lines = textLines(await page.getTextContent());
            const verticals = await verticalLines(page, pdfjs.OPS).catch(() => []);
            detectFields(lines, partValues(data, part.lot), (part.lot ? data.lot_categories?.[part.lot] : data.categories) || [], verticals, data.lots).forEach((f) => addField(info, fit(f)));
          }
          layer.addEventListener("pointerdown", (event) => {
            if (event.target !== layer) return;
            const rect = layer.getBoundingClientRect();
            const size = 11;
            const field = addField(info, {
              x: info.view[0] + (event.clientX - rect.left) / scale,
              y: info.view[3] - (event.clientY - rect.top) / scale - size * 0.3,
              size, text: "", hint: "tekst",
            });
            dirty = true;
            setTimeout(() => field.input.focus(), 0);
          });
        }
      }
      saveBtn.disabled = false;
      saveBtn.addEventListener("click", () => save(PDFLib, fontkit));
      const filled = pages.reduce((n, p) => n + p.fields.filter((f) => f.text.trim()).length, 0);
      const empty = pages.reduce((n, p) => n + p.fields.filter((f) => !f.text.trim()).length, 0);
      showToast(`Upisano ${filled} polja${empty ? `, ${empty} za ručni upis (označena)` : ""}.`, "success");
    } catch (error) {
      body.innerHTML = `<div class="tk-pdffill-loading">${escapeHtml(error.message || "Prilog se ne može otvoriti.")}</div>`;
      return;
    }

    /** Dug tekst se smanjuje (najmanje 7 pt) da stane na crtu ili u ćeliju. */
    function fit(field) {
      if (field.text && field.maxWidth > 0) {
        while (field.size > 7 && textWidth(field.text, field.size) > field.maxWidth) field.size -= 0.5;
      }
      return field;
    }

    function place(info, field) {
      const px = field.size * info.scale;
      const left = (field.x - info.view[0]) * info.scale;
      const top = (info.view[3] - field.y) * info.scale - px * 0.86;
      field.node.style.left = `${left - 14}px`;
      field.node.style.top = `${top - 2}px`;
      field.input.style.fontSize = `${px}px`;
      const content = field.input.value || field.input.placeholder || "";
      field.input.style.width = `${Math.max(24, textWidth(content, px) + 6)}px`;
    }

    function addField(info, data) {
      const field = { ...data, text: data.text || "" };
      field.node = el("div", `tk-fill-field${field.text ? "" : " is-empty"}`);
      field.node.innerHTML = '<span class="tk-fill-grip" title="Prevucite da pomjerite">⠿</span><input type="text" spellcheck="false" /><button type="button" class="tk-fill-del" title="Obriši">×</button>';
      field.input = field.node.querySelector("input");
      field.input.value = field.text;
      field.input.placeholder = field.hint || "";
      field.input.style.fontFamily = `${FONT_CSS}, Calibri, Arial, sans-serif`;
      field.input.addEventListener("input", () => {
        field.text = field.input.value;
        field.node.classList.toggle("is-empty", !field.text);
        dirty = true;
        place(info, field);
      });
      field.input.addEventListener("keydown", (event) => {
        if (event.key === "Escape") { field.input.blur(); event.stopPropagation(); }
        if (event.key === "Enter") field.input.blur();
      });
      field.node.querySelector(".tk-fill-del").addEventListener("click", () => {
        info.fields = info.fields.filter((f) => f !== field);
        field.node.remove();
        dirty = true;
      });
      const grip = field.node.querySelector(".tk-fill-grip");
      grip.addEventListener("pointerdown", (event) => {
        event.preventDefault();
        grip.setPointerCapture(event.pointerId);
        const start = { cx: event.clientX, cy: event.clientY, x: field.x, y: field.y };
        const move = (e) => {
          field.x = start.x + (e.clientX - start.cx) / info.scale;
          field.y = start.y - (e.clientY - start.cy) / info.scale;
          place(info, field);
        };
        const up = () => {
          grip.removeEventListener("pointermove", move);
          grip.removeEventListener("pointerup", up);
          dirty = true;
        };
        grip.addEventListener("pointermove", move);
        grip.addEventListener("pointerup", up);
      });
      info.layer.appendChild(field.node);
      info.fields.push(field);
      place(info, field);
      return field;
    }

    async function save(PDFLib, fontkit) {
      const label = saveBtn.querySelector("span");
      const original = label.textContent;
      saveBtn.disabled = true;
      label.textContent = "Pripremam…";
      try {
        const out = await PDFLib.PDFDocument.create();
        out.registerFontkit(fontkit);
        // Podskup fonta (subset) u pdf-lib-u gubi slova kod Carlita, pa se ugrađuje cijeli font (~600 KB).
        // Bez ligatura ("ti", "fi"): pdf-lib im pogrešno računa širinu pa se u riječi pojavi razmak.
        const font = await out.embedFont(await loadFontBytes(), { subset: false, features: { liga: false, clig: false, dlig: false, calt: false } });
        const loaded = new Map();
        for (const info of pages) {
          if (!loaded.has(info.part.doc.id)) {
            loaded.set(info.part.doc.id, await PDFLib.PDFDocument.load(await sourceBytes(info.part.doc), { ignoreEncryption: true }));
          }
          const [page] = await out.copyPages(loaded.get(info.part.doc.id), [info.number - 1]);
          out.addPage(page);
          for (const field of info.fields) {
            const text = field.text.trim();
            if (text) page.drawText(text, { x: field.x, y: field.y, size: field.size, font, color: PDFLib.rgb(0, 0, 0) });
          }
        }
        const url = URL.createObjectURL(new Blob([await out.save()], { type: "application/pdf" }));
        const link = Object.assign(document.createElement("a"), { href: url, download: options.fileName });
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 30000);
        dirty = false;
        showToast("Popunjen PDF je preuzet.", "success");
      } catch (error) {
        showToast(error.message || "PDF nije napravljen.", "error");
      } finally {
        saveBtn.disabled = false;
        label.textContent = original;
      }
    }
  }

  window.TkPdfFill = { open, _detect: { textLines, blankRuns, detectFields, norm, partValues } };
})();
