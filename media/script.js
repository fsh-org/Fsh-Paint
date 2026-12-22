// Utility
function sanitizeHTML(text) {
  return text
    .replaceAll('&','&amp;')
    .replaceAll('<','&lt;');
}
const gcd = (a,b)=>b===0?a:gcd(b,a%b);

const distance = (v1, v2)=>Math.hypot((v2.cx??v2.x)-(v1.cx??v1.x), (v2.cy??v2.y)-(v1.cy??v1.y));
const angle = (v1, v2)=>Math.atan2((v2.cy??v2.y)-(v1.cy??v1.y), (v2.cx??v2.x)-(v1.cx??v1.x));
const rotateAround = (x,y,cx,cy,rad)=>{
  let dx = x-cx;
  let dy = y-cy;
  let c = Math.cos(rad);
  let s = Math.sin(rad);
  return {
    x: cx+dx*c - dy*s,
    y: cy+dx*s + dy*c
  };
};
const globalXToLocal = (x,b)=>(x-b.left)/b.width*window.projectdata.width;
const globalYToLocal = (y,b)=>(y-b.top)/b.height*window.projectdata.height;
const colorCompare = (a,i,b,tol)=>(Math.abs(a[i]-b[0])<=tol)&&(Math.abs(a[i+1]-b[1])<=tol)&&(Math.abs(a[i+2]-b[2])<=tol);

let oklchToHexCache = new Map();
function oklchToHex(L, c, hDeg) {
  let k = L+'-'+c+'-'+hDeg;
  if (oklchToHexCache.has(k)) return oklchToHexCache.get(k);
  L = parseFloat(L), c = parseFloat(c), hDeg = parseFloat(hDeg);
  const h = hDeg*Math.PI/180, a = Math.cos(h)*c, b = Math.sin(h)*c;
  const l = (L+0.3963377774*a+0.2158037573*b)**3;
  const m = (L-0.1055613458*a-0.0638541728*b)**3;
  const s = (L-0.0894841775*a-1.2914855480*b)**3;
  let R =  4.0767416621*l-3.3077115913*m+0.2309699292*s;
  let G = -1.2684380046*l+2.6097574011*m-0.3413193965*s;
  let B = -0.0041960863*l-0.7034186147*m+1.7076147010*s;
  const gamma = x => x<=0.0031308?12.92*x:1.055*x**(1/2.4)-0.055;
  const toHex = n => Math.round(Math.min(1,Math.max(0,gamma(n)))*255).toString(16).padStart(2,'0');
  let v = `#${toHex(R)}${toHex(G)}${toHex(B)}`;
  oklchToHexCache.set(k, v);
  return v;
}
function nameColor(color) {
  let list = colorNamer(color);
  list = [list.html[0], list.ntc[0], list.pantone[0], list.x11[0]];
  return list.toSorted((a,b)=>b.distance-a.distance)[0].name
}
async function getFonts() {
  let fonts = (await window.queryLocalFonts?.())??[];
  fonts = fonts
    .map(f=>f.family)
    .concat([...document.fonts].map(f=>f.family))
    .concat(['serif','sans-serif','monospace','cursive','fantasy','system-ui']);
  return Array.from(new Set(fonts))
    .toSorted((a, b)=>a.localeCompare(b, navigator.language, { sensitivity: 'base', ignorePunctuation: true }));
}
function isHWAOff() {
  const gl = document.createElement('canvas').getContext('webgl');
  if (!gl) return true;
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const renderer = info && gl.getParameter(info.UNMASKED_RENDERER_WEBGL);
  return /swiftshader|software|basic render/i.test(renderer||'');
}

// Saving
let savededupe;
function save(light=false) {
  window.projectdata.lastsave = Date.now();
  if (!light) window.projectdata.layers = window.projectdata.layers.map(l=>{
    if (l.type==='draw') {
      l.data = document.getElementById(l.id).toDataURL();
    } else if (l.type==='shapes') {
      l.data = document.getElementById(l.id).innerHTML
        .replaceAll(' class="select"','');
    }
    return l;
  });
  let tx = db.transaction(['projectdata'], 'readwrite');
  let dstore = tx.objectStore('projectdata');
  dstore.put(window.projectdata);
  compositeLayers(true).then(res=>res.convertToBlob()).then(blob=>{
    let reader = new FileReader();
    reader.onload = ()=>{
      document.getElementById('preview').src = reader.result;
      let tx = db.transaction(['projects'], 'readwrite');
      let pstore = tx.objectStore('projects');
      pstore.put({
        id: window.projectdata.id,
        name: window.projectdata.name,
        width: window.projectdata.width,
        height: window.projectdata.height,
        thumbnail: reader.result
      });
    };
    reader.readAsDataURL(blob);
  });
}
let lightsave = true;
function trysave(light=false) {
  if (!light) lightsave = false;
  if (savededupe) clearTimeout(savededupe);
  savededupe = setTimeout(async()=>{
    savededupe = null;
    save(lightsave);
    lightsave = true;
  }, 20);
}
window.trysave = trysave;

// Actions
function setActions() {
  document.querySelectorAll('#actions button').forEach(btn=>{
    btn.onclick = ()=>{
      let act = btn.getAttribute('action');
      switch(act) {
        case 'save':
          trysave();
          break;
        case 'export':
          document.getElementById('export').showModal();
          break;
        case 'rotate':
          rotate += Math.PI/2;
          break;
        case 'crotate':
          rotate -= Math.PI/2;
          break;
        case 'hflip':
          hflip = !hflip;
          break;
        case 'vflip':
          vflip = !vflip;
          break;
        case 'pzoom':
          zoom += 0.1;
          break;
        case 'mzoom':
          zoom -= 0.1;
          break;
      }
      transform();
    };
  });
}

// Tools
let tool = 'pencil';
window.tooloptions = { size: 20, step: 0, tolerance: 20, malpha: true, shape: 'square', tsize: 10, tfont: 'Lexend' };
const ExtraTool = document.getElementById('extra');
const shapes = [
  { name: 'square', svg: '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 256 256"><rect width="256" height="256" rx="20"/></svg>' },
  { name: 'circle', svg: '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 256 256"><circle cx="128" cy="128" r="128"/></svg>' },
  { name: 'line', svg: '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 256 256"><rect x="218.233" y="16" width="32" height="286" rx="16" transform="rotate(45 218.233 16)"/></svg>' }
];
window.setTool = (tol, _this)=>{
  tool = tol;
  document.querySelector('.tools [selected]').removeAttribute('selected');
  _this.setAttribute('selected', true);
  if (ExtraTool.getAttribute('type')===tool) return;
  ExtraTool.setAttribute('type', tool);
  switch(tool) {
    case 'pencil':
    case 'eraser':
      ExtraTool.innerHTML = `<label>Size: <input id="e-size" type="number" min="1" value="${window.tooloptions.size}" oninput="window.tooloptions.size=this.value"></label>
<label>Cap: <select id="e-cap"><option>round</option><option>butt</option><option>square</option></select></label>
<label>Step: <input id="e-step" type="number" min="0" value="${window.tooloptions.step}" oninput="window.tooloptions.step=this.value"></label>`;
      break;
    case 'select':
    case 'image':
      ExtraTool.innerText = '';
      break;
    case 'fill':
      ExtraTool.innerHTML = `<label>Tolerance: <input id="e-tol" type="number" min="0" value="${window.tooloptions.tolerance}" oninput="window.tooloptions.tolerance=this.value"></label>
<label>Maintain alpha: <input id="e-malpha" type="checkbox" ${window.tooloptions.malpha?'checked':''} onchange="window.tooloptions.malpha=this.checked"></label>`;
      break;
    case 'shapes':
      ExtraTool.innerHTML = shapes.map(s=>`<button name="${s.name}"${window.tooloptions.shape===s.name?' selected':''} aria-label="${s.name}" title="${s.name}">${s.svg}</button>`).join('');
      ExtraTool.querySelectorAll('button').forEach(btn=>{
        btn.onclick = ()=>{
          let name = btn.getAttribute('name');
          window.tooloptions.shape = name;
          document.querySelector('#extra button[selected]').removeAttribute('selected');
          btn.setAttribute('selected', true);
        };
      });
      break;
    case 'text':
      ExtraTool.innerText = '';
      getFonts().then(fonts=>{
        ExtraTool.innerHTML = `<label>Size: <input id="e-tsize" type="number" min="1" value="${window.tooloptions.tsize}" oninput="window.tooloptions.tsize=this.value"></label>
<label>Font: <select id="e-tfont" onchange="window.tooloptions.tfont=this.value">${fonts.map(f=>`<option style="font-family:${f}"${f===window.tooloptions.tfont?' selected':''}>${f}</option>`).join('')}</select></label>`;
      });
      break;
  }
};

