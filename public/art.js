// 合签几何插画。每种场景的前景由色块和留白两层组成。
const motifs = {
  loan:['M5 12 36 4v8H5v29h38V12Z','M42 23H31a4 4 0 0 0 0 8h11'],
  receipt:['M7 6h34v8h-6v28l-5-4-5 4-5-4-5 4-5-4-4 4z','M13 16h15m-15 6h9m-9 6h13'],
  lease:['M3 21 24 3l21 18h-5v21H8V21z','M18 42V27h11v15M22 17h4'],
  sale:['M7 13h34l3 28H4z','M16 20q8 15 16 0','M16 15v-4a8 8 0 0 1 16 0v4'],
  templates:['M4 23h17v20H4zM25 5h19v38H25z','M31 14h7m-7 6h5','','M4 5h17v14H4z'],
  file:['M3 8q0-3 4-3h11l5 6h18q4 0 4 5l-3 23q0 3-3 3H6q-3 0-3-3z','M16 25h14m-14 6h9'],
  photos:['M3 37 17 11q2-4 5 0l16 28H4q-2 0-1-2M30 10a6 6 0 1 0 12 0 6 6 0 1 0-12 0','','','M21 39l12-18 13 18z'],
  ai:['M19 3Q22 20 38 23 21 26 19 44 16 26 1 23 16 19 19 3M37 0Q38 8 46 9 38 11 37 18 35 11 28 9 35 8 37 0M38 29Q39 35 45 36 39 38 38 44 37 38 31 36 37 35 38 29'],
  accident:['M4 24 10 8h28l6 16v15h-6v-4H10v4H4z','M11 21l4-8h18l4 8zM12 28h2m20 0h2'],
  parttime:['M3 13h42v28H3z','M5 22q19 8 38 0m-19 0v8','M15 12V7h18v5'],
  license:['M3 11h10l4-6h15l4 6h9v30H3z','M15 26a9 9 0 1 0 18 0 9 9 0 1 0-18 0'],
  service:['M4 24a20 20 0 1 1 40 0 20 20 0 1 1-40 0','M13 24l7 7 15-16'],
  cleaning:['M4 38q9-5 11-19l19 6-5 18z','M13 39l4-7m4 9 3-7','M25 22l7-18'],
  pet:['M9 35q15-30 30 0 2 11-14 5-18 6-16-5M4 18a4 5 0 1 0 8 0 4 5 0 1 0-8 0M14 10a4 6 0 1 0 8 0 4 6 0 1 0-8 0M26 10a4 6 0 1 0 8 0 4 6 0 1 0-8 0M37 18a4 5 0 1 0 8 0 4 5 0 1 0-8 0'],
  shop:['M7 21h34v21H7zM3 18 8 6h32l5 12q-5 8-10 0-6 8-11 0-5 8-11 0-5 8-10 0','M24 42V28h10v14M12 28h6v5h-6z'],
  parking:['M5 4h38v39H5z','M18 35V13h8a7 7 0 0 1 0 14h-8'],
  goods:['M3 13 24 4l21 9v23l-21 9-21-9z','M5 14l19 8 19-8m-19 8v20m-9-25 16-8'],
  decoration:['M3 4h34v15H3zM18 29h9v16h-9z','','M36 11h7v13H22v12'],
  gift:['M4 15h40v8H4zM7 24h34v18H7z','M24 16v25','M24 16Q9 13 12 6q7-6 12 9 3-15 11-9 4 7-11 10'],
  pasture:['M23 40Q2 41 3 19q18 0 20 21m1-6Q19 6 45 5q0 26-21 29'],
  statement:['M6 4h36v40H6z','M13 34v-9m10 9V16m11 18V10'],
  simple:['M4 24a20 20 0 1 1 40 0 20 20 0 1 1-40 0','M15 14l9 10 9-10m-9 10v12m-8-11h16m-16 5h16'],
  custom:['M5 43 8 31 35 4l10 10-28 27z','M28 12l9 9M9 31l8 8'],
  complaint:['','','M8 12h32M24 6v33M14 41h20M9 13 3 27h12zM39 13l-6 14h12z']
};
let serial=0;
export function art(type,scene=false) {
  const id='art'+(++serial);
  const [shape,line='',edge='',shadow='']=motifs[type]||motifs.file;
  const object=`<g stroke-linejoin="round" stroke-width="2"><path opacity=".35" d="${shadow}"/>
    <path fill="url(#${id})" stroke="url(#${id})" d="${shape}"/>
    <path d="${line}" class="line"/><path d="${edge}" class="edge"/></g>`;
  return `<svg class="drawing" aria-hidden="true" viewBox="${scene?'0 0 172 98':'0 0 50 50'}" fill="currentColor">
    <defs><linearGradient id="${id}" x1="0" x2="0.8" y2="1"><stop stop-color="currentColor" stop-opacity=".63"/><stop offset=".75" stop-color="currentColor"/></linearGradient></defs>
    ${scene?`<path opacity=".07" d="M19 68Q5 46 45 35T95 13Q146 9 148 43T134 78H29Z"/>
      <ellipse opacity=".12" cx="88" cy="78" rx="62" ry="6"/><circle opacity=".5" cx="32" cy="27" r="3"/>
      <path opacity=".45" d="M132 17h3v10h-3zm-4 4h11v2h-11z"/>
      <path opacity=".24" d="M35 76V46h18v30zm90 0V34h11v42zm13 0V53h10v23z"/>
      <g transform="translate(49 20) rotate(-6 20 26)"><rect width="47" height="57" rx="6" fill="#92e4d8"/><path d="M10 14h16M10 23h26M10 32h19M10 41h13" class="line"/></g>
      <g transform="translate(76 26) scale(1.13)">${object}</g>`:object}</svg>`;
}
