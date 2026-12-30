// Settings and forms are grids of "text | box" where the text is a <label> standing before its box. This links the two, so that a click on the
// text works like a click on the box and a screen reader says the text when the box gets the focus. Only a label followed by exactly one box is linked.
const BOX = 'input:not([type=hidden]), select, textarea';
let n = 0;
export function linkLabels(root = document) {
  for (const l of root.querySelectorAll('label')) {
    if (l.dataset.linked ? document.getElementById(l.htmlFor) : l.htmlFor || l.querySelector(BOX)) continue;
    if (l.dataset.linked) { l.removeAttribute('for'); delete l.dataset.linked; }
    const next = l.nextElementSibling; if (!next || next.tagName === 'LABEL') continue;
    const boxes = next.matches(BOX) ? [next] : [...next.querySelectorAll(BOX)]; if (boxes.length !== 1) continue;
    const own = boxes[0].closest('label'); boxes[0].id ||= `box-${++n}`;
    if (own) { const t = own.textContent.trim(); if (t && !boxes[0].getAttribute('aria-label')) continue; }   // it already has its own text
    l.htmlFor = boxes[0].id; l.dataset.linked = '1';
  }
}
export function watchLabels() {
  let due = 0; const run = () => { due = 0; linkLabels(); };
  new MutationObserver(() => { due ||= requestAnimationFrame(run); }).observe(document.body, { childList: true, subtree: true }); run();
}