// Colors
let colors = ['oklch(0.7404 0.1257 20.83)','oklch(0.7404 0.1257 67.83)','oklch(0.85 0.13 100)','oklch(0.7404 0.1257 140.47)','oklch(0.7404 0.1257 245.16)','oklch(0.7404 0.1257 308.19)','#ffffff',
'oklch(0.6187 0.2311 20.83)','oklch(0.7552 0.1466 67.83)','oklch(0.85 0.16 95.54)','oklch(0.8027 0.2256 140.47)','oklch(0.6869 0.1663 245.16)','oklch(0.647 0.2487 308.19)','#888888',
'oklch(0.3813 0.1311 20.83)','oklch(0.5178 0.0966 67.83)','oklch(0.5504 0.1043 94.54)','oklch(0.4377 0.1256 140.47)','oklch(0.4618 0.1163 245.16)','oklch(0.3724 0.1487 308.19)','#000000'];
let primary = document.getElementById('primary');
let secondary = document.getElementById('secondary');
const colorPicker = document.getElementById('colorpicker');
window.setColor = (color, what=primary)=>{
  what.style.setProperty('--color', color);
  what.dataset.value = color;
  what.dispatchEvent(new Event('input', { bubbles: true }));
};
let boxPicker = new iro.ColorPicker("#colorpicker", {
  width: 200,
  display: 'flex',
  layoutDirection: window.matchMedia('(max-width: 700px)').matches?'vertical':'horizontal',
  color: '#ffffff',
  borderWidth: 0,
  layout: [
    { component: iro.ui.Box },
    {
      component: iro.ui.Slider,
      options: {
        id: 'hue-slider',
        sliderType: 'hue'
      }
    },
    {
      component: iro.ui.Slider,
      options: {
        sliderType: 'alpha'
      }
    }
  ]
});
setTimeout(()=>{
  colorPicker.insertAdjacentHTML('beforeend', `<div class="picker-extra">
  <input id="hexcolor" value="#ffffff">
  <button id="picker"><svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 256 256"><path d="M208.496 1.46484C210.449 -0.487773 213.615 -0.487773 215.567 1.46484L254.534 40.4316C256.487 42.3843 256.487 45.5503 254.534 47.5029L215.567 86.4707C213.615 88.4233 213.615 91.5884 215.567 93.541L254.534 132.509C256.487 134.461 256.487 137.627 254.534 139.58L243.19 150.924C241.238 152.876 238.072 152.876 236.119 150.924L210.963 125.769C209.01 123.816 205.845 123.816 203.893 125.769L96.1074 233.552C95.4448 234.214 94.6094 234.678 93.6963 234.889L2.45117 255.945C1.01128 256.277 -0.27929 254.987 0.0527344 253.547L21.1094 162.302C21.3201 161.389 21.7837 160.553 22.4463 159.891L130.23 52.1064C132.183 50.1539 132.183 46.9887 130.23 45.0361L105.074 19.8799C103.122 17.9273 103.122 14.7611 105.074 12.8086L116.419 1.46484C118.372 -0.487773 121.538 -0.487773 123.49 1.46484L162.457 40.4316C164.41 42.3843 167.576 42.3842 169.528 40.4316L208.496 1.46484ZM155.717 70.5225C153.764 68.5698 150.598 68.5698 148.646 70.5225L40.8613 178.307C40.1988 178.969 39.7361 179.805 39.5254 180.718L29.5176 224.082C29.1853 225.522 30.4759 226.813 31.916 226.48L75.2812 216.474C76.1943 216.263 77.0298 215.799 77.6924 215.137L185.477 107.353C187.429 105.4 187.429 102.235 185.477 100.282L155.717 70.5225Z"/></svg></button>
</div>`);
  if (typeof EyeDropper!=='function') document.getElementById('picker').style.display = 'none';
}, 20);
function showColors() {
  primary.onclick = secondary.onclick = (evt)=>{
    if (colorPicker.open) colorPicker.close();
    colorPicker.show();
    let btnb = evt.target.getBoundingClientRect();
    let picb = colorPicker.getBoundingClientRect();
    colorPicker.style.left = Math.min(btnb.left, window.innerWidth-picb.width).toFixed(2)+'px';
    boxPicker.setColors([evt.target.dataset.value]);
    let HexColorIn = document.getElementById('hexcolor');
    HexColorIn.value = evt.target.dataset.value;
    let edit = (color)=>{
      if (HexColorIn.value!==color.hex8String) HexColorIn.value = color.hex8String;
      window.setColor(color.hex8String, evt.target);
    };
    boxPicker.on('input:change', edit);
    colorPicker.onclose = ()=>{
      edit({ hex8String: boxPicker.color.hex8String });
      boxPicker.off('input:change', edit);
    };
    HexColorIn.oninput = ()=>{
      try {
        boxPicker.setColors([HexColorIn.value]);
      } catch(err) {
        // Ignore :3
      }
      edit({ hex8String: HexColorIn.value });
    };
    document.getElementById('picker').onclick = async()=>{
      colorPicker.close();
      let eyeDropper = new EyeDropper();
      try {
        const result = await eyeDropper.open();
        boxPicker.setColors([result.sRGBHex]);
        edit({ hex8String: result.sRGBHex });
      } finally {
        colorPicker.show()
      }
    };
  };
  document.getElementById('rotatecolor').onclick = ()=>{
    let pi = primary.dataset.value;
    window.setColor(secondary.dataset.value);
    window.setColor(pi, secondary);
  };
  document.getElementById('colors').innerHTML = colors.map(c=>{
    let name = c.startsWith('oklch(')?nameColor(oklchToHex(...c.slice(6,c.length-1).split(' '))):nameColor(c);
    return `<button onclick="window.setColor('${c.startsWith('oklch(')?oklchToHex(...c.slice(6,c.length-1).split(' ')):c}')" style="--color:${c}" aria-label="${name}" title="${name}"></button>`
  }).join('');
}

// Effects
let AvailableEffects = { // Unit, Default, Min, Max
  blur: ['px', 0, 0, 25],
  brightness: ['%', 100, 0, 1000],
  contrast: ['%', 100, 0, 1000],
  grayscale: ['%', 0, 0, 100],
  'hue-rotate': ['deg', 0, 0, 360],
  invert: ['%', 0, 0, 100],
  opacity: ['%', 100, 0, 100],
  saturate: ['%', 100, 0, 1000],
  sepia: ['%', 0, 0, 100]
};
tippy(document.querySelector('#effects-panel .add'), {
  allowHTML: true,
  content: Object.keys(AvailableEffects).map(fil=>`<button onclick="window.addeffect('${fil}')">${fil.replace(/(?:^|\-)[a-z]/g,match=>match.toUpperCase().replace('-',' '))}</button>`).join(''),
  interactive: true,
  trigger: 'click',
  placement: 'bottom-end',
  sticky: true
});
function applyeffects() {
  window.projectdata.layers.forEach(layer=>{
    if (!layer.effects?.length) return;
    document.getElementById(layer.id).style.filter = layer.effects.map(effect=>`${effect.type}(${effect.value}${AvailableEffects[effect.type][0]})`).join(' ');
  });
}

// Blend modes
let AvailableBlends = ['normal','color','color-burn','color-dodge','darken','difference','exclusion','hard-light','hue','lighten','luminosity','multiply','overlay','saturation','screen','soft-light'];
function applyblends() {
  window.projectdata.layers.forEach(layer=>{
    if (!layer.blendmode) return;
    document.getElementById(layer.id).style.mixBlendMode = layer.blendmode;
  });
}

