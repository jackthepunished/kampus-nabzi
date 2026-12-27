// Turns one element of the page into a one-page A4 PDF, without a library, so it also works offline.
// The element is painted on a canvas as the browser laid it out (backgrounds, rules, words); the picture then goes into a small PDF file.
{
const paint = (el, wide, high, sharp) => {
  const c = Object.assign(document.createElement('canvas'), { width: wide * sharp, height: high * sharp }), g = c.getContext('2d'), base = el.getBoundingClientRect(), z = base.width / wide;
  const box = r => [(r.left - base.left) / z, (r.top - base.top) / z, r.width / z, r.height / z];
  g.scale(sharp, sharp); g.fillStyle = '#fff'; g.fillRect(0, 0, wide, high); g.textBaseline = 'alphabetic';
  for (const n of [el, ...el.querySelectorAll('*')]) {
    const s = getComputedStyle(n), [x, y, w, h] = box(n.getBoundingClientRect()); if (!w || !h || s.visibility === 'hidden') continue;
    if (!/^(transparent|rgba\(0, 0, 0, 0\))$/.test(s.backgroundColor)) { g.fillStyle = s.backgroundColor; g.beginPath(); g.roundRect(x, y, w, h, ['TopLeft', 'TopRight', 'BottomRight', 'BottomLeft'].map(k => Math.min(parseFloat(s[`border${k}Radius`]) || 0, w / 2, h / 2))); g.fill(); }
    const top = parseFloat(s.borderTopWidth), low = parseFloat(s.borderBottomWidth); if (top) { g.fillStyle = s.borderTopColor; g.fillRect(x, y, w, top); } if (low) { g.fillStyle = s.borderBottomColor; g.fillRect(x, y + h - low, w, low); }
  }
  const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), at = document.createRange();
  for (let n; n = walk.nextNode();) {
    const s = getComputedStyle(n.parentElement); g.font = `${s.fontWeight} ${s.fontSize} ${s.fontFamily}`; g.fillStyle = s.color; const up = g.measureText('x').fontBoundingBoxAscent;
    for (const m of n.data.matchAll(/\S+/g)) { at.setStart(n, m.index); at.setEnd(n, m.index + m[0].length); const l = [...at.getClientRects()]; if (!l.length) continue; if (l.length === 1) { const [x, y] = box(l[0]); g.fillText(m[0], x, y + up); } else for (let i = 0; i < m[0].length; i++) { at.setStart(n, m.index + i); at.setEnd(n, m.index + i + 1); const [x, y] = box(at.getBoundingClientRect()); g.fillText(m[0][i], x, y + up); } }   // a broken word goes letter by letter
  }
  return c;
};
// jpg = bytes of a JPEG of w by h pixels
const wrap = (jpg, w, h, title) => {
  const enc = new TextEncoder(), parts = [], at = []; let size = 0; const put = x => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); size += b.length; }, obj = (...x) => { at.push(size); put(`${at.length} 0 obj\n`); x.forEach(put); put('\nendobj\n'); };
  const draw = 'q 595.28 0 0 841.89 0 0 cm /I Do Q', name = 'FEFF' + [...title].map(c => c.codePointAt(0) > 65535 ? '003F' : c.charCodeAt(0).toString(16).padStart(4, '0')).join('');
  put('%PDF-1.4\n'); put(Uint8Array.of(37, 226, 227, 207, 211, 10));
  obj('<</Type/Catalog/Pages 2 0 R/Lang(tr)/ViewerPreferences<</DisplayDocTitle true>>>>'); obj('<</Type/Pages/Kids[3 0 R]/Count 1>>'); obj('<</Type/Page/Parent 2 0 R/MediaBox[0 0 595.28 841.89]/Resources<</XObject<</I 4 0 R>>>>/Contents 5 0 R>>');
  obj(`<</Type/XObject/Subtype/Image/Width ${w}/Height ${h}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${jpg.length}>>\nstream\n`, jpg, '\nendstream'); obj(`<</Length ${draw.length}>>\nstream\n${draw}\nendstream`); obj(`<</Title<${name}>>>`);
  const from = size; put(`xref\n0 ${at.length + 1}\n0000000000 65535 f \n${at.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<</Size ${at.length + 1}/Root 1 0 R/Info 6 0 R>>\nstartxref\n${from}\n%%EOF\n`);
  return new Blob(parts, { type: 'application/pdf' });
};
globalThis.wrapPdf = wrap;
globalThis.pageToPdf = async (el, title, sharp = 2.6) => {
  await document.fonts?.ready; const c = paint(el, el.offsetWidth, el.offsetHeight, sharp), url = c.toDataURL('image/jpeg', .93);   // toBlob waits for an idle moment, up to 7 seconds
  if (!url.startsWith('data:image/jpeg')) throw new Error('canvas');
  return wrap(Uint8Array.from(atob(url.split(',')[1]), x => x.charCodeAt(0)), c.width, c.height, title);
};
}
