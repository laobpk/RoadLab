// Three small, self-contained panoramas. Keep the horizon and key landmarks
// inside the central 390 × 110 area for the narrowest crop.
const repeat=(n,draw)=>Array.from({length:n},(_,i)=>draw(i)).join('');
const gradient=(name,...colors)=>`<linearGradient id="${name}" x2="0" y2="1">${
 repeat(colors.length,i=>`<stop offset="${i/(colors.length-1)}" stop-color="${colors[i]}"/>`)
}</linearGradient>`;

function city(){
 // The zebra stripes and the kerbs share a vanishing point.
 const stripes=repeat(13,i=>{
  const a=(i-6)*14-4;
  return `M${240+a} 98h8L${240+2*a+16} 120h-16Z`;
 });
 return `<defs>
 ${gradient('sky','#102653','#365989','#9481cc','#ffafa2')}
 ${gradient('road','#58417b','#1a2954','#0d1d37')}
 <pattern id="windows" width="22" height="17" patternUnits="userSpaceOnUse">
  <path fill="#5885ce" d="M1 1h7v2H1zM6 11h4v2H6zM13 6h7v2h-7z"/>
  <path fill="#94e6ff" d="M12 1h3v2h-3zM1 6h4v2H1z"/>
  <path fill="#ffac91" d="M12 11h7v2h-7z"/>
 </pattern>
 </defs>
 <path fill="url(#sky)" d="M0 0H480V90H0z"/>
 <circle cx="203" cy="29" r="14" fill="#c9edff" opacity=".15"/>
 <circle cx="203" cy="29" r="10" fill="#c9edff"/>
 <path stroke="#cef2ff" d="M160 15h2m82 8h2m20-14h1m27 22h2M64 15h2m324 9h2"/>
 <path fill="#c9ceff" opacity=".45" d="M148 38l44-3 45 3zm86 7 35-3 29 3z"/>
 <path fill="#414c8d" d="M131 78V38h20v17h24V43h11v18h8V48h8v16h16v-9h12v11h20V50h11v8h10V31l8-7v35h17V48h19v-9h38v40Z"/>
 <path fill="#202f60" d="M0 80V31h34v17h20V25h18v14h33V18l23-8v41h10V36h27v28h13V54h13v9h14v9h21v-6h10v12h9V64h11v5h10V53h21V37h10V17h6V7h7v10h7v35h22V29l28 7v19h25V17h40v29h20V5h28v75Z"/>
 <path fill="url(#windows)" opacity=".78" d="M0 24h29v50H0zM59 38h23v36H59zM108 20h18v54h-18zM141 40h21v34h-21zM179 57h10v17h-10zM268 56h14v20h-14zM300 21h13v50h-13zM344 38h20v34h-20zM395 21h36v51h-36zM455 14h25v56h-25z"/>
 <path fill="#101f44" d="M0 85V43h38V29l19-5v38h28V5l17 10v58h21V58h27v13h18v7h59v7zm255-7h35V60h32V25h19v46h27V40h22v23h24V29h28v25h38v31H255z"/>
 <path stroke="#60eeff" stroke-width="2" fill="none" d="M38 51V30l18-5m44-6v45m32-13V9l-26 9m58 20v23m135-44h16m12 11v27m16-25 24 6v20m51-26v20M0 64h25m123 8h18m122-3h24m40-5h22"/>
 <path stroke="#ff82c1" stroke-width="2" fill="none" d="M64 65h29m33-1h19m-19 5h13m165-60h4m28 22v24m49-12v18m16-44h26M0 69h38"/>
 <path fill="#0b172c" d="M0 80H480V130H0Z"/>
 <path fill="url(#road)" d="M0 130V117L217 79h46l217 38v13Z"/>
 <path fill="#6580c8" d="M0 107l209-28L0 112zm480 0L271 79l209 33Z"/>
 <path fill="#92edff" d="M0 118l212-38L0 122zm480 0L268 80l212 42Z"/>
 <path fill="#ff99b6" d="M0 94l208-15L0 90zm480 0L272 79l208 11Z"/>
 <path fill="#6288de" opacity=".47" d="M59 121l137-36-117 36zm356-3L305 89l138 30z"/>
 <path fill="#ffbf8f" d="M173 130l58-50-48 50zm134 0-58-50 48 50Z"/>
 <path fill="#a7d9f8" d="M112 94h256l5 2H107z${stripes}"/>
 <path fill="none" stroke="#071931" stroke-width="3" d="M74 86V44h72m260 42V44h-72"/>
 <path fill="#071931" d="M137 39h11v22h-11zm206 0h-11v22h11Z"/>
 <path stroke="#a4eaff" stroke-width="3" d="M80 46h24m296 0h-24"/>
 <g fill="#ff7276"><circle cx="142.5" cy="45" r="3.2"/><circle cx="337.5" cy="45" r="3.2"/></g>`;
}