// Layers
const layerIcons = {
  draw: '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 256 256"><path d="M42.4876 170.991C59.9825 149.957 91.1969 147.111 112.19 164.656C133.182 182.201 136.017 213.475 118.523 234.51L116.663 236.746C99.8583 256.951 70.3108 260.66 49.0383 245.236L5.21509 213.462C1.65427 210.88 -0.307134 206.625 0.0393098 202.234C0.491684 196.503 4.75066 191.804 10.3987 190.805L18.7815 189.321C23.7638 188.44 28.3307 185.976 31.8088 182.294L42.4876 170.991ZM189.217 11.1699C204.048 -2.06402 226.313 -2.42185 241.57 10.3291C256.827 23.0803 260.481 45.1 250.161 62.1045L182.339 173.861C177.989 181.029 171.502 186.646 163.793 189.917L152.13 194.866C149.776 195.865 147.048 194.92 145.811 192.677L134.174 171.573C131.177 166.138 127.198 161.308 122.44 157.331L118.74 154.239C113.981 150.262 108.526 147.207 102.654 145.23L79.8518 137.551C77.4274 136.734 76.0086 134.214 76.5657 131.713L79.3254 119.322C81.1492 111.133 85.4936 103.725 91.7454 98.1465L189.217 11.1699Z"/></svg>',
  shapes: '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 256 256"><path d="M248 89.8242C252.418 89.8242 256 93.4061 256 97.8242V248C256 252.418 252.418 256 248 256H97.8242C93.4061 256 89.8242 252.418 89.8242 248V154.748C89.8244 150.944 92.5215 147.71 96.1689 146.628C120.37 139.452 139.452 120.37 146.628 96.1689C147.71 92.5213 150.944 89.8242 154.749 89.8242H248ZM68.8652 0C106.899 0 137.731 30.832 137.731 68.8652C137.731 106.899 106.899 137.731 68.8652 137.731C30.832 137.731 0 106.899 0 68.8652C0.00014019 30.8321 30.8321 0.000140208 68.8652 0Z"/></svg>'
};
const visibilityIcons = {
  'false': '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 256 256"><path d="M128 33C201.325 33 244.261 105.583 253.91 123.861C255.285 126.465 255.285 129.535 253.91 132.139C244.261 150.417 201.325 223 128 223C54.675 223 11.7386 150.417 2.0889 132.139C0.714388 129.535 0.714385 126.465 2.0889 123.861C11.7386 105.583 54.675 33 128 33ZM128 67C94.3107 67 67 94.3106 67 128C67 161.689 94.3107 189 128 189C161.689 189 189 161.689 189 128C189 94.3106 161.689 67 128 67Z"/><rect x="118" y="84" width="54" height="54" rx="27"/></svg>',
  'true': '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 256 256"><path d="M128 33C201.325 33.0003 244.261 105.584 253.911 123.861C255.285 126.465 255.285 129.535 253.911 132.139C244.261 150.416 201.325 223 128 223C54.6753 223 11.7389 150.417 2.08926 132.139C0.714647 129.535 0.714644 126.465 2.08926 123.861C11.7389 105.583 54.6753 33 128 33ZM128 67C94.311 67 67.0004 94.3106 67.0004 128C67.0004 161.689 94.311 189 128 189C161.69 189 189 161.689 189 128C189 94.3108 161.69 67.0002 128 67Z"/><rect x="118" y="84" width="54" height="54" rx="27"/><path d="M20 20L236 236" stroke-width="40" stroke-linecap="round" fill="none"/></svg>'
};
const FullArea = document.getElementById('area');
const TransformArea = document.getElementById('transforms');
const LayersArea = document.getElementById('layers');
const LayerList = LayersArea.querySelector('div.list');
new Sortable(LayerList, {
  animation: 150,
  onEnd: (evt)=>{
    if (evt.oldIndex===evt.newIndex) return;
    TransformArea.children[window.projectdata.layers.length-1-evt.newIndex][evt.oldIndex>evt.newIndex?'after':'before'](document.getElementById(window.projectdata.layers[evt.oldIndex].id));
    let item = window.projectdata.layers.splice(evt.oldIndex, 1)[0];
    window.projectdata.layers.splice(evt.newIndex, 0, item);
    trysave(true);
    showLayers();
  }
});
let selectedLayer = '';
window.createLayer = (type)=>{
  let id = Math.round(Math.random()*10**9).toString(36);
  window.projectdata.layers.unshift({ id, type, name: 'New layer', hidden: false, effects: [], blendmode: 'normal' });
  if (type==='draw') {
    TransformArea.insertAdjacentHTML('beforeend', `<canvas id="${id}" width="${window.projectdata.width}" height="${window.projectdata.height}"></canvas>`);
  } else if (type==='shapes') {
    TransformArea.insertAdjacentHTML('beforeend', `<svg id="${id}" width="${window.projectdata.width}" height="${window.projectdata.height}" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${window.projectdata.width} ${window.projectdata.height}"></svg>`);
  }
  if (LayerList.innerText.includes('No layers')) LayerList.innerText = '';
  LayerList.insertAdjacentHTML('afterbegin', `<div id="l-${id}"${id===selectedLayer?' selected':''}>
  <button>${layerIcons[type]??''} <input class="new" value="New layer" maxlength="50" onkeydown="if(event.key==='Enter')this.blur();" onblur="window.projectdata.layers[window.projectdata.layers.findIndex(l=>l.id==='${id}')].name=this.value;window.showLayers();window.trysave(true)"></button>
</div>`);
  LayerList.querySelector('input.new').focus();
  LayerList.querySelector('input.new').select();
  window.selectLayer(id);
  trysave(true);
};
window.selectLayer = (id)=>{
  let type = window.projectdata.layers.find(l=>l.id===id).type;
  document.getElementById('l-'+selectedLayer)?.removeAttribute('selected');
  document.getElementById('l-'+id).setAttribute('selected', true);
  if (document.getElementById(selectedLayer)) {
    let last = document.getElementById(selectedLayer);
    last.style.pointerEvents = '';
    primary.oninput = ()=>{};
    last.querySelector('.select')?.classList?.remove?.('select');
    window.svgactive = null;
  }
  selectedLayer = id;
  TransformArea.querySelectorAll('canvas').forEach(canvas=>canvas.onpointerdown=canvas.onpointermove=canvas.onpointerup=canvas.onpointercancel=()=>{});
  document.getElementById(id).style.pointerEvents = 'all';
  let disable = (ids,tf)=>ids.forEach(id=>document.getElementById(id).disabled=tf);
  if (type==='draw') {
    if (['select'].includes(tool)) window.setTool('pencil', document.getElementById('tools').children[0]);
    disable(['t-select'], true);
    disable(['t-pencil','t-eraser','t-fill'], false);
    handleActiveCanvas(document.getElementById(id));
  } else if (type==='shapes') {
    if (['pencil','eraser','fill'].includes(tool)) window.setTool('select', document.getElementById('tools').children[1]);
    disable(['t-select'], false);
    disable(['t-pencil','t-eraser','t-fill'], true);
    handleActiveSVG(document.getElementById(id));
  }
};
window.renameLayer = (_this, id, name, type)=>{
  LayersArea.classList.remove('contracted')
  _this.innerHTML = `${layerIcons[type]??''} <input class="new" value="${name}" maxlength="50" onkeydown="if(event.key==='Enter')this.blur();" onblur="window.projectdata.layers[window.projectdata.layers.findIndex(l=>l.id==='${id}')].name=this.value;window.showLayers();window.trysave(true)">`;
  LayerList.querySelector('input.new')?.focus();
  LayerList.querySelector('input.new')?.select();
};
window.togvisLayer = (id,_this)=>{
  let idx = window.projectdata.layers.findIndex(l=>l.id===id);
  let hidden = !window.projectdata.layers[idx].hidden;
  window.projectdata.layers[idx].hidden = hidden;
  _this.innerHTML = visibilityIcons[hidden.toString()];
  _this.parentElement.style.color = hidden?'var(--text-3)':'';
  _this.setAttribute('aria-label', hidden?'Show':'Hide');
  _this.setAttribute('title', hidden?'Show':'Hide');
  document.getElementById(id).style.opacity = hidden?'0':1;
  trysave();
};
window.dupeLayer = async(id)=>{
  let idx = window.projectdata.layers.findIndex(l=>l.id===id);
  let copy = structuredClone(window.projectdata.layers[idx]);
  copy.name = copy.name+' Copy';
  copy.id = Math.round(Math.random()*10**9).toString(36);
  window.projectdata.layers.splice(idx+1, 0, copy);
  let before = document.getElementById(id);
  let after = before.cloneNode(true);
  after.id = copy.id;
  before.before(after);
  after.getContext('2d').drawImage(before, 0, 0);
  showLayers();
  window.selectLayer(copy.id);
  trysave();
};
window.effectsLayer = async(btn, id)=>{
  let idx = window.projectdata.layers.findIndex(l=>l.id===id);
  window.projectdata.layers[idx].effects ??= [];
  let panel = document.getElementById('effects-panel');
  panel.show();
  let bounds = btn.getBoundingClientRect();
  panel.style.left = bounds.left+'px';
  panel.style.top = bounds.top+'px';
  function show() {
    panel.querySelector('.list').innerHTML = window.projectdata.layers[idx].effects
      .map((effect,i)=>`<div>
  <div>
    <label for="eff-${i}">${effect.type.replace(/(?:^|\-)[a-z]/g,match=>match.toUpperCase().replace('-',' '))}:</label>
    <button onclick="window.projectdata.layers[${idx}].effects[${i}].value=${AvailableEffects[effect.type][1]};trysave();window.refresheffectlist();applyeffects()" aria-label="Reset to default" title="Reset to default"><svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 256 256"><path d="M95.7647 241.537C75.8713 235.169 58.0916 223.746 44.0925 208.519C37.3753 201.213 39.6356 189.929 47.8637 184.379C56.0921 178.828 67.1536 181.182 74.3267 188.042C83.4684 196.784 94.5279 203.402 106.722 207.305C124.663 213.048 144.015 212.583 161.659 205.986C179.304 199.389 194.215 187.043 203.987 170.938C213.76 154.833 217.826 135.907 215.53 117.209C213.235 98.5119 204.711 81.1319 191.333 67.8698C177.955 54.6078 160.501 46.2358 141.785 44.1034C123.069 41.971 104.179 46.2031 88.1603 56.116C81.0132 60.5389 74.6228 65.9771 69.165 72.2172L90.5145 79.9878C94.9968 81.6194 95.4747 87.7693 91.2986 90.0743L35.8968 120.646C32.9482 122.273 29.2415 120.924 28.0287 117.782L5.23964 58.7514C3.52223 54.3014 7.84141 49.8975 12.3237 51.5287L33.7283 59.3193C43.0535 45.8251 55.1138 34.2979 69.2466 25.552C92.1304 11.3907 119.116 5.34589 145.854 8.39214C172.591 11.4384 197.525 23.3983 216.636 42.344C235.748 61.2898 247.925 86.1183 251.204 112.829C254.484 139.54 248.675 166.577 234.714 189.583C220.753 212.59 199.453 230.228 174.247 239.652C149.04 249.077 121.394 249.741 95.7647 241.537Z"></path></svg></button>
    <div style="flex:1"></div>
    <button onclick="window.projectdata.layers[${idx}].effects.splice(${i},1);trysave();window.refresheffectlist();applyeffects()" aria-label="Remove effect" title="Remove effect"><svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 256 256"><rect y="103" width="256" height="50" rx="25"/></svg></button>
  </div>
  <input id="eff-${i}" type="range" value="${effect.value}" min="${AvailableEffects[effect.type][2]}" max="${AvailableEffects[effect.type][3]}" oninput="window.projectdata.layers[${idx}].effects[${i}].value=this.value;trysave();applyeffects()">
</div>`)
      .join('');
  }
  window.refresheffectlist = show;
  window.addeffect = (type)=>{
    window.projectdata.layers[idx].effects.push({ type, value: AvailableEffects[type][1] });
    show();
    trysave();
  };
  show();
};
window.blendLayer = async(btn, id)=>{
  let idx = window.projectdata.layers.findIndex(l=>l.id===id);
  window.projectdata.layers[idx].blendmode ??= 'normal';
  let panel = document.getElementById('blend-panel');
  panel.show();
  let bounds = btn.getBoundingClientRect();
  panel.style.left = bounds.left+'px';
  panel.style.top = bounds.top+'px';
  panel.querySelector('select').innerHTML = AvailableBlends
    .map(blend=>`<option value="${blend}">${blend.replace('-',' ')}</option>`)
    .join('');
  panel.querySelector('select').value = window.projectdata.layers[idx].blendmode;
  panel.querySelector('select').onchange = (evt)=>{
    window.projectdata.layers[idx].blendmode = evt.target.value;
    applyblends();
    trysave();
  };
};
window.rasterLayer = async(id)=>{
  let idx = window.projectdata.layers.findIndex(l=>l.id===id);
  window.projectdata.layers[idx].type = 'draw';
  let img = await svgToImg(document.getElementById(id));
  document.getElementById(id).outerHTML = `<canvas id="${id}" width="${window.projectdata.width}" height="${window.projectdata.height}"></canvas>`;
  document.getElementById(id).getContext('2d').drawImage(img, 0, 0);
  window.selectLayer(id);
  showLayers();
  trysave();
};
window.deleteLayer = (id)=>{
  window.projectdata.layers = window.projectdata.layers.filter(l=>l.id!==id);
  document.getElementById(id).remove();
  if (selectedLayer===id) window.selectLayer(window.projectdata.layers[0]?.id??'');
  showLayers();
  trysave();
};
function showLayers() {
  LayerList.innerHTML = window.projectdata.layers
    .map(layer=>`<div id="l-${layer.id}"${layer.hidden?' style="color:var(--text-3)"':''}${layer.id===selectedLayer?' selected':''}>
  <button onclick="window.selectLayer('${layer.id}')" ondblclick="window.renameLayer(this, '${layer.id}', '${layer.name}', '${layer.type}')" data-namesec>${layerIcons[layer.type]??''} ${layer.name}</button>
  <button onclick="window.togvisLayer('${layer.id}', this)" class="other" aria-label="${layer.hidden?'Show':'Hide'}" title="${layer.hidden?'Show':'Hide'}">${visibilityIcons[layer.hidden.toString()]}</button>
  <button class="other" data-id="${layer.id}" data-name="${layer.name}" data-type="${layer.type}"><svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 256 256"><path fill-rule="evenodd" clip-rule="evenodd" d="M128 158C111.431 158 98 144.569 98 128C98 111.431 111.431 98 128 98C144.569 98 158 111.431 158 128C158 144.569 144.569 158 128 158ZM128 60C111.432 60 98.0001 46.5685 98.0001 30C98.0001 13.4315 111.432 -5.87112e-07 128 -1.31135e-06C144.569 -2.03558e-06 158 13.4315 158 30C158 46.5685 144.569 60 128 60ZM98 226C98 242.569 111.431 256 128 256C144.569 256 158 242.569 158 226C158 209.431 144.569 196 128 196C111.431 196 98 209.431 98 226Z"/></svg></button>
</div>`)
    .join('')||'No layers, create one';
  LayerList.querySelectorAll('button.other[data-id]').forEach(btn=>{
    let id = btn.getAttribute('data-id');
    let name = btn.getAttribute('data-name');
    let type = btn.getAttribute('data-type');
    tippy(btn, {
      allowHTML: true,
      content: `<button onclick="window.renameLayer(document.querySelector('#l-${id} [data-namesec]'), '${id}', '${name}', '${type}')"><svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 256 256"><path d="M72.5096 256C71.9573 256 71.5096 255.552 71.5096 255V238.941C71.5096 238.389 71.9573 237.941 72.5096 237.941H79.7382C84.9855 237.941 89.7557 237.463 94.0489 236.507C98.5806 235.312 102.158 233.041 104.782 229.695C107.644 226.109 109.075 220.932 109.075 214V17.9272H74.7295C67.8127 17.9272 62.3269 19.3614 58.2723 22.2297C54.2176 24.859 51.2362 28.4444 49.3281 32.986C47.42 37.2885 46.1082 42.0691 45.3927 47.3277L43.7065 61.8604C43.648 62.3647 43.2209 62.7451 42.7132 62.7451H26.0289C25.4655 62.7451 25.0133 62.2798 25.0293 61.7166L26.7611 0.971502C26.7766 0.430536 27.2195 0 27.7607 0H227.239C227.78 0 228.223 0.430535 228.239 0.971502L229.971 61.7166C229.987 62.2798 229.535 62.7451 228.971 62.7451H212.287C211.779 62.7451 211.352 62.3647 211.294 61.8604L209.607 47.3277C209.13 42.0691 207.819 37.2885 205.672 32.986C203.764 28.4444 200.782 24.859 196.728 22.2297C192.673 19.3614 187.068 17.9272 179.913 17.9272H145.209V214C145.209 221.41 146.521 225.866 149.145 229.69C151.768 233.275 155.346 235.315 159.878 236.51C164.41 237.705 169.299 237.941 174.546 237.941H181.775C182.327 237.941 182.775 238.389 182.775 238.941V255C182.775 255.552 182.327 256 181.775 256H72.5096Z"/></svg> Rename</button>
<button onclick="window.dupeLayer('${id}')"><svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 256 256"><rect x="88.5" y="88.5" width="155" height="155" rx="17.5" stroke-width="25" fill="none"/><rect width="180" height="180" rx="30"/></svg> Duplicate</button>
<button onclick="window.effectsLayer(this, '${id}')"><svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 256 256"><path d="M117.672 7.21582C121.197 -2.40484 134.803 -2.40478 138.328 7.21582L167.789 87.6162C167.891 87.8923 168.108 88.1107 168.384 88.2119L248.786 117.672C258.406 121.197 258.406 134.804 248.786 138.329L168.384 167.789C168.108 167.89 167.891 168.108 167.789 168.384L138.328 248.785C134.803 258.405 121.198 258.405 117.672 248.785L88.2123 168.384C88.1111 168.108 87.8926 167.89 87.6166 167.789L7.21521 138.329C-2.40516 134.804 -2.40504 121.197 7.21521 117.672L87.6166 88.2119C87.8927 88.1107 88.1111 87.8923 88.2123 87.6162L117.672 7.21582ZM89.9408 163.354C90.1363 163.451 90.3257 163.558 90.5082 163.675L90.2299 163.507C90.1351 163.453 90.0387 163.402 89.9408 163.354ZM8.69373 122.46C8.53563 122.525 8.38275 122.596 8.23474 122.671C8.38269 122.596 8.5357 122.526 8.69373 122.461V122.46Z"/></svg> Effects</button>
<button onclick="window.blendLayer(this, '${id}')"><svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 256 256"><rect x="11" y="11" width="170" height="170" rx="85" stroke-width="22" fill="none"/><rect x="75" y="75" width="170" height="170" rx="85" stroke-width="22" fill="none"/><path d="M78 128C78 100.386 100.386 78 128 78H178V128C178 155.614 155.614 178 128 178H78V128Z"/></svg> Blend Mode</button>
${type==='shapes'?`<button onclick="window.rasterLayer('${id}')">Rasterize</button>`:''}
<button onclick="window.deleteLayer('${id}')" style="color:var(--red-1)"><svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 256 256"><path d="M42.6776 7.32227C32.9145 -2.44063 17.0852 -2.44077 7.32214 7.32227C-2.44082 17.0853 -2.44069 32.9146 7.32214 42.6777L92.2616 127.617L7.32214 212.557C-2.44091 222.32 -2.44083 238.149 7.32214 247.912C17.0852 257.675 32.9145 257.675 42.6776 247.912L127.617 162.973L212.557 247.912C222.32 257.675 238.149 257.675 247.912 247.912C257.675 238.149 257.675 222.32 247.912 212.557L162.973 127.617L247.912 42.6777C257.675 32.9146 257.675 17.0853 247.912 7.32227C238.149 -2.44079 222.32 -2.44068 212.557 7.32227L127.617 92.2617L42.6776 7.32227Z"/></svg> Delete</button>`,
      interactive: true,
      trigger: 'click',
      placement: 'left-start',
      sticky: true
    });
  });
  LayersArea.querySelector('button.toggle').onclick = ()=>{
    LayersArea.classList.toggle('contracted');
    LayersArea.querySelector('button.toggle').style.transform = LayersArea.classList.contains('contracted')?'rotateY(180deg)':'';
  };
  let instance = tippy(LayersArea.querySelector('button.add'), {
    allowHTML: true,
    content: `<button onclick="window.createLayer('draw')">${layerIcons.draw} Free draw</button>
<button onclick="window.createLayer('shapes')">${layerIcons.shapes} Shapes</button>`,
    interactive: true,
    trigger: 'click',
    placement: 'bottom-end',
    sticky: true
  });
  instance.popper.addEventListener('click', (evt)=>{
    if (evt.target&&evt.target.tagName.toLowerCase()==='button') instance.hide();
  });
}
window.showLayers = showLayers;

