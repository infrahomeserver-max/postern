/** Copies text to the clipboard. Resolves true only when it really worked, so callers never say "Copied" falsely. */
export async function copyText(text) {
  const t = String(text ?? '');
  try { if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(t); return true; } } catch { /* fall through to the older method */ }
  const ta = document.createElement('textarea');
  ta.value = t; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0;pointer-events:none';
  document.body.append(ta); ta.focus(); ta.select();
  let ok = false; try { ok = document.execCommand('copy'); } catch { ok = false; }
  ta.remove(); return ok;
}
/** Copy and tell the person what happened. */
export async function copyWithToast(text, toast, ok = 'Copied') {
  if (await copyText(text)) toast(ok, 'success'); else toast('Could not copy here. Select the text and press Ctrl+C.', 'error');
}