function mountain(){
 const pines=(x,n,spacing,h)=>repeat(n,i=>{
  const s=h*(.7+((i*17)%11)/19);
  return `<use href="#fir" transform="translate(${x+spacing*i} ${88+5*(i%3)}) scale(${s.toFixed(2)})"/>`;
 });
 return `<defs>
 ${gradient('sky','#4ba8b8','#98dbd1','#ffe6a7','#ffc886')}
 <path id="fir" d="M0 0l-10 1 6-12h-4l6-14h-3l5-16 5 16H2l6 14H4l6 12Z"/>
 </defs>
 <path fill="url(#sky)" d="M0 0H480V94H0z"/>
 <circle cx="184" cy="41" r="27" fill="#fff6bd" opacity=".35"/>
 <circle cx="184" cy="41" r="19" fill="#ffface"/>
 <path fill="#fff4cc" opacity=".82" d="M42 27l60-5 12 2 21-2 35 5zm82 15 31-4 60 4zm163-21 35-5 8 2 21-1 52 4z"/>
 <path fill="#629ea7" d="M0 25l68 30 38-23 73 31 58-21 62 4 40-15 21 15 41-22 79 30v30H0Z"/>
 <path fill="#417389" d="M122 74l58-23 14 3 16-12 12 1 36-34 25 20 9-4 29 24 11-2 59 23Z"/>
 <path fill="#ffd8a1" d="M145 68l35-17 14 3 16-12 12 1 36-34-6 17-14 9-13 20-14-2-8 9-7-4z"/>
 <path fill="#fff8df" d="M208 44l14-1 36-34 25 20 9-4 23 19-21-11 2 5-14-4-12-11 3 12-14-16-8 13-4-3-18 16 7-11-13 13z"/>
 <path fill="#8dd1ce" d="M258 10l10 20 18 21-16-12-5 3-9-16-7 6zm-36 38-23 12 16-15z"/>
 <path fill="#317f7b" d="M0 39l58 2 25 12 43-4 49 19 67-10 27-9 13 6 58-11 46 10 94-16v60H0Z"/>
 <path fill="#93d0ad" d="M75 56l134 21 84-17 28 4-103 35Z"/>
 <path fill="#23665a" d="M0 29l55 16 20 13 69 8 42 15 83-3 68-22 55 8 88-42v77H0z"/>
 <g fill="#1e6255">${pines(7,15,10,.75)}${pines(292,17,12,.83)}</g>
 <path fill="#2c8768" d="M0 66l172 19 117-7 46-14 145 21v45H0Z"/>
 <path fill="#80b975" d="M255 80c-119 9-30 10-6 11l106 9-19 9-297 21 76-22 124-2-114-19 69-8z"/>
 <path fill="#f3cd8e" d="M220 77c-49 3-42 7 31 9 170 4 132 22 32 26L165 130H36c58-22 132-27 202-29 80-3 92-7 10-10-104-5-85-14-28-14Z"/>
 <path fill="#244657" d="M219 77c-54 4-45 8 29 10 147 4 139 19 33 24l-124 19H53c62-22 136-24 190-27 83-3 100-9 6-13-96-4-88-11-30-13Z"/>
 <path fill="#fbd992" d="M215 78c-49 5-18 8 55 11 103 4 110 15-8 20-72 3-135 10-160 21h-9c33-13 92-18 165-22 119-6 106-14 10-19-76-3-104-7-53-11Z"/>
 <path fill="#144a43" d="M0 74l148 19 30 6L0 129zm480 10-55-3-85 37-135 12h275Z"/>
 <g fill="#103b39">${pines(-4,7,17,1.25)}${pines(391,7,17,1.3)}
 <path d="M0 78l95 19 26 4L0 122zm480-9-45 13-73 22 60-8-95 34h153Z"/></g>`;
}

