/**
 * Redraws by changing only what differs. The page is still written as one HTML string, but it is parsed
 * off screen and laid over what is showing: unchanged nodes stay, so icons don't reload, lists keep their
 * scroll position, the focused control keeps the focus and the browser only lays out what moved.
 */
export function patchHtml(el: Element, html: string): void {
  const next = document.createElement("template");
  next.innerHTML = html;
  patchChildren(el, next.content);
}

/** Whether `next` can be written over `old`, or has to take its place. */
function sameKind(old: Node, next: Node): boolean {
  if (old.nodeName !== next.nodeName) return false;
  if (!(old instanceof Element) || !(next instanceof Element)) return true;
  // A different list, slot or control starts fresh (at the top of its scroll); so does a different picture.
  const differs = (a: string) => old.getAttribute(a) !== next.getAttribute(a);
  return !differs("id") && !differs("data-keep") && !differs("data-fk") && old.classList[0] === next.classList[0] && !(old.nodeName === "IMG" && differs("src"));
}

function patchChildren(el: Node, want: Node): void {
  const old = [...el.childNodes];
  const next = [...want.childNodes];
  next.forEach((n, i) => {
    const o = old[i];
    if (!o) el.appendChild(n);
    else if (!sameKind(o, n)) el.replaceChild(n, o);
    else if (o instanceof Element) patchElement(o, n as Element);
    else if (o.nodeValue !== n.nodeValue) o.nodeValue = n.nodeValue;
  });
  for (const extra of old.slice(next.length)) el.removeChild(extra);
}

function patchElement(el: Element, want: Element): void {
  for (const a of [...el.attributes]) if (!want.hasAttribute(a.name)) el.removeAttribute(a.name);
  for (const a of [...want.attributes]) if (el.getAttribute(a.name) !== a.value) el.setAttribute(a.name, a.value);
  patchChildren(el, want);
  // What was typed or chosen lives beside the attributes: put fields back to what the HTML says.
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    const value = el instanceof HTMLInputElement ? (want.getAttribute("value") ?? "") : (want.textContent ?? "");
    if (el.value !== value) el.value = value;
  } else if (el instanceof HTMLSelectElement) {
    const value = (want.querySelector("option[selected]") ?? want.querySelector("option"))?.getAttribute("value");
    if (value != null && el.value !== value) el.value = value;
  }
}
