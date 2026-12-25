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

  /** Približne širine znakova (Times/Arial), da se nađe gdje u dijelu teksta počinje crta ("Datum:____" nije ravnomjerno). */
  const charWidth = (ch) => (ch === "…" ? 1 : /[_0-9]/.test(ch) ? 0.5 : /[\s.,:;'|!()[\]/iljtf-]/.test(ch) ? 0.29 : /[A-ZČĆŽŠĐmw%]/.test(ch) ? 0.7 : 0.47);
  /** Lijeva ivica svakog znaka u dijelu teksta, i desna ivica posljednjeg. */
  function charEdges(it) {
    const widths = [...it.str].map(charWidth);
    const unit = it.w / (widths.reduce((sum, w) => sum + w, 0) || 1);
    const edges = [it.x];
    widths.forEach((w) => edges.push(edges[edges.length - 1] + w * unit));
    return edges;
  }

  /** Znakovi reda s pozicijom; razmak između dijelova samo gdje ga stvarno ima ("Obavje" + "š" + "tenje" je jedna riječ). */
  function lineChars(line) {
    const out = [];
    line.items.forEach((it, i) => {
      const prev = line.items[i - 1];
      if (prev && it.x - (prev.x + prev.w) > it.size * 0.12) out.push({ ch: " ", x: it.x - 0.1 });
      const edges = charEdges(it);
      [...it.str].forEach((ch, k) => out.push({ ch, x: (edges[k] + edges[k + 1]) / 2 }));
    });
    return out;
  }

  /** Dvije bliske crte su jedno polje samo kad je između njih kosa crta ili tačka ("___/____", "__.__"); "+" i zarez ih dijele. */
  function dividedBetween(line, from, to) {
    return lineChars(line).some(({ ch, x }) => x > from && x < to && !/[\s/._…]/.test(ch));
  }

  /** Crte za upis ("_____", "[___/____/___]", "[…………]") u redu, s pozicijom i širinom. */
  function blankRuns(line) {
    const runs = [];
    for (const it of line.items) {
      const re = /_{2,}|[….]*…[….]*|\.{8,}/g;
      let m;
      while ((m = re.exec(it.str))) {
        const edges = charEdges(it);
        const x = edges[m.index];
        const w = edges[m.index + m[0].length] - x;
        runs.push({ x, w, y: it.y, size: it.size, used: false, segments: [{ x, w }] });
      }
    }
    // "___/____/___" je jedno polje (datum).
    const merged = [];
    for (const run of runs.sort((a, b) => a.x - b.x)) {
      const last = merged[merged.length - 1];
      if (last && run.x - (last.x + last.w) < 14 && Math.abs(run.y - last.y) < 2 && !dividedBetween(line, last.x + last.w, run.x)) {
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
    const placeDate = join(v["mjesto"], v["ponuda.datum"]) || "";
    return [
      { re: /obavjestenja (na|sa) portal/, kind: "blank", values: [v["tender.broj_obavjestenja"]], hints: ["broj obavještenja"] },
      { re: /obavjestenja o nabavci/, kind: "blank", values: [v["tender.broj_obavjestenja"], v["tender.datum_obavjestenja"]], hints: ["broj obavještenja", "datum objave"] },
      { re: /^broj nabavke\b/, kind: "blank", after: true, values: [v["tender.broj"]], hints: ["broj nabavke"] },
      { re: /^(broj ponude|ponuda br)/, kind: "auto", values: [v["ponuda.broj"], v["ponuda.datum"]], hints: ["broj ponude", "datum"] },
      { re: /^datum\b/, kind: "blank", values: [v["ponuda.datum"]], hints: ["datum"] },
      { re: /^izjavu dao\b/, kind: "blank", span: 1, values: [v["firma.ovlasteno_lice"]], hints: ["ime i prezime"] },
      { re: /^procenat ponudenog popusta/, kind: "blank", span: 1, values: [String(v["ponuda.popust_procenat"] || "").replace(/\s*%$/, ""), money(v["ponuda.popust"])], hints: ["% popusta", "iznos popusta"] },
      { re: /^popustom bez pdv/, kind: "cell", values: [money(v["ponuda.cijena_s_popustom"])] },
      { re: /sa ukljucenim popustom|sa popustom bez pdv|^ukupna cijena sa ponudenim popustom bez pdv/, kind: "auto", values: [money(v["ponuda.cijena_s_popustom"])] },
      { re: /^popust\b|popust koji dajemo/, kind: "auto", values: [money(v["ponuda.popust"])] },
      { re: /^(\d\.\s*)?cijena nase ponude bez pdv|^ukupna cijena u km bez pdv|^ukupno bez pdv/, kind: "auto", values: [money(v["ponuda.cijena_bez_pdv"])] },
      { re: /^pdv na cijenu|^pdv \(|^iznos pdv|^pdv:?$/, kind: "auto", values: [money(v["ponuda.pdv"])] },
      { re: /ukupna cijena za ugovor|^ukupno cijena u km sa|^ukupno sa pdv/, kind: "auto", values: [money(v["ponuda.ukupno"])] },
      { re: /^\(?slovima(?!.*odnosno).*\/\s*100/, kind: "blank", values: [money(v["ponuda.slovima"]).replace(/\s+i\s+\d{2}\/100$/, ""), (/(\d{2})\/100/.exec(v["ponuda.slovima"] || "") || [])[1]], hints: ["iznos slovima", "feninga"] },
      { re: /^\(?slovima(?!.*odnosno)/, kind: "blank", values: [money(v["ponuda.slovima"])], hints: ["iznos slovima"] },
      { re: /rok placanja/, kind: "blank", values: [v["ponuda.rok_placanja"]], hints: ["broj dana"] },
      { re: /ova ponuda vazi/, kind: "blank", span: 2, values: [v["ponuda.rok_vazenja"], v["ponuda.rok_vazenja_slovima"], v["ponuda.vazi_do"]], hints: ["broj dana", "dana slovima", "datum"] },
      { re: /ime i prezime (osobe|lica) koj[ae] je ovlasten|ovlastena osoba za potpis/, kind: "blank", span: 1, values: [v["firma.ovlasteno_lice"]], hints: ["ime i prezime"] },
      { re: /^mjesto i datum/, kind: "blank", span: 1, values: [placeDate], hints: ["mjesto i datum"] },
      // Varijanta obrasca u kojoj položaj i naziv firme imaju svaki svoju crtu.
      { re: /^ja,? nizepotpisani/, page: /naznaciti polozaj/, kind: "blank", span: 6,
        values: [v["firma.ovlasteno_lice"], v["firma.lk_broj"], v["firma.lk_izdata"], v["firma.funkcija"], v["firma.naziv"], v["firma.id_broj"], v["mjesto"], v["firma.adresa"]],
        hints: ["ime i prezime", "broj lične karte", "izdata od", "položaj", "naziv firme", "ID broj", "grad/općina", "ulica i broj"] },
      { re: /^ja,? nizepotpisani/, kind: "blank", span: 4,
        values: [v["firma.ovlasteno_lice"], v["firma.lk_broj"], v["firma.lk_izdata"], join(v["firma.funkcija"], v["firma.naziv"]), v["firma.id_broj"], v["mjesto"], v["firma.adresa"]],
        hints: ["ime i prezime", "broj lične karte", "izdata od", "položaj, naziv firme", "ID broj", "grad/općina", "ulica i broj"] },
      { re: /navesti tacan naziv ugovornog organa/, kind: "blank", values: [authorityName(v["tender.ugovorni_organ"])], hints: ["ugovorni organ"] },
      { re: /objavljeno obavjestenje o javnoj nabavci/, kind: "blank", values: [v["tender.broj_obavjestenja"]], hints: ["broj obavještenja"] },
      { re: /^(\d\.\s*)?kandidat\s*\/\s*ponudac\b/, kind: "blank", values: [v["firma.naziv"]], hints: ["naziv firme"] },
      { re: /^naziv ugovora\b/, kind: "auto", values: [v["tender.naziv"]] },
      { re: /^naziv i sjediste ponudaca/, kind: "cell", values: [join(v["firma.naziv"], v["firma.sjediste"])] },
      { re: /^naziv (ponudaca|dobavljaca)\b/, kind: "auto", values: [v["firma.naziv"]] },
      { re: /^adresa za dostavu poste/, kind: "cell", values: [v["firma.sjediste"]] },
      { re: /^adresa:?$/, kind: "cell", values: [join(v["firma.adresa"], v["firma.mjesto"])] },
      { re: /^(idb\s*\/\s*jib|id broj|jib|identifikacioni broj)\b/, kind: "auto", values: [v["firma.id_broj"]] },
      { re: /^pdv broj/, kind: "auto", values: [v["firma.pdv_broj"]] },
      { re: /^(broj )?(ziro[ -]?racun|transakcijsk)/, kind: "auto", values: [v["firma.racun"]] },
      { re: /^(da li je )?ponudac u sistemu pdv|^u sistemu pdv/, kind: "auto", values: [v["firma.u_sistemu_pdv"]] },
      { re: /^e ?-? ?mail[^@]*$/, kind: "auto", values: [v["firma.email"]] },
      { re: /^ime i prezime:?$/, kind: "cell", values: [v["firma.kontakt_osoba"]] },
      { re: /^kontakt osoba[:\s_]*$/, kind: "auto", values: [v["firma.kontakt_osoba"]] },
      { re: /^(broj telefona|telefon)\b/, kind: "auto", values: [v["firma.telefon"]] },
      { re: /^(broj faksa|faks|fax)\b/, kind: "auto", values: [v["firma.faks"]] },
    ];
  }

  /**
   * Crte usred rečenice (nacrt ugovora, izjave u kojima je oznaka u prethodnom redu): vrijednost se bira po
   * tekstu neposredno prije i poslije crte. Prethodne crte su u tekstu "_". [prije, poslije, vrijednost, opis]
   */
  function inlineRules(v) {
    const [, street, house] = /^(.*?)\s+(\d+\s*[a-zA-Z]?|bb)$/i.exec(String(v["firma.adresa"] || "").trim()) || [null, v["firma.adresa"], ""];
    const wordsOnly = (text) => String(text || "").replace(/\s*KM$/, "");
    const [, whole, cents] = /^(.*?)\s+i\s+(\d{2})\/100/.exec(v["ponuda.slovima"] || "") || [null, "", ""];
    const notice = "obavjestenj\\w* o (?:javnoj )?nabavci(?: \\(ako je objavljeno obavjestenje\\))?,? broj:?";
    const offer = "ponud\\w*(?: \\w+)?,? broj:?";
    return [
      [new RegExp(`${notice}$`), null, v["tender.broj_obavjestenja"], "broj obavještenja"],
      [new RegExp(`${notice} ?_ ?(?:/ ?\\d\\d)?,? (?:od|dana)$`), null, v["tender.datum_obavjestenja"], "datum objave"],
      [/sluzbenom glasniku bih.? broj:?$/, null, "", "broj Sl. glasnika"],
      [new RegExp(`${offer}$`), null, v["ponuda.broj"], "broj ponude"],
      [new RegExp(`${offer} ?_ ?od$`), null, v["ponuda.datum"], "datum ponude"],
      [/\bi (\d\. ?)?["„“”]?$/, /^["„“”]?,? ?(id broj|ul\.)/, v["firma.naziv"], "naziv firme"],
      [/\bul\.?$/, /^broj/, street, "ulica"],
      [/\bul\.? ?_ broj$/, null, house, "broj"],
      [/\bul\.? ?_ broj ?_ ?,$/, null, v["firma.mjesto"], "mjesto"],
      [/\bid( broj)?:?$/, null, v["firma.id_broj"], "ID broj"],
      [/(ziro|transakcijsk?i?ski)[ -]?racun( (dobavljaca|izvodaca|ponudaca))?( br\w*\.?)?:?$/, null, v["firma.racun"], "broj računa"],
      [/otvoren kod$/, null, String(v["firma.banka"] || "").replace(/[\s-]*bank[ae]$/i, ""), "banka"],
      [/zastupa direktor:?$/, null, v["firma.ovlasteno_lice"], "direktor"],
      [/na adresi:?$/, null, v["firma.adresa"], "ulica i broj"],
      [/sjediste se nalazi u$/, null, v["mjesto"], "grad/općina"],
      [/na raspolaganju$/, /^zaposlenika/, "", "broj osoba"],
      [/rukovodeceg osoblja$/, null, "", "broj osoba"],
      [/suda u$/, null, "", "sjedište suda"],
      [/pod brojem:?$/, null, "", "broj upisa u registar"],
      [/iznosi:?$/, /^km bez/, v["ponuda.cijena_s_popustom"], "cijena bez PDV-a"],
      [/bez uracunatog pdv-?a? \(slovima:?$/, null, wordsOnly(v["ponuda.slovima_bez_pdv"]), "slovima"],
      [/(iznosi:?|odnosno)$/, /^km (sa uracunatim pdv|\(slovima.{0,40}sa uracunatim pdv)/, v["ponuda.ukupno"], "cijena s PDV-om"],
      [/sa uracunatim pdv-?(om)? \(slovima:?$/, null, wordsOnly(v["ponuda.slovima"]), "slovima"],
      // Iznos slovima prelomljen u dva reda: piše se na dužu crtu u drugom redu.
      [/iznosi:? ?_ km \(slovima:? ?_$/, /^\+/, whole, "iznos slovima"],
      [/iznosi:? ?_ km \(slovima:?( ?_)+ ?\+$/, null, cents, "feninga"],
      [/zaposlenih ili angazovanih radnika\)$/, null, v["firma.broj_zaposlenih"] ? `Broj zaposlenih: ${v["firma.broj_zaposlenih"]}` : "", "broj zaposlenih"],
      [/\blot$/, null, v["tender.lot_broj"], "lot"],
      [/projektu ?["„“”]$/, null, v["tender.lot_naziv"], "naziv lota"],
    ];
  }

  /** Tekst prije i poslije crte, preko granica redova, s crtama kao "_". */
  function runContext(lines, index, run) {
    const chars = lineChars(lines[index]);
    const side = (test) => chars.filter((c) => test(c.x)).map((c) => c.ch).join("");
    const clean = (text) => norm(text).replace(/[_…]+|\.{4,}/g, "_").replace(/\s+/g, " ").trim();
    const before = [lines[index - 2]?.text, lines[index - 1]?.text, side((x) => x < run.x)].filter(Boolean).join(" ");
    const after = [side((x) => x > run.x + run.w), lines[index + 1]?.text, lines[index + 2]?.text].filter(Boolean).join(" ");
    return [clean(before), clean(after)];
  }

  /** Red "Ponuđač" u tabeli "Naziv, sjedište, adresa i ID broj | u sistemu PDV-a | potpis": naziv, adresa i ID broj jedno ispod drugog. */
  function bidderTableFields(lines, values, verticals) {
    const header = lines.find((l) => /naziv, sjediste, adresa i id broj/.test(l.norm));
    if (!header) return [];
    const cells = cellsAt(verticals, header.y);
    cells.forEach((c) => { c.text = norm(textIn(lines, c.x1, c.x2, header.y - 26, header.y + 26)); });
    const main = cells.find((c) => /naziv, sjediste/.test(c.text));
    const vat = cells.find((c) => /sistemu pdv/.test(c.text));
    if (!main) return [];
    // Linija reda ide od ivice do ivice kolone; sjenčenje zaglavlja je uže (završava unutar ćelije).
    const inside = ([from, to]) => (to - from > 3 ? 3 : 0);
    const reaches = (h) => h.x1 <= main.left[1] - inside(main.left) + 1 && h.x2 >= main.right[0] + inside(main.right) - 1;
    const cuts = (verticals.horizontals || []).filter((h) => reaches(h) && h.y < header.y - 2).map((h) => h.y)
      .sort((a, b) => b - a).filter((y, i, all) => i === 0 || all[i - 1] - y > 4);
    // Prvi pravi red ispod zaglavlja (sjenčenje zaglavlja ostavlja uske trake).
    const row = cuts.findIndex((y, i) => i + 1 < cuts.length && y - cuts[i + 1] > 28);
    if (row < 0) return [];
    const top = cuts[row];
    const bottom = cuts[row + 1];
    const text = [values["firma.naziv"], values["firma.sjediste"], values["firma.id_broj"] ? `ID broj: ${values["firma.id_broj"]}` : ""].filter(Boolean);
    const size = Math.min(10, (top - bottom - 6) / (text.length * 1.25 || 1));
    if (size < 6) return [];
    const out = text.map((t, i) => ({ x: main.x1 + 5, y: top - 3 - size - i * size * 1.25, size, text: t, hint: "", maxWidth: main.x2 - main.x1 - 10 }));
    if (vat) out.push({ x: (vat.x1 + vat.x2) / 2 - 8, y: (top + bottom) / 2 - 3, size: 11, text: values["firma.u_sistemu_pdv"] || "", hint: "DA/NE" });
    return out;
  }

  const TOTALS = [[/popustom i pdv|sa pdv/, "ukupno"], [/iznos pdv/, "pdv"], [/(ukljucenim|uracunatim|ponudenim|sa) popustom/, "cijena_s_popustom"], [/^popust|iznos popusta/, "popust"], [/cijena bez pdv/, "cijena_bez_pdv"]];

  /** Tabela cijene u izjavi bez lotova: zaglavlje "Ukupna cijena bez PDV-a | Popust | … | sa PDV-om", red jedinica (KM, %) i prazan red. */
  function totalsTableFields(lines, values, verticals) {
    const units = lines.find((l) => /^(km|%)( (km|%)){3,}$/.test(l.norm));
    if (!units || lines.some((l) => /^lot\s*-?\s*\d{1,2}$/.test(l.norm))) return [];
    const cells = cellsAt(verticals, units.y);
    const cuts = [...new Set((verticals.horizontals || []).filter((h) => cells[0] && h.x1 <= cells[0].x2 && h.x2 >= cells[0].x1 && h.y < units.y).map((h) => Math.round(h.y)))].sort((a, b) => b - a).filter((y, i, all) => i === 0 || all[i - 1] - y > 4);
    if (cuts.length < 2) return [];
    const out = cells.map((c) => {
      const title = norm(textIn(lines, c.x1, c.x2, units.y + 6, units.y + 75));
      const key = TOTALS.find(([re]) => re.test(title))?.[1];
      const percent = textIn(lines, c.x1, c.x2, units.y - 2, units.y + 2).trim() === "%";
      const text = key === "popust" && percent ? String(values["ponuda.popust_procenat"] || "").replace(/\s*%$/, "") : money(values[`ponuda.${key}`]);
      return key && { x: c.x1 + 5, y: (cuts[0] + cuts[1]) / 2 - 3, size: 11, text, hint: "iznos", maxWidth: c.x2 - c.x1 - 10 };
    });
    // Samo potpuno prepoznata tabela: svaka kolona ima svoj iznos.
    return out.length >= 4 && out.every(Boolean) ? out : [];
  }

  /** Obrazac s jednom stavkom: crta u koloni "Ukupna cijena bez PDV-a" i popust upisan kao "PROCENAT … / IZNOS PONUĐENOG / POPUSTA". */
  function priceSummaryFields(lines, values, verticals, runsByLine) {
    const out = [];
    const put = (run, text, hint) => { run.used = true; out.push({ x: run.x + 3, y: run.y + 1.5, size: Math.min(11, run.size), text, hint, maxWidth: run.w }); };
    lines.forEach((line, index) => {
      if (/^procenat ponudenog iznos ponudenog$/.test(line.norm)) {
        const run = [1, 2, 3].flatMap((k) => runsByLine[index + k] || []).find((x) => !x.used);
        if (run) put(run, String(values["ponuda.popust_procenat"] || "").replace(/\s*%$/, ""), "%");
        const cell = cellRight(line, verticals);
        if (cell && cell.end !== Infinity) out.push({ x: cell.start + 6, y: line.y, size: Math.min(11, line.size), text: money(values["ponuda.popust"]), hint: "iznos popusta", maxWidth: cell.end - cell.start - 10 });
      }
      if (!/^ukupna cijena bez pdv|ukupna cijena bez pdv-?a?$/.test(line.norm)) return;
      const title = line.items[line.items.length - 1];
      const column = cellsAt(verticals, line.y).find((c) => title.x >= c.x1 && title.x <= c.x2);
      if (!column || cellsAt(verticals, line.y).length !== 3) return;
      const rowIndex = lines.findIndex((l, k) => k > index && line.y - l.y < 90 && runsByLine[k].some((x) => !x.used && x.x >= column.x1 - 2 && x.x + x.w <= column.x2 + 2));
      const run = rowIndex >= 0 && runsByLine[rowIndex].find((x) => !x.used && x.x >= column.x1 - 2);
      if (run) put(run, money(values["ponuda.cijena_bez_pdv"]), "cijena bez PDV-a");
    });
    return out;
  }

  /** Spisak dokumenata uz ponudu ("1.________", ili tabela s rednim brojevima). */
  function documentListFields(lines, documents, verticals, runsByLine) {
    const list = lines.some((l) => /^sadrzaj ponude$|naziv dokumenta koji je sastavni dio ponude/.test(l.norm));
    if (!list || !documents.length) return [];
    const out = [];
    lines.forEach((line, index) => {
      const number = /^(\d{1,2})\.(?!\d)/.exec(line.items[0].str.trim())?.[1] || /^(\d{1,2})\.\s*_{4}/.exec(line.norm)?.[1];
      const name = number && documents[Number(number) - 1];
      if (!name) return;
      const run = runsByLine[index].find((x) => !x.used);
      if (run) {
        run.used = true;
        out.push({ x: run.x + 3, y: run.y + 1.5, size: Math.min(11, run.size), text: name, hint: "", maxWidth: run.w });
        return;
      }
      const from = line.items[0].x + line.items[0].w;
      const edges = edgesAt(verticals, line.y).filter((x) => x > from - 1);
      if (edges.length < 2) return;
      out.push({ x: edges[0] + 5, y: line.y, size: Math.min(10, line.size), text: name, hint: "", maxWidth: edges[1] - edges[0] - 10 });
    });
    return out;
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
    const horizontals = [];
    const addHorizontal = (y, x1, x2) => { if (Math.abs(x2 - x1) > 4) horizontals.push({ y, x1: Math.min(x1, x2), x2: Math.max(x1, x2) }); };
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
            if (Math.abs(b[1] - a[1]) < 2.5) addHorizontal((a[1] + b[1]) / 2, left, right);
            else if (right - left > 4) { addHorizontal(a[1], left, right); addHorizontal(b[1], left, right); }
          } else if (op === OPS.moveTo) {
            cur = pt(coords[c], coords[c + 1]); c += 2;
          } else if (op === OPS.lineTo) {
            const next = pt(coords[c], coords[c + 1]); c += 2;
            if (cur && Math.abs(next[0] - cur[0]) < 1.5) addVertical((next[0] + cur[0]) / 2, cur[1], next[1]);
            else if (cur && Math.abs(next[1] - cur[1]) < 1.5) addHorizontal((next[1] + cur[1]) / 2, cur[0], next[0]);
            cur = next;
          } else if (op === OPS.curveTo) {
            cur = pt(coords[c + 4], coords[c + 5]); c += 6;
          } else if (op === OPS.curveTo2 || op === OPS.curveTo3) {
            cur = pt(coords[c + 2], coords[c + 3]); c += 4;
          }
        }
      }
    }
    return Object.assign(out, { horizontals });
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

  /* ------------------------------------------------------------ tabela stavki u obrascu za cijenu */

  /** Ivice kolona tabele na visini y (dvostruke linije kao jedna; okvir cijelog lista se ne računa). */
  const rawEdges = (verticals, y) => verticals.filter((v) => v.y1 - 3 <= y && y <= v.y2 + 3).map((v) => v.x).sort((a, b) => a - b);
  function edgesAt(verticals, y) {
    return rawEdges(verticals, y).filter((x, i, all) => i === 0 || x - all[i - 1] > 4);
  }

  /** Ćelije reda na visini y. Bliske linije (dvostruke, ivice sjenčenja do 6 pt) su jedna granica [od, do]. */
  function cellsAt(verticals, y, edges = edgesAt(verticals, y)) {
    const bounds = [];
    edges.forEach((x) => {
      const last = bounds[bounds.length - 1];
      if (last && x - last[1] <= 6) last[1] = x;
      else bounds.push([x, x]);
    });
    return bounds.slice(0, -1).map((left, i) => ({ left, right: bounds[i + 1], x1: left[1], x2: bounds[i + 1][0] })).filter((c) => c.x2 - c.x1 > 14);
  }

  /** Ista kolona u drugom redu: ivice tog reda unutar granica kolone; null ako red nema te linije (nije dio tabele). */
  function cellInRow(cell, edges) {
    const pick = ([from, to]) => edges.filter((x) => x >= from - 2 && x <= to + 2);
    const left = pick(cell.left);
    const right = pick(cell.right);
    return left.length && right.length ? { x1: Math.max(...left), x2: Math.min(...right) } : null;
  }

  /** Tekst u pravougaoniku stranice, red po red. */
  function textIn(lines, x1, x2, y1, y2) {
    return lines.filter((l) => l.y >= y1 && l.y <= y2).map((l) => {
      const items = l.items.filter((it) => { const c = it.x + it.w / 2; return c > x1 && c < x2; });
      return items.map((it, i) => (i && it.x - (items[i - 1].x + items[i - 1].w) > it.size * 0.12 ? " " : "") + it.str).join("");
    }).filter(Boolean).join(" ");
  }

  /** Ivice zaglavlja koje se nastavljaju kroz redove ispod njega; sjenčenje pojedinih redova teksta u zaglavlju otpada. */
  function lastingEdges(lines, verticals, y) {
    const below = lines.filter((l) => l.y < y - 12).map((l) => edgesAt(verticals, l.y));
    const counts = edgesAt(verticals, y).map((x) => ({ x, n: below.filter((edges) => edges.some((e) => Math.abs(e - x) < 2)).length }));
    // Okvir lista i linija prolaze kroz sve redove; mjera je druga najčešća, pa pola od toga.
    const most = counts.map((c) => c.n).sort((a, b) => b - a)[1] || 0;
    const lasting = counts.filter((c) => c.n >= Math.max(1, most * 0.4)).map((c) => c.x);
    return lasting.length >= 5 ? lasting : edgesAt(verticals, y);
  }

  /** Kolone količina, jedinična cijena i iznos iz zaglavlja tabele; null ako stranica nema zaglavlje. */
  function priceColumns(lines, verticals) {
    for (const line of lines) {
      if (!/kolicin/.test(line.norm)) continue;
      const cells = cellsAt(verticals, line.y, lastingEdges(lines, verticals, line.y));
      cells.forEach((c) => { c.text = norm(textIn(lines, c.x1, c.x2, line.y - 30, line.y + 30)); });
      const q = cells.findIndex((c) => /kolicin/.test(c.text));
      const price = cells.findIndex((c, i) => i > q && /cijena/.test(c.text));
      const amount = cells.findIndex((c, i) => i > price && /iznos|ukupn|cijena/.test(c.text));
      if (q > 0 && price > 0 && amount > 0) return { qty: cells[q], price: cells[price], amount: cells[amount], left: cells[0].x1, top: line.y - 4 };
    }
    return null;
  }

  /** Moguća čitanja odštampane količine: "8.396.66" i "8.396,66" su 8396,66; "1.500" može biti i 1,5 i 1500. */
  function quantities(text) {
    const raw = String(text).replace(/\s/g, "");
    if (!/^\d[\d.,]*$/.test(raw)) return [];
    const parts = raw.replace(/[.,]+$/, "").split(/[.,]/);
    if (parts.length === 1) return [Number(parts[0])];
    const last = parts.pop();
    const out = [Number(`${parts.join("")}.${last}`)];
    if (last.length === 3) out.push(Number(parts.join("") + last));
    return out;
  }

  const words = (text) => new Set(norm(text).split(/[^a-z0-9]+/).filter((w) => w.length > 1));
  /** Koliko se opisi poklapaju (0-1), prema kraćem od njih. */
  function similarity(a, b) {
    if (!a.size || !b.size) return 0;
    let common = 0;
    a.forEach((w) => { if (b.has(w)) common += 1; });
    return common / Math.min(a.size, b.size);
  }

  /** Redovi tabele (svaka odštampana količina) sa svih stranica jednog obrasca. */
  function priceRows(pages) {
    const rows = [];
    let columns = null;
    pages.forEach(({ lines, verticals }, page) => {
      const header = priceColumns(lines, verticals);
      // Nastavak tabele na sljedećoj stranici često nema zaglavlje: važe iste kolone.
      columns = header || columns;
      if (!columns) return;
      const { qty, left } = columns;
      for (const line of lines) {
        if (header && line.y >= header.top) continue;
        const text = line.items.filter((it) => { const c = it.x + it.w / 2; return c > qty.x1 && c < qty.x2; }).map((it) => it.str).join("");
        // Neki PDF-ovi imaju količinu pomjerenu lijevo od kolone (odsječena, ne vidi se): vrijedi samo ako se poveže sa stavkom.
        const shifted = text ? null : line.items.find((it) => /^\d[\d.]*,\d{2,3}$/.test(it.str.trim()) && it.x + it.w > qty.x1 - 100 && it.x < qty.x1);
        const values = quantities(shifted ? shifted.str : text);
        if (!values.length) continue;
        const edges = rawEdges(verticals, line.y);
        const cells = { qty: cellInRow(columns.qty, edges), price: cellInRow(columns.price, edges), amount: cellInRow(columns.amount, edges) };
        if (!cells.qty || !cells.price || !cells.amount) continue;
        const mid = (qty.x1 + qty.x2) / 2;
        const cuts = (verticals.horizontals || []).filter((h) => h.x1 - 2 <= mid && mid <= h.x2 + 2).map((h) => h.y);
        rows.push({ page, y: line.y, size: line.size, values, shifted: !!shifted, columns: cells,
          top: Math.min(...cuts.filter((y) => y > line.y + 2), Infinity), bottom: Math.max(...cuts.filter((y) => y < line.y + 1), -Infinity), left });
      }
    });
    // Opis stavke je često u ćelijama iznad reda s količinom ("Obračun po m3."), a može početi i na prethodnoj
    // stranici: uzima se sve od prethodne stavke do kraja ovog reda.
    const end = (row) => (Number.isFinite(row.bottom) ? row.bottom : row.y - 4);
    rows.forEach((row, i) => {
      const prev = rows[i - 1];
      const right = row.columns.qty.x1;
      const own = textIn(pages[row.page].lines, row.left, right, end(row), Math.max(row.top === Infinity ? row.y : row.top, prev?.page === row.page ? end(prev) : Infinity));
      const carried = prev && prev.page === row.page - 1 ? textIn(pages[prev.page].lines, row.left, right, 45, end(prev)) : "";
      row.words = words(`${carried} ${own}`);
    });
    return rows;
  }

  /**
   * Povezuje redove tabele sa stavkama kalkulatora. Uslov je ista količina; redoslijed i opis odlučuju između
   * stavki s istom količinom. Red koji se ne može sigurno povezati ostaje prazan: pogrešna cijena u ponudi
   * je gora od prazne.
   */
  function matchRows(rows, items) {
    const pool = items.map((item) => ({ ...item, words: words(item.description) }));
    const same = (row, item) => item.qty !== null && row.values.some((v) => Math.abs(v - item.qty) < 0.0005);
    const score = rows.map((row) => pool.map((item) => (same(row, item) ? 1 + similarity(row.words, item.words) : 0)));
    const best = Array.from({ length: rows.length + 1 }, () => new Array(pool.length + 1).fill(0));
    for (let r = rows.length - 1; r >= 0; r--) {
      for (let i = pool.length - 1; i >= 0; i--) {
        best[r][i] = Math.max(best[r + 1][i], best[r][i + 1], score[r][i] ? score[r][i] + best[r + 1][i + 1] : 0);
      }
    }
    const pairs = new Array(rows.length).fill(-1);
    for (let r = 0, i = 0; r < rows.length && i < pool.length;) {
      if (score[r][i] && best[r][i] === score[r][i] + best[r + 1][i + 1]) pairs[r++] = i++;
      else if (best[r][i] === best[r + 1][i]) r += 1;
      else i += 1;
    }
    // Isti broj redova i stavki, i svaki red ima svoju količinu: redoslijed je potpun dokaz ako se opisi ne protive.
    const complete = rows.length === pool.length && pairs.every((i) => i >= 0);
    rows.forEach((row, r) => {
      const i = pairs[r];
      if (i < 0) return;
      const own = score[r][i] - 1;
      const better = pool.some((item, k) => k !== i && score[r][k] - 1 > own + 0.25);
      if (better || (!complete && own < 0.3)) pairs[r] = -1;
    });
    // Stavke premještene u kalkulatoru: preostali red dobija stavku samo ako je opis jasno isti i jedina je takva.
    rows.forEach((row, r) => {
      if (pairs[r] >= 0) return;
      const free = pool.map((item, k) => k).filter((k) => !pairs.includes(k) && score[r][k] - 1 >= 0.5).sort((a, b) => score[r][b] - score[r][a]);
      if (free.length === 1 || (free.length > 1 && score[r][free[0]] - score[r][free[1]] > 0.2)) pairs[r] = free[0];
    });
    return pairs;
  }

  /** Polja za jediničnu cijenu i iznos po stavkama i zbirove poglavlja, za sve stranice jednog obrasca. */
  function priceTable(pages, items, categories) {
    const fields = pages.map(() => []);
    let rows = priceRows(pages);
    if (rows.some((row) => row.shifted)) {
      const found = matchRows(rows, items);
      rows = rows.filter((row, i) => !row.shifted || found[i] >= 0);
    }
    // Obrazac koji ima samo ukupnu cijenu (stavke su u drugom prilogu) nema kolonu količine.
    const summary = !pages.some(({ lines }) => lines.some((l) => /kolicin/.test(l.norm))) && pages.some(({ lines }) => lines.some((l) => /^ukupno bez pdv|ukupna cijena bez pdv/.test(l.norm)));
    if (!rows.length || !items.length) {
      // "Sastavni dio Obrasca za cijenu ponude je ANEKS 10. ove TD-je – Ponuda-Specifikacija radova."
      const itemsAnnex = summary ? /sastavni dio obrasca za cijenu.{0,20}?(?:aneks|prilog) ?(\d{1,2})/.exec(pages.flatMap(({ lines }) => lines.map((l) => l.norm)).join(" "))?.[1] : null;
      return { summary, itemsAnnex, fields, rows: rows.length, filled: 0, unpriced: 0, unused: [] };
    }
    const pairs = matchRows(rows, items);
    let filled = 0;
    let unpriced = 0;
    rows.forEach((row, r) => {
      const item = items[pairs[r]];
      if (item && !item.price) unpriced += 1;
      if (item?.price) filled += 1;
      [["price", "cijena"], ["amount", "iznos"]].forEach(([key, hint]) => {
        const cell = row.columns[key];
        fields[row.page].push({ x: cell.x1 + 3, y: row.y, size: Math.min(10, row.size), text: item?.[key] || "", hint, maxWidth: cell.x2 - cell.x1 - 8, align: "right" });
      });
    });
    // "UKUPNA CIJENA (BEZ PDV-a) ZEMLJANI RADOVI:" ispod stavki poglavlja.
    const nets = categories.map((c) => ({ key: titleKey(c.title), net: c.net }));
    pages.forEach(({ lines, verticals }, page) => lines.forEach((line) => {
      const title = /^ukupn\w*( cijena)?( u km)? ?\(?bez pdv ?-? ?a?\)? ?:? ?(.*?):?$/.exec(line.norm)?.[3] || /^ukupno:? (.+?):?$/.exec(line.norm)?.[1];
      const key = titleKey(title || "");
      const starting = nets.filter((c) => key && c.key.startsWith(key));
      const match = nets.find((c) => key && c.key === key) || (starting.length === 1 ? starting[0] : null);
      const cell = match && cellRight(line, verticals);
      if (!cell || cell.end === Infinity) return;
      const amount = rows.find((row) => row.page === page)?.columns.amount || cell;
      const x1 = Math.max(cell.start, amount.x1 ?? cell.start);
      const x2 = amount.x2 ?? cell.end;
      fields[page].push({ x: x1 + 3, y: line.y, size: Math.min(10, line.size), text: match.net, hint: "zbir", maxWidth: x2 - x1 - 8, align: "right" });
    }));
    return { fields, rows: rows.length, filled, unpriced, unused: items.filter((_, i) => !pairs.includes(i)) };
  }

  /** Naziv poglavlja bez rednog broja ("II ZEMLJANI RADOVI" -> "zemljani radovi"). */
  function titleKey(title) {
    return norm(title).replace(/^([ivxlcdm]+|\d+|[a-z])[.)\s]+\s*(?=\S{3})/, "").replace(/\s*-\s*/g, "-");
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
    const chars = lineChars(line);
    const left = chars.filter((c) => c.x < run.x).map((c) => c.ch).join("");
    const right = chars.filter((c) => c.x > run.x + run.w).map((c) => c.ch).join("");
    return [/[^\s_]*$/.exec(left.replace(/[\s_]+$/, ""))[0], /^[^\s_,;)]*/.exec(right.replace(/^[\s_]+/, "").replace(/^\.\s+(?=\d)/, "."))[0]];
  }

  /** Dio broja ili datuma koji je na obrascu već odštampan ne upisuje se ponovo. */
  function withoutPrinted(value, [before, after]) {
    let text = value;
    if (before.length > 2 && /\d/.test(before) && text.startsWith(before)) text = text.slice(before.length);
    const tail = after.replace(/\.$/, "");
    if (tail.length > 2 && /\d/.test(tail) && text.replace(/\.$/, "").endsWith(tail)) text = text.replace(/\.$/, "").slice(0, -tail.length);
    // Tačka je već odštampana iza crte.
    else if (after.startsWith(".") && /\d\.$/.test(text)) text = text.slice(0, -1);
    return text;
  }

  function detectFields(lines, values, categories, verticals = [], lots = null, documents = [], options = {}) {
    const fields = [];
    const allValues = values;
    // Tabela po lotovima samo kad su kolone zaista cijena, popust i PDV.
    if (lots && lines.some((l) => /popust/.test(l.norm)) && lines.some((l) => /iznos pdv/.test(l.norm))) lines.forEach((line) => fields.push(...lotRowFields(line, lots, verticals)));
    const runsByLine = lines.map(blankRuns);
    fields.push(...totalsTableFields(lines, values, verticals), ...priceSummaryFields(lines, values, verticals, runsByLine));
    fields.push(...bidderTableFields(lines, values, verticals), ...documentListFields(lines, documents, verticals, runsByLine));
    const used = new Set();
    const ruleList = rules(values);
    const recap = categories.map((c) => ({ key: titleKey(c.title), net: c.net }));
    // Zbirovi kategorija samo u rekapitulaciji (ispod njenog naslova), ne u naslovima kategorija tabele stavki.
    const pageText = lines.map((l) => l.norm).join(" ");
    const recapStart = lines.findIndex((l) => /rekapitulacij/.test(l.norm));
    // Nastavak rekapitulacije na sljedećoj stranici: nazivi poglavlja bez ijedne odštampane količine.
    const recapContinued = !!options.recapContinues && recapStart < 0;

    /** Vrijednost na crtu; datum na "[___/____/___]" ide dan, mjesec i godina svaki na svoju. */
    function write(run, value, hint) {
      run.used = true;
      const size = Math.min(11, run.size);
      const runLine = lines.find((l) => Math.abs(l.y - run.y) < 2.5);
      if (value && runLine) value = withoutPrinted(String(value), around(runLine, run));
      const date = /^(\d{1,2})\.(\d{1,2})\.(\d{4})\.?$/.exec(String(value || ""));
      const short = /^(\d{1,2})\.(\d{1,2})$/.exec(String(value || ""));
      const split = (short && run.segments.length === 2 && short) || (date && run.segments.length === 3 && date);
      if (split) {
        run.segments.forEach((seg, k) => fields.push({ x: seg.x + 1, y: run.y + 1.5, size, text: split[k + 1], hint: "" }));
        return;
      }
      fields.push({ x: run.x + 3, y: run.y + 1.5, size, text: value || "", hint: hint || "", maxWidth: run.w });
    }

    lines.forEach((line, index) => {
      if (used.has(index)) return;
      const label = line.norm.replace(/^\[|\]$/g, "");
      let rule = ruleList.find((r) => r.re.test(label) && (!r.page || r.page.test(pageText)));
      let values;
      let hints = [];
      if (rule && /^ukupno bez pdv/.test(label) && lines.slice(Math.max(0, index - 2), index).some((l) => /^pdv:?$/.test(l.norm))) {
        // Greška u obrascu: red ispod PDV-a treba biti "sa PDV-om". Ne pogađa se, korisnik potvrđuje.
        values = [""];
        hints = ["provjeriti: sa PDV-om?"];
      } else if (rule) {
        values = rule.values;
        hints = rule.hints || [];
      } else {
        // Rekapitulacija obrasca za cijenu: "II ZEMLJANI RADOVI" s praznom ćelijom.
        const key = titleKey(label);
        const next = lines[index + 1] && Math.abs(lines[index + 1].x - (line.items[1]?.x ?? line.x)) < 4 ? titleKey(`${key} ${lines[index + 1].norm}`) : "";
        const match = recapStart >= 0 && index > recapStart || recapContinued ? recap.find((c) => c.key && (key === c.key || next === c.key)) : null;
        if (!match) return;
        // Tabela rekapitulacije može imati više praznih kolona (JM, količina, cijena): iznos ide u posljednju.
        const wide = cellsAt(verticals, line.y).filter((c) => c.x1 >= line.right - 1);
        if (wide.length > 1) {
          const cell = wide[wide.length - 1];
          fields.push({ x: cell.x1 + 3, y: line.y, size: Math.min(10, line.size), text: match.net, hint: "zbir", maxWidth: cell.x2 - cell.x1 - 8, align: "right" });
          return;
        }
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
        values.forEach((value, i) => { if (runs[i]) write(runs[i], value, hints[i]); });
        return;
      }
      // "Broj nabavke:" bez crte i bez ćelije: upis odmah iza oznake.
      if (rule.after && /^broj nabavke ?:$/.test(label) && values[0]) {
        fields.push({ x: line.right + 6, y: line.y, size: Math.min(11, line.size), text: values[0], hint: "" });
        return;
      }
      if (rule.kind === "blank") return;
      // Ćelija: desno od oznake, u ćeliji koju omeđuju linije tabele; preskače se ako u njoj već ima teksta.
      const hint = hints[0] || line.text.replace(/[:\s]+$/, "").slice(0, 28);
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

    // Preostale crte usred rečenice, po okolnom tekstu.
    const inline = inlineRules(allValues);
    lines.forEach((line, index) => runsByLine[index].filter((run) => !run.used).forEach((run) => {
      const [before, after] = runContext(lines, index, run);
      const rule = inline.find(([left, right]) => left.test(before) && (!right || right.test(after)));
      if (rule) write(run, rule[2], rule[3]);
    }));
    return fields;
  }

  /** Poruka iznad stranica: koliko je stavki dobilo cijenu i šta treba provjeriti. Null ako prilog nema tabelu cijena. */
  function priceNote(prices, title) {
    const name = title ? `${title}: ` : "";
    if (!prices.rows && prices.summary && /cijen\w* ponud/i.test(title || "")) {
      return { warning: false, text: `${name}ovaj obrazac ima samo ukupnu cijenu, bez stavki.${prices.itemsAnnex ? ` Stavke s jediničnim cijenama su u Prilogu ${prices.itemsAnnex}.` : ""}` };
    }
    if (!prices.rows) {
      return /cijen\w* ponud/i.test(title || "") && !prices.summary ? { warning: true, text: `${name}tabela stavki nije prepoznata, pa jedinične cijene i iznose upišite ručno.` } : null;
    }
    if (!prices.filled) return { warning: true, text: `${name}cijene nisu upisane jer u kalkulatoru za ovaj obrazac nema cijena (stavki u obrascu: ${prices.rows}).` };
    const problems = [];
    const unmatched = prices.rows - prices.filled - prices.unpriced;
    if (prices.unpriced) problems.push(`bez cijene u kalkulatoru: ${prices.unpriced}`);
    if (unmatched) problems.push(`redova koji se ne slažu s kalkulatorom (količina ili opis), pa su ostavljeni prazni: ${unmatched}`);
    if (prices.unused.length) problems.push(`stavki iz kalkulatora kojih nema u obrascu: ${prices.unused.length} (${prices.unused.slice(0, 3).map((i) => String(i.description).replace(/\s+/g, " ").slice(0, 50)).join("; ")}${prices.unused.length > 3 ? "…" : ""})`);
    return problems.length
      ? { warning: true, text: `${name}cijena upisana za ${prices.filled} od ${prices.rows} stavki. Provjerite: ${problems.join("; ")}.` }
      : { warning: false, text: `${name}cijene su upisane za svih ${prices.rows} stavki.` };
  }

  /* ------------------------------------------------------------ ručne izmjene (čuvaju se po stranici) */

  /** Stalna oznaka automatskog polja: mjesto na stranici prije poravnanja, pa ne zavisi od upisanog teksta. */
  function withKeys(fields) {
    const seen = new Map();
    return fields.map((f) => {
      const base = `${Math.round(f.x)}:${Math.round(f.y)}`;
      const n = seen.get(base) || 0;
      seen.set(base, n + 1);
      return { ...f, key: n ? `${base}#${n}` : base, auto: f.text || "" };
    });
  }

  /**
   * Sačuvane izmjene preko automatskih polja. Polje koje je samo pomjereno i dalje prati automatsku vrijednost;
   * ručni tekst ostaje, a "stale" znači da se automatska vrijednost u međuvremenu promijenila (npr. nova cijena).
   */
  function applyEdits(fields, edits) {
    const { changed = {}, deleted = [], added = [] } = edits || {};
    const keys = new Set(fields.map((f) => f.key));
    const out = fields.filter((f) => !deleted.includes(f.key)).map((f) => {
      const edit = changed[f.key];
      if (!edit) return f;
      const typed = typeof edit.text === "string";
      return { ...f, text: typed ? edit.text : f.text, dx: edit.dx || 0, dy: edit.dy || 0, savedAuto: typed ? edit.auto || "" : undefined, stale: typed && (edit.auto || "") !== f.auto };
    });
    // Ručni tekst čije polje više nije prepoznato ostaje na svom mjestu.
    const orphans = Object.entries(changed).filter(([key, edit]) => !keys.has(key) && edit.text).map(([, edit]) => edit);
    [...orphans, ...added].forEach((f) => out.push({ x: f.x, y: f.y, size: f.size, text: f.text, hint: "tekst", added: true }));
    return out;
  }

  /** Šta je na stranici ručno promijenjeno u odnosu na automatski upis. */
  function collectEdits(fields, deleted) {
    const changed = {};
    const added = [];
    fields.forEach((f) => {
      const place = { x: f.x, y: f.y, size: f.size };
      if (f.added) {
        if (f.text.trim()) added.push({ ...place, text: f.text });
        return;
      }
      const dx = f.x - f.baseX;
      const dy = f.y - f.baseY;
      const moved = Math.abs(dx) > 0.2 || Math.abs(dy) > 0.2;
      const typed = f.text !== f.auto;
      if (typed || moved) changed[f.key] = { ...place, ...(moved ? { dx, dy } : {}), ...(typed ? { text: f.text, auto: f.savedAuto ?? f.auto } : {}) };
    });
    return { changed, deleted: [...deleted], added };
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
          <span>Podaci su upisani na originalne stranice. Kliknite u polje da ga ispravite, prevucite <b>⠿</b> da ga pomjerite, kliknite na prazno mjesto da dodate tekst. Izmjene se čuvaju same.</span></div>
        <div class="tk-pdffill-actions">
          <span class="tk-pdffill-status" role="status" aria-live="polite"></span>
          <button type="button" class="tk-btn tk-btn-ghost tk-btn-sm" data-fill-reset hidden title="Obriši ručne izmjene na ovim stranicama i vrati automatski upis"><span>Vrati automatski upis</span></button>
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
    const statusEl = overlay.querySelector(".tk-pdffill-status");
    const resetBtn = overlay.querySelector("[data-fill-reset]");
    const editUrl = (info) => `${options.editsUrl}/${info.part.doc.id}/${info.number}`;

    /** Izmjena na stranici: čuva se pola sekunde poslije posljednjeg slova. */
    function touch(info) {
      if (!options.editsUrl) return;
      info.dirty = true;
      statusEl.textContent = "Čuvam…";
      statusEl.classList.remove("is-error");
      resetBtn.hidden = false;
      clearTimeout(info.timer);
      info.timer = setTimeout(() => store(info), 500);
    }
    /** Zahtjevi iste stranice idu jedan za drugim, da starije stanje ne pregazi novije. */
    function store(info) {
      clearTimeout(info.timer);
      info.saving = (info.saving || Promise.resolve()).then(async () => {
        if (!info.dirty) return;
        info.dirty = false;
        try {
          await api(editUrl(info), { method: "PUT", json: collectEdits(info.fields, info.deleted) });
          if (!pages.some((p) => p.dirty)) statusEl.textContent = "Sačuvano";
        } catch (error) {
          info.dirty = true;
          statusEl.textContent = "Nije sačuvano, pokušavam ponovo";
          statusEl.classList.add("is-error");
          clearTimeout(info.timer);
          if (overlay.isConnected) info.timer = setTimeout(() => store(info), 4000);
        }
      });
      return info.saving;
    }
    const storeAll = () => Promise.all(pages.map((info) => store(info)));
    // Zatvaranje kartice preglednika prije isteka pola sekunde.
    const onHide = () => pages.filter((p) => p.dirty).forEach((info) => fetch(editUrl(info), {
      method: "PUT", keepalive: true, credentials: "same-origin", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify(collectEdits(info.fields, info.deleted)),
    }).catch(() => undefined));
    window.addEventListener("pagehide", onHide);

    const close = async () => {
      await storeAll();
      if (pages.some((p) => p.dirty) && !window.confirm("Posljednje izmjene nisu sačuvane jer server nije dostupan. Zatvoriti i izgubiti ih?")) return;
      pages.forEach((p) => clearTimeout(p.timer));
      window.removeEventListener("pagehide", onHide);
      document.removeEventListener("keydown", onKey);
      overlay.remove();
      document.body.classList.remove("tk-pdffill-open");
    };
    const onKey = (event) => { if (event.key === "Escape" && !event.target.closest?.(".tk-fill-field")) close(); };
    document.addEventListener("keydown", onKey);
    overlay.querySelector("[data-fill-close]").addEventListener("click", close);

    resetBtn.addEventListener("click", async () => {
      if (!window.confirm("Obrisati sve ručne izmjene na prikazanim stranicama i vratiti automatski upis?")) return;
      resetBtn.disabled = true;
      await storeAll();
      try {
        await Promise.all(pages.map((info) => api(editUrl(info), { method: "PUT", json: { changed: {}, deleted: [], added: [] } })));
        pages.forEach((p) => { p.dirty = false; });
        await close();
        open(options);
      } catch (error) {
        resetBtn.disabled = false;
        showToast(error.message || "Izmjene nisu vraćene.", "error");
      }
    });

    try {
      const [{ pdfjs, PDFLib, fontkit }, data, saved] = await Promise.all([libraries(), api(options.valuesUrl), options.editsUrl ? api(options.editsUrl) : { edits: {} }]);
      await document.fonts.load(`12px ${FONT_CSS}`).catch(() => {});
      body.innerHTML = "";
      const width = Math.min(body.clientWidth - 48, 980);

      const notes = [];
      for (const part of options.parts) {
        const bytes = await sourceBytes(part.doc);
        const pdf = await pdfjs.getDocument({ data: bytes.slice(0), isEvalSupported: false }).promise;
        // Tabela stavki se prostire na više stranica, pa se cijene povezuju za cijeli prilog odjednom.
        const content = [];
        for (let number = part.from; number <= Math.min(part.to, pdf.numPages); number++) {
          const page = await pdf.getPage(number);
          content.push(page.rotate ? { lines: [], verticals: [] } : {
            lines: textLines(await page.getTextContent()),
            verticals: await verticalLines(page, pdfjs.OPS).catch(() => []),
          });
        }
        const categories = (part.lot ? data.lot_categories?.[part.lot] : data.categories) || [];
        const prices = priceTable(content, (part.lot ? data.lot_items?.[part.lot] : data.items) || [], categories);
        const note = priceNote(prices, part.title);
        if (note) notes.push(note);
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

          const info = { part, number, view: page.view, scale, layer, fields: [], deleted: [] };
          const edits = saved.edits?.[part.doc.id]?.[number];
          info.deleted = [...(edits?.deleted || [])];
          if (edits) resetBtn.hidden = false;
          pages.push(info);
          if (!page.rotate) {
            const { lines, verticals } = content[number - part.from];
            const auto = [...detectFields(lines, partValues(data, part.lot), categories, verticals, data.lots, data.documents || [], { recapContinues: content.slice(0, number - part.from).some((c) => c.lines.some((l) => /rekapitulacij/.test(l.norm))) }), ...prices.fields[number - part.from]];
            applyEdits(withKeys(auto), edits).forEach((f) => addField(info, fit(f)));
          } else {
            applyEdits([], edits).forEach((f) => addField(info, f));
          }
          layer.addEventListener("pointerdown", (event) => {
            if (event.target !== layer) return;
            const rect = layer.getBoundingClientRect();
            const size = 11;
            const field = addField(info, {
              x: info.view[0] + (event.clientX - rect.left) / scale,
              y: info.view[3] - (event.clientY - rect.top) / scale - size * 0.3,
              size, text: "", hint: "tekst", added: true,
            });
            setTimeout(() => field.input.focus(), 0);
          });
        }
      }
      const stale = pages.flatMap((p) => p.fields).filter((f) => f.stale);
      if (stale.length) {
        notes.unshift({ warning: true, text: `Ručno upisan tekst se razlikuje od novih podataka (${stale.slice(0, 4).map((f) => `"${f.text || "prazno"}", a sada bi bilo "${f.auto || "prazno"}"`).join("; ")}${stale.length > 4 ? `; i još ${stale.length - 4}` : ""}). Polja su označena crveno; ↺ vraća automatsku vrijednost.` });
      }
      if (notes.length) {
        const box = el("div", `tk-pdffill-notes${notes.some((n) => n.warning) ? " is-warning" : ""}`);
        box.innerHTML = notes.map((n) => `<div>${n.warning ? "⚠ " : "✓ "}${escapeHtml(n.text)}</div>`).join("");
        body.prepend(box);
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
        while (field.size > 6.5 && textWidth(field.text, field.size) > field.maxWidth) field.size -= 0.5;
        // Iznosi u tabeli su poravnati desno, kao u kalkulatoru.
        if (field.align === "right") field.x += Math.max(0, field.maxWidth - textWidth(field.text, field.size));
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
      const field = { ...data, text: data.text || "", baseX: data.x, baseY: data.y };
      field.x += data.dx || 0;
      field.y += data.dy || 0;
      field.node = el("div", `tk-fill-field${field.text ? "" : " is-empty"}${field.stale ? " is-stale" : ""}`);
      field.node.innerHTML = '<span class="tk-fill-grip" title="Prevucite da pomjerite">⠿</span><input type="text" spellcheck="false" /><button type="button" class="tk-fill-undo" title="Vrati automatsku vrijednost" hidden>↺</button><button type="button" class="tk-fill-del" title="Obriši">×</button>';
      const undo = field.node.querySelector(".tk-fill-undo");
      const showUndo = () => { undo.hidden = !!field.added || (field.text === field.auto && Math.abs(field.x - field.baseX) < 0.2 && Math.abs(field.y - field.baseY) < 0.2); };
      const settle = () => { field.stale = false; field.savedAuto = undefined; field.node.classList.remove("is-stale"); };
      field.input = field.node.querySelector("input");
      field.input.value = field.text;
      field.input.placeholder = field.hint || "";
      field.input.style.fontFamily = `${FONT_CSS}, Calibri, Arial, sans-serif`;
      field.input.addEventListener("input", () => {
        field.text = field.input.value;
        field.node.classList.toggle("is-empty", !field.text);
        settle();
        showUndo();
        touch(info);
        place(info, field);
      });
      undo.addEventListener("click", () => {
        field.text = field.auto;
        field.input.value = field.auto;
        field.x = field.baseX;
        field.y = field.baseY;
        field.node.classList.toggle("is-empty", !field.text);
        settle();
        showUndo();
        touch(info);
        place(info, field);
      });
      field.input.addEventListener("keydown", (event) => {
        if (event.key === "Escape") { field.input.blur(); event.stopPropagation(); }
        if (event.key === "Enter") field.input.blur();
      });
      field.node.querySelector(".tk-fill-del").addEventListener("click", () => {
        info.fields = info.fields.filter((f) => f !== field);
        field.node.remove();
        if (!field.added) info.deleted.push(field.key);
        touch(info);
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
          showUndo();
          touch(info);
        };
        grip.addEventListener("pointermove", move);
        grip.addEventListener("pointerup", up);
      });
      info.layer.appendChild(field.node);
      info.fields.push(field);
      showUndo();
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
        showToast("Popunjen PDF je preuzet.", "success");
      } catch (error) {
        showToast(error.message || "PDF nije napravljen.", "error");
      } finally {
        saveBtn.disabled = false;
        label.textContent = original;
      }
    }
  }

  window.TkPdfFill = { open, forget: () => sources.clear(), _detect: { textLines, blankRuns, detectFields, norm, partValues, priceTable, priceNote, quantities, verticalLines, withKeys, applyEdits, collectEdits } };
})();