// Drawing
function svgToImg(elem) {
  return new Promise((resolve)=>{
    let data = new XMLSerializer().serializeToString(elem);
    data = new Blob([data], { type: 'image/svg+xml;charset=utf-8' });
    let img = new Image();
    img.onload = ()=>{
      resolve(img);
      URL.revokeObjectURL(img.src);
    }
    img.src = URL.createObjectURL(data);
  });
}
async function compositeLayers(preview=true, transparency=true) {
  let w = window.projectdata.width;
  let ws = window.projectdata.width/(preview?2:1);
  let h = window.projectdata.height;
  let hs = window.projectdata.height/(preview?2:1);
  let offscreen = new OffscreenCanvas(ws, hs);
  const ctx = offscreen.getContext('2d');
  ctx.fillStyle = '#000000';
  ctx[transparency?'clearRect':'fillRect'](0, 0, ws, hs);

  let layers = window.projectdata.layers.toReversed();
  for (const layer of layers) {
    if (layer.hidden) continue;
    ctx.filter = layer.effects?.length?layer.effects.map(effect=>`${effect.type}(${effect.value}${AvailableEffects[effect.type][0]})`).join(' '):'';
    ctx.globalCompositeOperation = (layer.blendmode||'normal').replace('normal','source-over');
    if (layer.type==='draw') {
      ctx.drawImage(document.getElementById(layer.id), 0, 0, w, h, 0, 0, ws, hs);
    } else if (layer.type==='shapes') {
      ctx.drawImage((await svgToImg(document.getElementById(layer.id))), 0, 0, w, h, 0, 0, ws, hs);
    }
  }
  return offscreen;
}
window.compositeLayers = compositeLayers;

