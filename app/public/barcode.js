'use strict';
// Disegna codici a barre EAN-13 (codici numerici validi) o Code 128-B (tutto il resto) come SVG.
(function () {
  const L = ['0001101','0011001','0010011','0111101','0100011','0110001','0101111','0111011','0110111','0001011'];
  const G = ['0100111','0110011','0011011','0100001','0011101','0111001','0000101','0010001','0001001','0010111'];
  const PARITY = ['LLLLLL','LLGLGG','LLGGLG','LLGGGL','LGLLGG','LGGLLG','LGGGLL','LGLGLG','LGLGGL','LGGLGL'];
  const C128 = ('212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 ' +
    '123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 232121 ' +
    '111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 ' +
    '231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 314111 221411 431111 111224 111422 121124 121421 ' +
    '141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 111242 121142 121241 114212 ' +
    '124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 114131 ' +
    '311141 411131 211412 211214 211232 2331112').split(' ');

  function ean13Bits(code) {
    const d = [...code].map(Number);
    const sum = d.slice(0, 12).reduce((s, n, i) => s + n * (i % 2 ? 3 : 1), 0);
    if ((10 - (sum % 10)) % 10 !== d[12]) return null;
    let bits = '101';
    for (let i = 1; i <= 6; i++) bits += (PARITY[d[0]][i - 1] === 'L' ? L : G)[d[i]];
    bits += '01010';
    for (let i = 7; i <= 12; i++) bits += [...L[d[i]]].map((b) => (b === '1' ? '0' : '1')).join('');
    return bits + '101';
  }

  function code128Bits(code) {
    const values = [104];
    for (const ch of code) {
      const v = ch.charCodeAt(0) - 32;
      values.push(v >= 0 && v <= 94 ? v : 31);
    }
    values.push(values.reduce((s, v, i) => s + v * (i || 1), 0) % 103, 106);
    return values.map((v) => [...C128[v]].map((w, i) => (i % 2 ? '0' : '1').repeat(Number(w))).join('')).join('');
  }

  window.barcodeSvg = function (code) {
    const bits = (/^\d{13}$/.test(code) && ean13Bits(code)) || code128Bits(code);
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', `0 0 ${bits.length + 20} 40`);
    svg.setAttribute('preserveAspectRatio', 'none');
    for (const m of bits.matchAll(/1+/g)) {
      const rect = document.createElementNS(ns, 'rect');
      rect.setAttribute('x', m.index + 10);
      rect.setAttribute('width', m[0].length);
      rect.setAttribute('height', 40);
      svg.append(rect);
    }
    return svg;
  };
})();