function highway(){
 const tower=(x,y,s)=>`<g transform="translate(${x} ${y}) scale(${s})">
 <path stroke="#ffe4ac" fill="none" stroke-width="1.6" d="M0 0L-120 71M0 9L-95 74M0 18L-62 79M0 29L-37 82M0 1L158 110M0 10L122 106M0 19L88 103M0 29L62 100"/>
 <path fill="#583955" d="M-6 111-4 0h10l38 119H32L3 19l1 96Z"/>
 <path fill="#ffbc81" d="M-8 113-6 0h4l-2 112Zm13-96 28 93h-4Z"/>
 <path fill="#343551" d="M-3 44h20v4H-3zM-3 72h29v5H-3z"/>
 </g>`;
 return `<defs>
 ${gradient('sky','#bd5863','#fc855f','#ffb25f','#ffe089')}
 ${gradient('sea','#ea8370','#b75e71','#593e65')}
 </defs>
 <path fill="url(#sky)" d="M0 0H480V84H0z"/>
 <circle cx="149" cy="59" r="40" fill="#ffdc72" opacity=".26"/>
 <circle cx="149" cy="59" r="29" fill="#fff0ad"/>
 <path fill="#ffcc7a" d="M0 39l76-5 16 2 31-1 57 4zm53 19 49-4 69 2 20 2zm112-34 40-4 14 2 46-2 20 4zm142 7 54-6 92 6z"/>
 <path fill="#b36367" d="M0 56l54 6 40 15 45 6 60-12 16 1 47-9 42 12 71-20 105 5v26H0z"/>
 <path fill="#744964" d="M0 68l45 1 72 13H0zm169 14 56-6 49-4 29 3 86-11 91-14v38z"/>
 <path fill="url(#sea)" d="M0 82H480V130H0z"/>
 <path fill="#ffb379" d="M0 86h218l-126 3zm41 5h136l-61 3zm24 9h181l-111 2zm47 8h77l-55 2zm-4 11h104l-85 3Z"/>
 <path fill="#ffde8b" d="M127 82h45l-7 4 23 2-78 1 27-3zm-7 10h60l-28 2h-31zm-11 4h56l-9 2h-52zm12 7h79l-31 2h-52zm-10 10h64l-28 3h-33zm35 13h59l-72 2z"/>
 <path fill="#9c5369" d="M91 73l-7 27h5l6-27zm54 5 2 13h-3l-2-13zM12 68l-4 44h9l2-44Z"/>
 <path fill="#423151" d="M0 63c147 17 164 24 247 21v4C152 91 79 75 0 69Z"/>
 <path fill="#ffcd8a" d="M0 62c147 17 164 24 247 21v2C152 88 79 71 0 64Z"/>
 <path fill="#402d47" d="M199 85h4v8h-4zm38 2h5v11h-5zm34 4h7v13h-7zm38 9h9v20h-9zm56 7h10v23h-10z"/>
 ${tower(213,69,.17)}${tower(247,48,.42)}${tower(320,7,1)}
 <path fill="#252841" d="M196 84Q300 81 514 116v38Q314 94 196 86Z"/>
 <path fill="#87526a" d="M196 84Q300 79 510 109v26Q305 89 196 86Z"/>
 <path fill="#ffc17b" d="M196 84Q300 79 510 108v4Q300 80 196 84Z"/>
 <path fill="#fff2be" d="M196 86Q318 87 510 132v4Q318 88 196 86Z"/>
 <path stroke="#ffdf9a" stroke-width="2.2" stroke-dasharray="19 11" d="M253 87Q340 91 480 118" fill="none"/>
 <path stroke="#512f4f" stroke-width="2" d="M356 91V68h-8m75 32V66h-12M292 86V70h-7" fill="none"/>
 <path stroke="#ffefb0" stroke-width="3" d="M349 68h-9m73-2h-12m-113 4h-7"/>
 <path fill="#38293f" d="M0 104l42 4 38 13 31 9H0zm480-12-40 8 40 5z"/>`;
}

let serial=0;
export function roadArt(key){
 const prefix='road-art-'+(++serial)+'-';
 const scene=key==='mountain'?mountain():key==='highway'?highway():city();
 // Each card owns its paint servers even if two dialogs share a document.
 return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 130" width="100%" height="100%" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">${
  scene.replaceAll('id="','id="'+prefix).replaceAll('url(#','url(#'+prefix).replaceAll('href="#','href="#'+prefix)
 }</svg>`;
}