function floodfill(imageData, ix, iy, target, color, tol) {
  let visited = new Uint8Array(imageData.width*imageData.height);
  let stack = [[ix,iy]];

  while(stack.length) {
    let [x,y] = stack.pop();
    let i = x+imageData.width*y;
    if (visited[i]) continue;
    visited[i] = 1;
    if (!colorCompare(imageData.data,i*4,target,tol)) continue;
    imageData.data.set(color, i*4);
    if (y!==0) stack.push([x, y-1]);
    if (x!==imageData.width-1) stack.push([x+1, y]);
    if (y!==imageData.height-1) stack.push([x, y+1]);
    if (x!==0) stack.push([x-1, y]);
  }
}

function handleActiveCanvas(canvas) {
  let drag = false;
  let firstpos = [0,0];
  let ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  window.cursorDown = (evt)=>{
    if (evt.button!==0) return;
    ctx.globalCompositeOperation = 'source-over';
    if (tool==='fill') {
      let b = canvas.getBoundingClientRect();
      let imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      let x = Math.floor(globalXToLocal(evt.cx,b));
      let y = Math.floor(globalYToLocal(evt.cy,b));
      let target = imageData.data.slice((y*imageData.width+x)*4, (y*imageData.width+x+1)*4);
      let color = [parseInt(primary.dataset.value.slice(1,3),16),parseInt(primary.dataset.value.slice(3,5),16),parseInt(primary.dataset.value.slice(5,7),16),255];
      let alpha = parseInt(primary.dataset.value.slice(7,9),16);
      color[3] = Number.isNaN(alpha)?255:alpha;
      if (colorCompare(imageData.data,(y*imageData.width+x)*4,color,window.tooloptions.tolerance)) return;
      if (window.tooloptions.malpha) color = color.slice(0,3);
      floodfill(imageData, x, y, target, color, window.tooloptions.tolerance);
      ctx.putImageData(imageData, 0, 0);
      trysave();
    } else if (tool==='shapes') {
      drag = true;
      firstpos = [evt.cx,evt.cy];
    } else if (tool==='text') {
      let text = prompt('Text');
      if (!text||text.length<1) return;
      let b = canvas.getBoundingClientRect();
      ctx.fillStyle = primary.dataset.value;
      ctx.font = `${window.tooloptions.tsize}px "${window.tooloptions.tfont}"`;
      ctx.fillText(text, globalXToLocal(evt.cx,b), globalYToLocal(evt.cy,b));
      trysave();
    } else if (tool==='image') {
      document.getElementById('tool-image-up').click();
      document.getElementById('tool-image-up').onchange = (evt2)=>{
        let file = evt2.target.files[0];
        evt2.target.value = '';
        if (!file) return;
        putImage(file, evt);
      };
    }
  };
  window.cursorMove = (evt)=>{
    if (drag) return;
    let pointer = pointers.get(evt.pointerId);
    if (pointer.button===0) {
      if (!['pencil','eraser'].includes(tool)) return;
      if (window.tooloptions.step>distance(pointer, evt)) return;
      let b = canvas.getBoundingClientRect();
      ctx.globalCompositeOperation = tool==='eraser'?'destination-out':'source-over';
      ctx.strokeStyle = primary.dataset.value;
      let press = evt.pointerType==='mouse'?0.5:(Math.max(0,Math.min(1,evt.pressure))??0.5);
      ctx.lineWidth = window.tooloptions.size*(press*press+0.75);
      ctx.lineCap = document.getElementById('e-cap').value||'round';
      ctx.beginPath();
      ctx.moveTo(globalXToLocal(pointer.x,b), globalYToLocal(pointer.y,b));
      ctx.lineTo(globalXToLocal(evt.cx,b), globalYToLocal(evt.cy,b));
      ctx.stroke();
      trysave();
    }
  };
  window.cursorUp = (evt)=>{
    if (!drag) return;
    if (tool!=='shapes') return;
    drag = false;
    let b = canvas.getBoundingClientRect();
    let [x1, y1] = [globalXToLocal(firstpos[0],b), globalYToLocal(firstpos[1],b)];
    let [x2, y2] = [globalXToLocal(evt.cx,b), globalYToLocal(evt.cy,b)];
    let [x, y] = [Math.min(x1,x2), Math.min(y1,y2)];
    let [w, h] = [Math.abs(x2-x1), Math.abs(y2-y1)];
    if (w===0&&h===0) { w = 10; h = 10; }
    [w, h] = [Math.max(w,1), Math.max(h,1)];
    ctx.fillStyle = primary.dataset.value;
    ctx.lineWidth = 15;
    ctx.lineCap = 'round';
    ctx.strokeStyle = primary.dataset.value;
    switch(window.tooloptions.shape) {
      case 'square':
        ctx.fillRect(x, y, w, h);
        break;
      case 'circle':
        ctx.beginPath();
        ctx.ellipse(x+w/2, y+h/2, w/2, h/2, 0, 0, Math.PI*2);
        ctx.fill();
        break;
      case 'line':
        ctx.beginPath();
        ctx.moveTo(globalXToLocal(firstpos[0],b), globalYToLocal(firstpos[1],b));
        ctx.lineTo(globalXToLocal(evt.cx,b), globalYToLocal(evt.cy,b));
        ctx.stroke();
        break;
    }
    trysave();
  };
}
window.svgactive = null;
function manageSvgElement(elem, svg, set) {
  elem.setAttribute('fill', primary.dataset.value);
  elem.setAttribute('stroke', 'none');
  if (set.content) elem.textContent = set.content;
  if (set.attributes) set.attributes.forEach(attr=>elem.setAttribute(attr[0], attr[1]));
  svg.appendChild(elem);
}
function handleActiveSVG(svg) {
  let drag = false;
  let firstpos = [0,0];
  window.cursorDown = (evt)=>{
    if (tool==='shapes') {
      drag = true;
      firstpos = [evt.cx,evt.cy];
    } else if (tool==='select') {
      if (evt.target===svg) {
        primary.oninput = ()=>{};
        svg.querySelector('.select')?.classList?.remove?.('select');
        ExtraTool.innerText = '';
        window.svgactive = null;
        return;
      }
      if (evt.target.classList.contains('select')) {
        drag = true;
        firstpos = [evt.cx,evt.cy];
        return;
      }
      window.svgactive = evt.target;
      evt.target.parentElement.querySelector('.select')?.classList?.remove('select');
      evt.target.classList.add('select');
      primary.oninput = ()=>{
        evt.target.setAttribute((evt.target.tagName.toLowerCase()==='line')?'stroke':'fill', primary.dataset.value);
        trysave();
      };
      window.setColor(evt.target.getAttribute((evt.target.tagName.toLowerCase()==='line')?'stroke':'fill'));
      switch(evt.target.tagName.toLowerCase()) {
        case 'rect':
          ExtraTool.innerHTML = `<label>Roundness: <input type="number" value="${evt.target.getAttribute('rx')}" min="0" oninput="window.svgactive.setAttribute('rx',this.value);window.trysave()"></label>`;
          break;
        case 'line':
          ExtraTool.innerHTML = `<label>Width: <input type="number" value="${evt.target.getAttribute('stroke-width')}" min="1" oninput="window.svgactive.setAttribute('stroke-width',this.value);window.trysave()"></label>
<label>Cap: <select id="e-cap" onchange="window.svgactive.setAttribute('stroke-linecap',this.value);window.trysave()"><option>round</option><option>butt</option><option>square</option></select></label>`;
          ExtraTool.querySelector('select').value = evt.target.getAttribute('stroke-linecap');
          break;
        case 'text':
          ExtraTool.innerHTML = `<label>Size: <input type="number" value="${evt.target.getAttribute('font-size').replace('px','')}" min="1" oninput="window.svgactive.setAttribute('font-size',this.value+'px');window.trysave()"></label>`;
          break;
        default:
          ExtraTool.innerHTML = 'No options';
          break;
      }
    } else if (tool==='text') {
      let content = prompt('Text');
      if (!content||content.length<1) return;
      let bounds = svg.getBoundingClientRect();
      let text = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      manageSvgElement(text, svg, {
        content,
        attributes: [
          ['x', globalXToLocal(evt.cx, bounds)],
          ['y', globalYToLocal(evt.cy, bounds)],
          ['font-family', window.tooloptions.tfont],
          ['font-size', window.tooloptions.tsize+'px']/*,
          ['font-style', 'italic'],
          ['font-weight', '900']*/
        ]
      });
      trysave();
    } else if (tool==='image') {
      document.getElementById('tool-image-up').click();
      document.getElementById('tool-image-up').onchange = (evt2)=>{
        let file = evt2.target.files[0];
        evt2.target.value = '';
        if (!file) return;
        putImage(file, evt);
      };
    }
  };
  window.cursorMove = (evt)=>{
    if (!drag||tool!=='select'||!window.svgactive) return;
    let type = window.svgactive.tagName.toLowerCase();
    let xv = type==='ellipse'?'cx':(type==='line'?'x1':'x');
    let yv = type==='ellipse'?'cy':(type==='line'?'y1':'y');
    let bounds = svg.getBoundingClientRect();
    window.svgactive.setAttribute(xv, Number(window.svgactive.getAttribute(xv))+(globalXToLocal(evt.cx, bounds)-globalXToLocal(firstpos[0], bounds)));
    window.svgactive.setAttribute(yv, Number(window.svgactive.getAttribute(yv))+(globalYToLocal(evt.cy, bounds)-globalYToLocal(firstpos[1], bounds)));
    if (type==='line') {
      window.svgactive.setAttribute('x2', Number(window.svgactive.getAttribute('x2'))+(globalXToLocal(evt.cx, bounds)-globalXToLocal(firstpos[0], bounds)));
      window.svgactive.setAttribute('y2', Number(window.svgactive.getAttribute('y2'))+(globalYToLocal(evt.cy, bounds)-globalYToLocal(firstpos[1], bounds)));
    }
    firstpos = [evt.cx,evt.cy];
    trysave();
  };
  window.cursorUp = (evt)=>{
    if (!drag) return;
    drag = false;
    if (tool!=='shapes') return;
    let bounds = svg.getBoundingClientRect();
    let [x1, y1] = [globalXToLocal(firstpos[0], bounds), globalYToLocal(firstpos[1], bounds)];
    let [x2, y2] = [globalXToLocal(evt.cx, bounds), globalYToLocal(evt.cy, bounds)];
    let [x, y] = [Math.min(x1,x2), Math.min(y1,y2)];
    let [w, h] = [Math.abs(x2-x1), Math.abs(y2-y1)];
    if (w===0&&h===0) { w = 10; h = 10; }
    [w, h] = [Math.max(w,1), Math.max(h,1)];
    const shapeToElem = { square: 'rect', circle: 'ellipse', line: 'line' };
    let shape = document.createElementNS('http://www.w3.org/2000/svg', shapeToElem[window.tooloptions.shape]);
    switch(window.tooloptions.shape) {
      case 'square':
        manageSvgElement(shape, svg, {
          attributes: [
            ['x', x],
            ['y', y],
            ['width', w],
            ['height', h],
            ['rx', 0]
          ]
        });
        break;
      case 'circle':
        manageSvgElement(shape, svg, {
          attributes: [
            ['cx', x+Math.floor(w/2)],
            ['cy', y+Math.floor(h/2)],
            ['rx', Math.floor(w/2)],
            ['ry', Math.floor(h/2)]
          ]
        });
        break;
      case 'line':
        manageSvgElement(shape, svg, {
          attributes: [
            ['x1', x1],
            ['y1', y1],
            ['x2', x2],
            ['y2', y2],
            ['fill', 'none'],
            ['stroke', primary.dataset.value],
            ['stroke-width', 10],
            ['stroke-linecap', 'round']
          ]
        });
        break;
    }
    trysave();
  };
}

