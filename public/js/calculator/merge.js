/* Kalkulator: spajanje izmjena kad više ljudi radi na istom tenderu. (dio public/app.js, učitava se prije njega)
   Poredi se zajedničko polazno stanje s mojim i s tuđim: ko je polje mijenjao, njegova vrijednost ostaje.
   Samo ako su oboje mijenjali baš isto polje, važi vrijednost onoga ko zadnji sačuva. */

function stableJson(value) {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value).filter((k) => value[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${stableJson(value[k])}`).join(",")}}`;
  }
  return value === undefined ? "undefined" : JSON.stringify(value);
}
function sameValue(a, b) {
  return a === b || stableJson(a) === stableJson(b);
}
function cloneValue(value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}
function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
function isIdList(value) {
  return Array.isArray(value) && value.every((item) => isPlainObject(item) && item.id !== undefined);
}
function isTextList(value) {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}
function mergeValue(base, mine, theirs) {
  if (sameValue(mine, base)) return cloneValue(theirs);
  if (sameValue(theirs, base) || sameValue(mine, theirs)) return cloneValue(mine);
  if (isIdList(mine) && isIdList(theirs)) return mergeLists(isIdList(base) ? base : [], mine, theirs, (item) => String(item.id));
  if (isTextList(mine) && isTextList(theirs)) return mergeLists(isTextList(base) ? base : [], mine, theirs, (item) => item);
  if (isPlainObject(mine) && isPlainObject(theirs)) {
    const from = isPlainObject(base) ? base : {};
    const out = {};
    new Set([...Object.keys(theirs), ...Object.keys(mine)]).forEach((key) => {
      const value = mergeEntry(from[key], mine[key], theirs[key]);
      if (value !== undefined) out[key] = value;
    });
    return out;
  }
  return cloneValue(mine);
}
/** Jedan član liste ili objekta; undefined znači da ga na toj strani nema. Izmjena je jača od brisanja. */
function mergeEntry(base, mine, theirs) {
  if (mine === undefined) return base === undefined || !sameValue(theirs, base) ? cloneValue(theirs) : undefined;
  if (theirs === undefined) return base === undefined || !sameValue(mine, base) ? cloneValue(mine) : undefined;
  return mergeValue(base, mine, theirs);
}
/** Lista po oznaci člana: redoslijed je tuđi, a moji novi članovi dolaze iza onog iza kojeg sam ih dodao. */
function mergeLists(base, mine, theirs, keyOf) {
  const index = (list) => new Map(list.map((item) => [keyOf(item), item]));
  const baseMap = index(base);
  const mineMap = index(mine);
  const out = [];
  theirs.forEach((item) => {
    const merged = mergeEntry(baseMap.get(keyOf(item)), mineMap.get(keyOf(item)), item);
    if (merged !== undefined) out.push(merged);
  });
  const theirKeys = new Set(theirs.map(keyOf));
  mine.forEach((item, i) => {
    const key = keyOf(item);
    if (theirKeys.has(key)) return;
    const merged = mergeEntry(baseMap.get(key), item, undefined);
    if (merged === undefined) return;
    let at = 0;
    for (let j = i - 1; j >= 0; j -= 1) {
      const found = out.findIndex((other) => keyOf(other) === keyOf(mine[j]));
      if (found >= 0) {
        at = found + 1;
        break;
      }
    }
    out.splice(at, 0, merged);
  });
  return out;
}
let lastUniqueId = 0;
/** Broj koji se ne ponavlja ni između korisnika, pa dvoje može istovremeno dodavati stavke. */
function uniqueId() {
  lastUniqueId = Math.max(lastUniqueId + 1, Date.now() * 1000 + Math.floor(Math.random() * 1000));
  return lastUniqueId;
}
