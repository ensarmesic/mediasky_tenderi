/* Stranica Uputstvo: sadržaj sa strane, pretraga odjeljaka i štampa. */
(function () {
  "use strict";

  const sections = [...document.querySelectorAll("#guideBody > section")];
  const toc = document.getElementById("guideToc");
  const empty = document.getElementById("guideEmpty");
  const search = document.getElementById("guideSearch");

  document.getElementById("guideSearchIcon").innerHTML = window.Tk.ICONS.search;
  toc.innerHTML = sections.map((s) => `<a href="#${s.id}">${window.Tk.escapeHtml(s.dataset.title)}</a>`).join("");
  const links = new Map([...toc.children].map((a) => [a.hash.slice(1), a]));

  // Pretraga bez obzira na dijakritiku: "izmjena" i "čuvanje" se nađu i kao "cuvanje".
  const norm = (text) => text.toLowerCase().replace(/đ/g, "dj").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const texts = new Map(sections.map((s) => [s, norm(s.textContent)]));

  search.addEventListener("input", () => {
    const words = norm(search.value).split(/\s+/).filter(Boolean);
    let shown = 0;
    sections.forEach((s) => {
      const match = words.every((w) => texts.get(s).includes(w));
      s.hidden = !match;
      links.get(s.id).hidden = !match;
      if (match) shown += 1;
    });
    empty.hidden = shown > 0;
  });

  const mark = (id) => links.forEach((a, key) => a.classList.toggle("is-active", key === id));
  const observer = new IntersectionObserver((entries) => {
    const visible = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
    if (visible) mark(visible.target.id);
  }, { rootMargin: "-80px 0px -65% 0px" });
  sections.forEach((s) => observer.observe(s));

  document.getElementById("guidePrint").addEventListener("click", () => {
    search.value = "";
    search.dispatchEvent(new Event("input"));
    window.print();
  });
})();