// Drawing images
function putImage(file, oevt) {
  const reader = new FileReader();
  reader.onload = function() {
    let layer = window.projectdata.layers.find(l=>l.id===selectedLayer);
    let layerelem = document.getElementById(layer.id);
    let b = layerelem.getBoundingClientRect();
    let x = globalXToLocal(oevt.cx,b)||0;
    let y = globalYToLocal(oevt.cy,b)||0;
    let img = new Image();
    img.onload = ()=>{
      if (layer.type==='draw') {
        layerelem.getContext('2d').drawImage(img, x, y);
      } else if (layer.type==='shapes') {
        let scale = (img.width>layerelem.width.baseVal.value||img.height>layerelem.height.baseVal.value)?Math.min(layerelem.width.baseVal.value/img.width,layerelem.height.baseVal.value/img.height):1;
        let image = document.createElementNS('http://www.w3.org/2000/svg', 'image');
        manageSvgElement(image, layerelem, {
          attributes: [
            ['x', x],
            ['y', y],
            ['width', Math.round(img.width*scale)],
            ['height', Math.round(img.height*scale)],
            ['href', reader.result]
          ]
        });
      }
      trysave();
    };
    img.src = reader.result;
  };
  reader.readAsDataURL(file);
}
FullArea.ondrop = (evt)=>{
  evt.preventDefault();
  let files = evt.dataTransfer.files;
  if (!files[0]) return;
  if (!files[0].type.startsWith('image/')) return;
  let b = FullArea.getBoundingClientRect();
  let pp = rotateAround(evt.clientX, evt.clientY, b.left+b.width/2, b.top+b.height/2, -rotate);
  evt.cx = pp.x;
  evt.cy = pp.y;
  putImage(files[0], evt);
};
FullArea.ondragover = (evt)=>evt.preventDefault();
FullArea.ondragleave = (evt)=>evt.preventDefault();
document.onpaste = (evt)=>{
  let items = Array.from(evt.clipboardData.items).filter(item=>item.type.startsWith('image/'));
  if (!items[0]) return;
  let b = FullArea.getBoundingClientRect();
  let pp = rotateAround(evt.clientX, evt.clientY, b.left+b.width/2, b.top+b.height/2, -rotate);
  evt.cx = pp.x;
  evt.cy = pp.y;
  putImage(items[0].getAsFile(), evt);
};

// User move & zoom
let x = 0;
let y = 0;
let zoom = 1;
let rotate = 0;
let hflip = false;
let vflip = false;
let woh = true;
let pointers = new Map();
let gestureData = { center: null, distance: null, angle: null };
const Cursor = document.getElementById('cursor');
let transform = (evt)=>{
  // Canvas
  TransformArea.style.transform = `translate${woh?'Y':'X'}(-50%) scale(${zoom}) translate(${x}px, ${y}px) rotate(${rotate}rad) ${hflip?'rotateY(180deg)':''} ${vflip?'rotateX(180deg)':''}`;
  // Cursor
  if (!evt||evt.pointerType==='touch') return;
  let b = TransformArea.getBoundingClientRect();
  let pp = rotateAround(evt.clientX, evt.clientY, b.left+b.width/2, b.top+b.height/2, -rotate);
  Cursor.style.left = ((pp.x-b.left)/zoom).toFixed(2)+'px';
  Cursor.style.top = ((pp.y-b.top)/zoom).toFixed(2)+'px';
  switch(tool) {
    case 'pencil':
    case 'eraser':
      Cursor.style.display = '';
      FullArea.style.cursor = '';
      Cursor.style.width = Cursor.style.height = Math.round((document.getElementById('e-size')?.value||10)*(TransformArea.offsetWidth/window.projectdata.width))+'px';
      Cursor.style.borderRadius = document.getElementById('e-cap').value==='round'?'100rem':'0px';
      break;
    case 'select':
    case 'fill':
    case 'image':
      Cursor.style.display = 'none';
      FullArea.style.cursor = 'crosshair';
      break;
    case 'shapes':
      Cursor.style.display = '';
      FullArea.style.cursor = '';
      Cursor.style.width = '15px';
      Cursor.style.height = '15px';
      Cursor.style.borderRadius = window.tooloptions.shape==='square'?'0px':'100rem';
      break;
    case 'text':
      Cursor.style.display = 'none';
      FullArea.style.cursor = 'text';
      break;
  }
};
function mzinter() {
  // Size
  let d = gcd(window.projectdata.width, window.projectdata.height);
  let aspect = [window.projectdata.width/d, window.projectdata.height/d];
  woh = window.projectdata.width>window.projectdata.height;
  TransformArea.style.aspectRatio = aspect.join(' / ');
  TransformArea.style[woh?'top':'left'] = '50%';
  TransformArea.style[woh?'height':'width'] = 'unset';
  TransformArea.style.transform = `translate${woh?'Y':'X'}(-50%)`;
  document.getElementById('preview').style.aspectRatio = aspect.join(' / ');
  document.getElementById('preview').style.height = 'unset';

  // Focus
  FullArea.onpointerdown = ()=>{
    if (['input','select','button'].includes(document.activeElement.tagName.toLowerCase())) document.activeElement.blur();
  };
  // Move
  FullArea.onpointermove = transform;
  // Scroll zoom
  FullArea.addEventListener('wheel', (evt)=>{
    if (evt.ctrlKey) evt.preventDefault();
  }, { passive: false });
  FullArea.addEventListener('wheel', (evt)=>{
    zoom += evt.deltaY/-(evt.shiftKey?500:(evt.altKey?2000:1000));
    zoom = Math.max(parseFloat(zoom.toFixed(5)), 0.1);
    transform(evt);
  }, { passive: true });
  // Keybinds
  document.onkeydown = (evt)=>{
    if (['input','select'].includes(document.activeElement.tagName.toLowerCase())) return;
    let amount = (evt.shiftKey?50:(evt.altKey?5:10));
    switch(evt.key) {
      // Save & Export
      case 's':
        if (!evt.ctrlKey) return;
        evt.preventDefault();
        trysave();
        break;
      case 'e':
        if (!evt.ctrlKey) return;
        evt.preventDefault();
        document.getElementById('export').showModal();
        break;
      // Move
      case 'ArrowUp':
        y += amount;
        break;
      case 'ArrowDown':
        y -= amount;
        break;
      case 'ArrowLeft':
        x += amount;
        break;
      case 'ArrowRight':
        x -= amount;
        break;
      // Zoom, Rotate, Flip
      case '+':
        if (!evt.ctrlKey) return;
        evt.preventDefault();
        zoom += (evt.shiftKey?0.2:(evt.altKey?0.05:0.1));
        zoom = Math.max(parseFloat(zoom.toFixed(5)), 0.1);
        break;
      case '-':
        if (!evt.ctrlKey) return;
        evt.preventDefault();
        zoom -= (evt.shiftKey?0.2:(evt.altKey?0.05:0.1));
        zoom = Math.max(parseFloat(zoom.toFixed(5)), 0.1);
        break;
      case '0':
        if (!evt.ctrlKey) return;
        x = 0;
        y = 0;
        zoom = 1;
        rotate = 0;
        hflip = false;
        vflip = false;
        break;
      case 'R':
        evt.preventDefault();
        rotate += Math.PI/(evt.altKey?4:2);
        break;
      case 'H':
        hflip = !hflip;
        break;
      case 'V':
        vflip = !vflip;
        break;
      // Del
      case 'Backspace':
      case 'Delete':
        if (document.querySelector('#transforms svg .select')) {
          document.querySelector('#transforms svg .select').remove();
          trysave();
        }
        break;
      default:
        return;
    }
    transform();
  };
  // Touch stuff
  TransformArea.onpointerdown = (evt)=>{
    evt.preventDefault();
    TransformArea.setPointerCapture(evt.pointerId);
    let b = TransformArea.getBoundingClientRect();
    let pp = rotateAround(evt.clientX, evt.clientY, b.left+b.width/2, b.top+b.height/2, -rotate);
    evt.cx = pp.x;
    evt.cy = pp.y;
    pointers.set(evt.pointerId, { x: evt.cx, y: evt.cy, button: evt.button });
    if (evt.button===1) {
      TransformArea.style.cursor = 'move';
    } else {
      window.cursorDown(evt);
    }
  };
  TransformArea.onpointermove = (evt, coal=true)=>{
    if (coal&&evt.getCoalescedEvents) {
      let events = evt.getCoalescedEvents();
      if (events) {
        events.forEach(event=>{TransformArea.onpointermove(event, false)});
        return;
      }
    }
    if (!pointers.has(evt.pointerId)) return;
    let b = TransformArea.getBoundingClientRect();
    let pp = rotateAround(evt.clientX, evt.clientY, b.left+b.width/2, b.top+b.height/2, -rotate);
    evt.cx = pp.x;
    evt.cy = pp.y;
    let pointer = pointers.get(evt.pointerId);
    if (pointers.size===2) {
      let [p1, p2] = [...pointers.values()];
      // Center
      let cent = { x: (p1.x+p2.x)/2, y: (p1.y+p2.y)/2 };
      if (gestureData.center&&distance(cent,gestureData.center)>1) {
        x += cent.x - gestureData.center.x;
        y += cent.y - gestureData.center.y;
      }
      gestureData.center = cent;
      // Distance
      let dist = distance(p1, p2);
      if (gestureData.distance&&Math.abs((dist/gestureData.distance)-1)>0.01) zoom *= dist/gestureData.distance;
      gestureData.distance = dist;
      // Angle
      let ang = angle(p1, p2);
      if (gestureData.angle) {
        let diff = ang-gestureData.angle;
        while (diff > Math.PI) diff -= 2 * Math.PI;
        while (diff < -Math.PI) diff += 2 * Math.PI;
        if (Math.abs(diff)>(Math.PI/720)) rotate += diff*0.75;
      }
      gestureData.angle = ang;
      transform(evt);
    } else if (pointer.button===1) {
      x += (evt.cx-pointer.x)/zoom;
      y += (evt.cy-pointer.y)/zoom;
      transform(evt);
    } else {
      window.cursorMove(evt);
    }
    pointer.x = evt.cx;
    pointer.y = evt.cy;
    pointers.set(evt.pointerId, pointer);
  };
  TransformArea.onpointerup = TransformArea.onpointercancel = (evt)=>{
    if (!pointers.has(evt.pointerId)) return;
    TransformArea.releasePointerCapture(evt.pointerId);
    let pointerb = pointers.get(evt.pointerId).button;
    pointers.delete(evt.pointerId);
    gestureData = { center: null, distance: null, angle: null };
    if (pointerb===1) {
      TransformArea.style.cursor = '';
    } else {
      let b = TransformArea.getBoundingClientRect();
      let pp = rotateAround(evt.clientX, evt.clientY, b.left+b.width/2, b.top+b.height/2, -rotate);
      evt.cx = pp.x;
      evt.cy = pp.y;
      window.cursorUp(evt);
    }
  };
}

// Projects
window.loadProject = (id)=>{
  HelloModal.close();
  let tx = db.transaction('projectdata', 'readwrite');
  let store = tx.objectStore('projectdata');
  let request = store.get(id);
  request.onsuccess = ()=>{
    window.projectdata = request.result;
    showLayers();
    mzinter();
    window.projectdata.layers.forEach(l=>{
      if (l.type==='draw') {
        TransformArea.insertAdjacentHTML('afterbegin', `<canvas id="${l.id}" width="${window.projectdata.width}" height="${window.projectdata.height}"${l.hidden?' style="opacity:0"':''}></canvas>`);
      } else if (l.type==='shapes') {
        TransformArea.insertAdjacentHTML('afterbegin', `<svg id="${l.id}" width="${window.projectdata.width}" height="${window.projectdata.height}" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${window.projectdata.width} ${window.projectdata.height}"${l.hidden?' style="opacity:0"':''}></svg>`);
      }
      if (l.data) {
        let surface = document.getElementById(l.id);
        if (l.type==='draw') {
          let img = new Image();
          img.onload = ()=>{
            surface.getContext('2d').drawImage(img, 0, 0);
          };
          img.src = l.data;
        } else if (l.type==='shapes') {
          surface.innerHTML = l.data;
        }
      }
    });
    if (window.projectdata.layers[0]) {
      selectedLayer = window.projectdata.layers[0].id;
      showLayers();
      window.selectLayer(window.projectdata.layers[0].id);
    }
    applyeffects();
    applyblends();
    trysave();
  };
};
window.deleteProject = (id)=>{
  let tx = db.transaction(['projects','projectdata'], 'readwrite');
  let pstore = tx.objectStore('projects');
  let dstore = tx.objectStore('projectdata');
  pstore.delete(id);
  dstore.delete(id);
  tx.oncomplete = ()=>{showProjects()};
};
function showProjects() {
  let readTx = window.db.transaction('projects', 'readonly');
  let readStore = readTx.objectStore('projects');
  let getReq = readStore.getAll();
  getReq.onsuccess = ()=>{
    document.querySelector('#hello div.list').innerHTML = getReq.result
      .map(pr=>`<div class="project">
  ${pr.thumbnail?`<span style="flex:1"></span><img src="${pr.thumbnail}"><span style="flex:1"></span>`:''}
  <span>${sanitizeHTML(pr.name)}</span>
  <span class="small">${pr.width}x${pr.height}</span>
  <span>
    <button onclick="window.loadProject(${pr.id})">Open</button>
    <button onclick="window.deleteProject(${pr.id})">Delete</button>
  </span>
</div>`)
      .join('')||'No projects';
  };
}

// Start
let dbRequest = indexedDB.open('data', 1);
dbRequest.onupgradeneeded = (evt)=>{
  let db = evt.target.result;
  if (!db.objectStoreNames.contains('projects')) db.createObjectStore('projects', { keyPath: 'id', autoIncrement: true });
  if (!db.objectStoreNames.contains('projectdata')) db.createObjectStore('projectdata', { keyPath: 'id', autoIncrement: false });
};
const HelloModal = document.getElementById('hello');
dbRequest.onsuccess = function(e) {
  let db = e.target.result;
  window.db = db;
  // General setup
  setActions();
  showColors();
  // Hello modal
  HelloModal.showModal();
  HelloModal.querySelector('button.new').onclick = ()=>{
    document.getElementById('newp').showModal();
    document.querySelector('#newp input.name').focus();
    document.querySelector('#newp input.name').select();
  };
  HelloModal.querySelector('button.img').onclick = ()=>{
    HelloModal.querySelector('input').click();
  };
  HelloModal.querySelector('input').onchange = (evt)=>{
    let file = evt.target.files[0];
    if (!file) return;
    // Other formats
    let decoder = window.decoders[file.name.split('.').slice(-1)[0]];
    if (decoder && decoder(file)) return;
    // Regular images
    const reader = new FileReader();
    reader.onload = function() {
      let img = new Image();
      img.onload = ()=>{
        let tx = db.transaction(['projects','projectdata'], 'readwrite');
        let pstore = tx.objectStore('projects');
        let dstore = tx.objectStore('projectdata');
        let pidreq = pstore.add({ name: file.name, width: img.width, height: img.height, thumbnail: reader.result });
        let pid;
        pidreq.onsuccess = (e) => {
          pid = e.target.result;
          dstore.add({
            id: pid,
            name: file.name,
            width: img.width,
            height: img.height,
            lastsave: Date.now(),
            layers: [{ id: 'base', type: 'draw', name: 'Base', hidden: false, data: reader.result }]
          });
        };
        tx.oncomplete = ()=>{window.loadProject(pid)};
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  }
  document.querySelector('#newp button.create').onclick = ()=>{
    let tx = db.transaction(['projects','projectdata'], 'readwrite');
    let pstore = tx.objectStore('projects');
    let dstore = tx.objectStore('projectdata');
    let name = document.querySelector('#newp input.name').value;
    let width = Math.max(Number(document.querySelector('#newp input.x').value)||1, 1);
    let height = Math.max(Number(document.querySelector('#newp input.y').value)||1, 1);
    let pidreq = pstore.add({ name, width, height, thumbnail: '' });
    let pid;
    pidreq.onsuccess = (e) => {
      pid = e.target.result;
      dstore.add({
        id: pid,
        name,
        width,
        height,
        lastsave: Date.now(),
        layers: [{ id: 'base', type: 'draw', name: 'Base', hidden: false }]
      });
    };
    tx.oncomplete = ()=>{
      document.getElementById('newp').close();
      window.loadProject(pid);
    };
  };
  showProjects();
};

if (isHWAOff()) document.getElementById('hwanotice').style.display = '';