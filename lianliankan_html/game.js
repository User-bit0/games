(() => {
  'use strict';

  const DIFFICULTIES = {
    '简单': { rows: 6, cols: 8, types: 8, seconds: 300, hints: 6, shuffles: 5, tile: 84 },
    '普通': { rows: 8, cols: 10, types: 12, seconds: 360, hints: 4, shuffles: 3, tile: 72 },
    '困难': { rows: 10, cols: 12, types: 18, seconds: 330, hints: 3, shuffles: 2, tile: 62 }
  };

  const TILE_COLORS = [
    '#d8ecff','#ffe0dc','#dff4df','#fff0c9','#eadfff','#d9f4f0',
    '#ffdff0','#e6e6ff','#dff0ff','#f4e5d8','#d6f1ff','#f8dfd7',
    '#e1edd7','#dce9f8','#f4e1ef','#e8f3d6','#ffe8cc','#d9f1ee',
    '#ebe2d5','#e6ecff','#fff3d8','#e2e2e2','#d9ebd4','#f2dcff'
  ];

  const COLORS = {
    text: '#243447', muted: '#6f8094', accent: '#2f80ed', success: '#27ae60',
    warning: '#f2c94c', danger: '#eb5757', board: '#dce7f2', empty: '#e8f0f7'
  };

  const els = Object.fromEntries([
    'menuScreen','gameScreen','difficultyChoices','startBtn','highScoreLine','menuFullscreenBtn',
    'difficultyLabel','statusText','remainValue','timeValue','scoreValue','hintBtn','shuffleBtn',
    'pauseBtn','fullscreenBtn','restartBtn','backBtn','boardHolder','boardCanvas','pauseOverlay',
    'toast','resultModal','resultTitle','resultMessage','playAgainBtn','modalMenuBtn'
  ].map(id => [id, document.getElementById(id)]));

  const ctx = els.boardCanvas.getContext('2d');
  let difficulty = '普通';
  let rows = 0, cols = 0;
  let board = [];
  let selected = null;
  let remainingTiles = 0;
  let score = 0;
  let combo = 0;
  let lastMatchTime = 0;
  let timeLeft = 0;
  let hintsLeft = 0;
  let shufflesLeft = 0;
  let paused = false;
  let gameRunning = false;
  let inputLocked = false;
  let timerId = null;
  let toastId = null;
  let clearPathId = null;
  let hintId = null;
  let boardOriginX = 0, boardOriginY = 0, tileSize = 60;
  let activePath = null;
  let hintPair = null;
  let mismatchPair = null;
  let resizeRaf = 0;

  const HS_KEY = 'lianliankan_high_scores_v1';
  let highScores = loadHighScores();

  function loadHighScores() {
    const defaults = { '简单': 0, '普通': 0, '困难': 0 };
    try {
      const raw = localStorage.getItem(HS_KEY);
      if (!raw) return defaults;
      const data = JSON.parse(raw);
      for (const k of Object.keys(defaults)) defaults[k] = Number.isFinite(+data[k]) ? Math.max(0, Math.floor(+data[k])) : 0;
    } catch (_) {}
    return defaults;
  }

  function saveHighScores() {
    try { localStorage.setItem(HS_KEY, JSON.stringify(highScores)); } catch (_) {}
  }

  function updateHighScoreLine() {
    els.highScoreLine.textContent = Object.keys(DIFFICULTIES)
      .map(name => `${name}最高分：${highScores[name] || 0}`).join('　');
  }

  function renderDifficultyChoices() {
    els.difficultyChoices.innerHTML = '';
    for (const [name, cfg] of Object.entries(DIFFICULTIES)) {
      const b = document.createElement('button');
      b.className = `difficulty-option${name === difficulty ? ' selected' : ''}`;
      b.innerHTML = `<strong>${name}</strong><span>${cfg.rows}×${cfg.cols} · ${formatTime(cfg.seconds)}</span>`;
      b.addEventListener('click', () => {
        difficulty = name;
        renderDifficultyChoices();
      });
      els.difficultyChoices.appendChild(b);
    }
  }

  function switchScreen(name) {
    els.menuScreen.classList.toggle('active', name === 'menu');
    els.gameScreen.classList.toggle('active', name === 'game');
  }

  function makeBoard(types) {
    const total = rows * cols;
    const values = [];
    for (let i = 0; i < total / 2; i++) {
      const v = (i % types) + 1;
      values.push(v, v);
    }
    board = Array.from({ length: rows + 2 }, () => Array(cols + 2).fill(0));

    for (let attempt = 0; attempt < 120; attempt++) {
      shuffle(values);
      let idx = 0;
      for (let r = 1; r <= rows; r++) {
        for (let c = 1; c <= cols; c++) board[r][c] = values[idx++];
      }
      if (findAvailablePair()) break;
    }
    remainingTiles = total;
  }

  function startGame() {
    cancelAsync();
    const cfg = DIFFICULTIES[difficulty];
    rows = cfg.rows; cols = cfg.cols;
    timeLeft = cfg.seconds; hintsLeft = cfg.hints; shufflesLeft = cfg.shuffles;
    score = 0; combo = 0; lastMatchTime = 0;
    selected = null; paused = false; gameRunning = true; inputLocked = false;
    activePath = null; hintPair = null; mismatchPair = null;
    makeBoard(cfg.types);
    switchScreen('game');
    els.resultModal.classList.add('hidden');
    els.pauseOverlay.classList.add('hidden');
    els.pauseBtn.textContent = '暂停';
    els.difficultyLabel.textContent = `难度：${difficulty}`;
    setStatus('请选择两个相同图案');
    updateInfo();
    requestAnimationFrame(resizeCanvas);
    timerId = setInterval(timerTick, 1000);
  }

  function cancelAsync() {
    if (timerId) clearInterval(timerId);
    if (toastId) clearTimeout(toastId);
    if (clearPathId) clearTimeout(clearPathId);
    if (hintId) clearTimeout(hintId);
    timerId = toastId = clearPathId = hintId = null;
  }

  function timerTick() {
    if (!gameRunning || paused) return;
    timeLeft -= 1;
    if (timeLeft <= 0) {
      timeLeft = 0;
      updateInfo();
      finishGame(false);
      return;
    }
    updateInfo();
  }

  function updateInfo() {
    els.remainValue.textContent = String(remainingTiles);
    els.timeValue.textContent = formatTime(timeLeft);
    els.scoreValue.textContent = String(score);
    els.hintBtn.textContent = `提示 ×${hintsLeft}`;
    els.shuffleBtn.textContent = `洗牌 ×${shufflesLeft}`;
    els.hintBtn.disabled = hintsLeft <= 0 || !gameRunning;
    els.shuffleBtn.disabled = shufflesLeft <= 0 || !gameRunning;
  }

  function setStatus(text) { els.statusText.textContent = text; }
  function formatTime(sec) {
    sec = Math.max(0, Math.floor(sec));
    return `${String(Math.floor(sec / 60)).padStart(2,'0')}:${String(sec % 60).padStart(2,'0')}`;
  }

  function shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  function resizeCanvas() {
    const rect = els.boardHolder.getBoundingClientRect();
    const dpr = Math.max(1, Math.min(2, window.devicePixelRatio || 1));
    els.boardCanvas.width = Math.max(1, Math.floor(rect.width * dpr));
    els.boardCanvas.height = Math.max(1, Math.floor(rect.height * dpr));
    els.boardCanvas.style.width = `${rect.width}px`;
    els.boardCanvas.style.height = `${rect.height}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const edge = 4;
    const tileW = Math.floor(Math.max(1, rect.width - edge * 2) / (cols + 2 || 1));
    const tileH = Math.floor(Math.max(1, rect.height - edge * 2) / (rows + 2 || 1));
    tileSize = Math.max(1, Math.min(tileW, tileH));
    const bw = (cols + 2) * tileSize;
    const bh = (rows + 2) * tileSize;
    boardOriginX = Math.max(0, Math.floor((rect.width - bw) / 2));
    boardOriginY = Math.max(0, Math.floor((rect.height - bh) / 2));
    drawBoard();
  }

  function roundedRectPath(x, y, w, h, r) {
    r = Math.max(0, Math.min(r, w / 2, h / 2));
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function drawBoard() {
    const rect = els.boardCanvas.getBoundingClientRect();
    ctx.clearRect(0, 0, rect.width, rect.height);
    ctx.fillStyle = COLORS.board;
    ctx.fillRect(0, 0, rect.width, rect.height);
    if (!gameRunning || rows <= 0 || cols <= 0) return;

    for (let r = 1; r <= rows; r++) {
      for (let c = 1; c <= cols; c++) {
        const x = boardOriginX + c * tileSize;
        const y = boardOriginY + r * tileSize;
        ctx.fillStyle = COLORS.empty;
        ctx.strokeStyle = '#d3dee8';
        ctx.lineWidth = 1;
        ctx.fillRect(x + 2, y + 2, Math.max(0, tileSize - 4), Math.max(0, tileSize - 4));
        ctx.strokeRect(x + 2.5, y + 2.5, Math.max(0, tileSize - 5), Math.max(0, tileSize - 5));
        const value = board[r][c];
        if (value) drawTile(r, c, value);
      }
    }

    if (selected) drawSelection(selected, COLORS.accent, 4);
    if (hintPair) {
      drawSelection(hintPair[0], COLORS.warning, 5);
      drawSelection(hintPair[1], COLORS.warning, 5);
    }
    if (mismatchPair) {
      drawSelection(mismatchPair[0], COLORS.danger, 4);
      drawSelection(mismatchPair[1], COLORS.danger, 4);
    }
    if (activePath) drawPath(activePath);
  }

  function drawTile(r, c, value) {
    const pad = tileSize < 6 ? 0 : Math.max(1, Math.floor(tileSize / 10));
    const x1 = boardOriginX + c * tileSize + pad;
    const y1 = boardOriginY + r * tileSize + pad;
    const x2 = boardOriginX + (c + 1) * tileSize - pad;
    const y2 = boardOriginY + (r + 1) * tileSize - pad;
    const idx = (value - 1) % 24;
    const w = Math.max(1, x2 - x1), h = Math.max(1, y2 - y1);
    if (tileSize < 8) {
      ctx.fillStyle = TILE_COLORS[idx];
      ctx.fillRect(x1, y1, w, h);
      return;
    }

    const radius = Math.max(2, Math.floor(tileSize / 5));
    roundedRectPath(x1 + 2, y1 + 3, w, h, radius);
    ctx.fillStyle = '#b6c4d1'; ctx.fill();
    roundedRectPath(x1, y1, w, h, radius);
    ctx.fillStyle = TILE_COLORS[idx]; ctx.fill();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = Math.max(1, tileSize / 34); ctx.stroke();

    drawIcon(idx, (x1 + x2) / 2, (y1 + y2) / 2, Math.min(w, h) * 0.76, TILE_COLORS[idx]);
  }

  function drawSelection([r, c], color, width) {
    const pad = Math.max(1, Math.min(4, Math.floor(tileSize / 8)));
    const x = boardOriginX + c * tileSize + pad;
    const y = boardOriginY + r * tileSize + pad;
    ctx.save();
    ctx.strokeStyle = color; ctx.lineWidth = Math.max(2, width);
    ctx.strokeRect(x, y, tileSize - 2 * pad, tileSize - 2 * pad);
    ctx.restore();
  }

  function centerOf([r, c]) {
    return [boardOriginX + c * tileSize + tileSize / 2, boardOriginY + r * tileSize + tileSize / 2];
  }

  function drawPath(path) {
    if (!path || path.length < 2) return;
    ctx.save();
    ctx.strokeStyle = COLORS.success;
    ctx.fillStyle = '#fff';
    ctx.lineWidth = Math.max(2, Math.floor(tileSize / 12));
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.beginPath();
    path.forEach((p, i) => {
      const [x, y] = centerOf(p);
      i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    });
    ctx.stroke();
    const rad = Math.max(2, Math.floor(tileSize / 13));
    for (const p of path) {
      const [x, y] = centerOf(p);
      ctx.beginPath(); ctx.arc(x, y, rad, 0, Math.PI * 2);
      ctx.fillStyle = '#fff'; ctx.fill();
      ctx.strokeStyle = COLORS.success; ctx.lineWidth = 2; ctx.stroke();
    }
    ctx.restore();
  }

  function drawIcon(idx, cx, cy, size, tileBg) {
    const u = Math.max(0.04, size / 100);
    const lw = Math.max(1, size / 18);
    const line = (pts, color, width = lw) => {
      ctx.beginPath();
      pts.forEach((p, i) => i ? ctx.lineTo(cx + p[0] * u, cy + p[1] * u) : ctx.moveTo(cx + p[0] * u, cy + p[1] * u));
      ctx.strokeStyle = color; ctx.lineWidth = width; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.stroke();
    };
    const oval = (x1,y1,x2,y2,fill,stroke='',width=lw) => {
      ctx.beginPath();
      ctx.ellipse(cx + (x1+x2)*u/2, cy + (y1+y2)*u/2, Math.abs(x2-x1)*u/2, Math.abs(y2-y1)*u/2, 0, 0, Math.PI*2);
      if (fill) { ctx.fillStyle = fill; ctx.fill(); }
      if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = width; ctx.stroke(); }
    };
    const rect = (x1,y1,x2,y2,fill,stroke='',width=lw) => {
      ctx.fillStyle = fill; ctx.fillRect(cx+x1*u, cy+y1*u, (x2-x1)*u, (y2-y1)*u);
      if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = width; ctx.strokeRect(cx+x1*u, cy+y1*u, (x2-x1)*u, (y2-y1)*u); }
    };
    const poly = (pts, fill, stroke='', width=lw) => {
      ctx.beginPath();
      pts.forEach((p, i) => i ? ctx.lineTo(cx+p[0]*u, cy+p[1]*u) : ctx.moveTo(cx+p[0]*u, cy+p[1]*u));
      ctx.closePath(); if (fill) { ctx.fillStyle = fill; ctx.fill(); }
      if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = width; ctx.stroke(); }
    };

    ctx.save();
    switch (idx) {
      case 0: // 水
        poly([[0,-43],[-28,-3],[-25,24],[0,39],[25,24],[28,-3]], '#3b9be8', '#176aa8');
        oval(-12,-12,-3,-2,'#dff5ff'); break;
      case 1: // 火
        poly([[-5,-46],[14,-18],[25,-31],[34,1],[25,31],[0,43],[-28,29],[-35,2],[-18,-22]], '#ef5a3c', '#b93223');
        poly([[1,-14],[15,6],[9,27],[-6,31],[-15,14]], '#ffd34d'); break;
      case 2: // 木
        rect(-8,5,8,41,'#87552e','#5e351d');
        oval(-35,-35,8,10,'#4cab55','#287b35'); oval(-7,-41,34,7,'#65bd59','#287b35'); oval(-27,-16,29,22,'#57ad4e','#287b35'); break;
      case 3: // 金
        oval(-38,-38,38,38,'#f5bf31','#a86d05',lw+1); oval(-27,-27,27,27,'#ffd968','#c18a16'); rect(-10,-10,10,10,tileBg,'#b57a0b'); break;
      case 4: // 土
        oval(-39,4,39,40,'#9b6537','#684022'); line([[0,8],[0,-17]],'#3f7f38'); oval(-26,-27,-1,-7,'#67ad4d','#347333'); oval(1,-30,27,-8,'#74bc58','#347333'); break;
      case 5: { // 日
        const rays = [[[0,-45],[0,-34]],[[0,45],[0,34]],[[-45,0],[-34,0]],[[45,0],[34,0]],[[-32,-32],[-24,-24]],[[32,-32],[24,-24]],[[-32,32],[-24,24]],[[32,32],[24,24]]];
        rays.forEach(r => line(r,'#d98a00')); oval(-28,-28,28,28,'#ffc83d','#d98a00'); break;
      }
      case 6: oval(-32,-41,31,41,'#f2d56a','#9e7e2c'); oval(-4,-39,39,29,tileBg); break; // 月
      case 7: { // 星
        const pts=[]; for(let i=0;i<10;i++){const a=-Math.PI/2+i*Math.PI/5, rr=i%2===0?40:17; pts.push([Math.cos(a)*rr,Math.sin(a)*rr]);}
        poly(pts,'#f1c842','#9b7b10'); break;
      }
      case 8: // 云
        oval(-39,-8,-5,27,'#f7fbff','#6d91ad'); oval(-23,-31,16,24,'#f7fbff','#6d91ad'); oval(2,-17,39,27,'#f7fbff','#6d91ad'); rect(-29,5,29,28,'#f7fbff'); line([[-28,27],[28,27]],'#6d91ad'); break;
      case 9: // 风
        line([[-40,-22],[13,-22],[25,-29],[34,-21],[26,-12]],'#4f8b9d'); line([[-43,0],[31,0]],'#4f8b9d'); line([[-31,22],[10,22],[22,29],[34,21]],'#4f8b9d'); break;
      case 10: // 雨
        oval(-34,-31,1,5,'#8eb8cf','#4d7890'); oval(-8,-37,31,7,'#8eb8cf','#4d7890'); rect(-28,-13,26,8,'#8eb8cf'); [-23,0,23].forEach(dx=>line([[dx+4,15],[dx-3,36]],'#2d83c4')); break;
      case 11: // 雷
        oval(-34,-33,3,3,'#78879a','#45515e'); oval(-6,-39,33,5,'#78879a','#45515e'); rect(-27,-15,27,7,'#78879a'); poly([[2,4],[-12,25],[2,25],[-7,44],[24,16],[9,16]],'#ffd43b','#9f7a00'); break;
      case 12: // 山
        poly([[-44,35],[-18,-22],[4,35]],'#638c5d','#355c37'); poly([[-8,35],[21,-39],[45,35]],'#769d6a','#355c37'); poly([[9,-8],[21,-39],[32,-10],[24,-16],[18,-8]],'#f1f4ea'); break;
      case 13: // 海
        [['#2f8fd0',-21],['#54aee3',0],['#2378b7',21]].forEach(([col,y])=>line([[-42,y],[-28,y-8],[-14,y],[0,y+8],[14,y],[28,y-8],[42,y]],col)); break;
      case 14: // 花
        [[0,-25],[23,-7],[14,21],[-14,21],[-23,-7]].forEach(([dx,dy])=>oval(dx-14,dy-14,dx+14,dy+14,'#ed79a7','#a9426e')); oval(-13,-13,13,13,'#ffd456','#a9760b'); break;
      case 15: // 叶
        poly([[-35,24],[-25,-18],[9,-38],[35,-27],[30,8],[3,34]],'#67ae45','#38762f'); line([[-27,25],[24,-25]],'#2c6a2d'); line([[-4,1],[-16,-11]],'#2c6a2d',Math.max(1,lw-1)); line([[9,-12],[22,-5]],'#2c6a2d',Math.max(1,lw-1)); break;
      case 16: // 鸟
        line([[-40,5],[-17,-15],[0,2],[17,-15],[40,5]],'#6b4f3b',lw+1); oval(-7,-1,14,18,'#ad7b54','#6b4f3b'); poly([[12,4],[27,9],[12,13]],'#e5a22b','#8b5c12'); break;
      case 17: // 鱼
        oval(-33,-23,23,24,'#48b9b2','#1e7775'); poly([[20,0],[42,-25],[42,25]],'#42a69f','#1e7775'); oval(-21,-9,-13,-1,'#fff','#1e7775'); oval(-18,-7,-15,-4,'#25313a'); line([[-5,-20],[5,0],[-5,20]],'#267f7a'); break;
      case 18: // 竹
        [-12,12].forEach(dx=>{ line([[dx,38],[dx,-37]],'#4f993d',lw+2); [-18,5,27].forEach(y=>line([[dx-5,y],[dx+5,y]],'#2f6e2e',Math.max(1,lw-1))); });
        poly([[-12,-20],[-36,-34],[-28,-10]],'#6db34b','#36732f'); poly([[12,-3],[38,-18],[29,7]],'#74b957','#36732f'); poly([[-12,11],[-35,25],[-27,2]],'#6db34b','#36732f'); break;
      case 19: // 雪
        for(let k=0;k<3;k++){const a=k*Math.PI/3,dx=Math.cos(a)*40,dy=Math.sin(a)*40;line([[-dx,-dy],[dx,dy]],'#5486d6'); for(const sign of [-1,1]){const bx=sign*dx*.62,by=sign*dy*.62; for(const br of [-1,1]){const ba=a+br*Math.PI/4; line([[bx,by],[bx-sign*Math.cos(ba)*13,by-sign*Math.sin(ba)*13]],'#5486d6',Math.max(1,lw-1));}}} break;
      case 20: // 光
        [[[0,-47],[0,-38]],[[-40,-26],[-31,-21]],[[40,-26],[31,-21]],[[-47,8],[-37,8]],[[47,8],[37,8]]].forEach(r=>line(r,'#d9a20c')); oval(-28,-31,28,25,'#ffe37d','#ba8500'); line([[-10,5],[-10,21],[10,21],[10,5]],'#aa7800'); rect(-15,24,15,37,'#777f88','#3f474f'); line([[-12,31],[12,31]],'#dfe3e8'); break;
      case 21: // 石
        poly([[-39,24],[-28,-22],[-5,-38],[27,-26],[40,7],[24,35],[-15,39]],'#8b9299','#555c62'); line([[-19,-19],[-3,-27],[8,-17]],'#bfc5ca'); break;
      case 22: // 舟
        line([[-5,-38],[-5,11]],'#70523c'); poly([[-3,-34],[30,-5],[-3,-5]],'#f6f0dc','#805f44'); poly([[-38,10],[39,10],[24,34],[-24,34]],'#c87335','#7b3d1d'); line([[-31,40],[-12,34],[7,40],[29,34]],'#2f8fc5'); break;
      default: // 茶
        rect(-31,-11,22,29,'#f5faf7','#7b6647'); oval(14,-5,39,20,tileBg,'#7b6647'); oval(-31,-16,22,-5,'#9b6237','#684225'); line([[-18,-24],[-25,-34],[-17,-43]],'#798b87'); line([[1,-24],[-6,-34],[2,-43]],'#798b87'); line([[-35,36],[30,36]],'#7b6647'); break;
    }
    ctx.restore();
  }

  function boardPointFromEvent(event) {
    const rect = els.boardCanvas.getBoundingClientRect();
    const x = event.clientX - rect.left - boardOriginX;
    const y = event.clientY - rect.top - boardOriginY;
    if (x < 0 || y < 0) return null;
    const c = Math.floor(x / tileSize), r = Math.floor(y / tileSize);
    if (r < 1 || r > rows || c < 1 || c > cols) return null;
    return [r, c];
  }

  function onCanvasClick(event) {
    if (!gameRunning || paused || inputLocked) return;
    const p = boardPointFromEvent(event);
    if (!p) return;
    const [r,c] = p;
    if (!board[r][c]) return;

    if (!selected) {
      selected = p; setStatus('再选择一个相同图案'); drawBoard(); return;
    }
    if (selected[0] === r && selected[1] === c) {
      selected = null; setStatus('已取消选择'); drawBoard(); return;
    }

    const first = selected;
    selected = null;
    if (board[first[0]][first[1]] !== board[r][c]) {
      combo = 0; setStatus('图案不同，请重新选择'); flashMismatch(first, p); return;
    }
    const path = findPath(first, p);
    if (!path) {
      combo = 0; setStatus('连线路径超过两次转弯'); flashMismatch(first, p); return;
    }

    inputLocked = true;
    activePath = path;
    setStatus('消除成功！');
    drawBoard();
    clearPathId = setTimeout(() => finishMatch(first, p), 230);
  }

  function flashMismatch(a, b) {
    inputLocked = true; mismatchPair = [a,b]; drawBoard();
    setTimeout(() => { mismatchPair = null; inputLocked = false; drawBoard(); }, 220);
  }

  function finishMatch(a, b) {
    clearPathId = null;
    board[a[0]][a[1]] = 0; board[b[0]][b[1]] = 0;
    remainingTiles -= 2;
    const now = performance.now() / 1000;
    combo = now - lastMatchTime <= 2.8 ? combo + 1 : 1;
    lastMatchTime = now;
    const gained = 100 + Math.min(combo - 1, 10) * 20;
    score += gained;
    activePath = null; inputLocked = false;
    updateInfo(); drawBoard();

    if (remainingTiles === 0) { finishGame(true); return; }
    const pair = findAvailablePair();
    if (!pair) {
      setStatus('当前无解，正在自动洗牌……');
      setTimeout(() => shuffleBoard(false), 320);
    } else if (combo >= 2) setStatus(`连击 ×${combo}　+${gained} 分`);
    else setStatus(`+${gained} 分，继续寻找相同图案`);
  }

  function findPath(start, end) {
    if (!start || !end || (start[0] === end[0] && start[1] === end[1])) return null;
    if (!board[start[0]][start[1]] || board[start[0]][start[1]] !== board[end[0]][end[1]]) return null;
    const dirs = [[-1,0],[0,1],[1,0],[0,-1]];
    const maxR = rows + 1, maxC = cols + 1;
    const queue = [];
    let qh = 0;
    const best = new Map();
    const parent = new Map();
    const key = (r,c,d) => `${r},${c},${d}`;

    for (let d = 0; d < 4; d++) {
      const nr = start[0] + dirs[d][0], nc = start[1] + dirs[d][1];
      if (nr < 0 || nr > maxR || nc < 0 || nc > maxC) continue;
      if (!(nr === end[0] && nc === end[1]) && board[nr][nc] !== 0) continue;
      const k = key(nr,nc,d);
      best.set(k,0); parent.set(k,null);
      queue.push([nr,nc,d,0]);
    }

    let endState = null;
    while (qh < queue.length) {
      const [r,c,d,turns] = queue[qh++];
      if (r === end[0] && c === end[1]) { endState = [r,c,d]; break; }
      for (let nd = 0; nd < 4; nd++) {
        const nt = turns + (nd === d ? 0 : 1);
        if (nt > 2) continue;
        const nr = r + dirs[nd][0], nc = c + dirs[nd][1];
        if (nr < 0 || nr > maxR || nc < 0 || nc > maxC) continue;
        if (!(nr === end[0] && nc === end[1]) && board[nr][nc] !== 0) continue;
        const nk = key(nr,nc,nd);
        if ((best.get(nk) ?? 99) <= nt) continue;
        best.set(nk,nt); parent.set(nk,[r,c,d]); queue.push([nr,nc,nd,nt]);
      }
    }
    if (!endState) return null;

    const cells = [];
    let st = endState;
    while (st) {
      cells.push([st[0], st[1]]);
      st = parent.get(key(st[0],st[1],st[2]));
    }
    cells.push(start);
    cells.reverse();

    const compact = [cells[0]];
    for (let i = 1; i < cells.length - 1; i++) {
      const dr1 = cells[i][0] - cells[i-1][0], dc1 = cells[i][1] - cells[i-1][1];
      const dr2 = cells[i+1][0] - cells[i][0], dc2 = cells[i+1][1] - cells[i][1];
      if (dr1 !== dr2 || dc1 !== dc2) compact.push(cells[i]);
    }
    compact.push(cells[cells.length-1]);
    return compact;
  }

  function findAvailablePair() {
    const groups = new Map();
    for (let r=1;r<=rows;r++) for(let c=1;c<=cols;c++) {
      const v = board[r][c]; if (!v) continue;
      if (!groups.has(v)) groups.set(v, []);
      groups.get(v).push([r,c]);
    }
    const values = shuffle([...groups.keys()]);
    for (const v of values) {
      const pts = shuffle(groups.get(v).slice());
      for (let i=0;i<pts.length;i++) for(let j=i+1;j<pts.length;j++) {
        if (findPath(pts[i], pts[j])) return [pts[i], pts[j]];
      }
    }
    return null;
  }

  function useHint() {
    if (!gameRunning || paused || inputLocked || hintsLeft <= 0) return;
    const pair = findAvailablePair();
    if (!pair) { setStatus('当前无解，正在自动洗牌……'); shuffleBoard(false); return; }
    hintsLeft -= 1; selected = null; hintPair = pair; inputLocked = true;
    updateInfo(); setStatus('黄色边框标出了可消除的一组'); drawBoard();
    hintId = setTimeout(() => { hintPair = null; inputLocked = false; drawBoard(); }, 1050);
  }

  function shuffleBoard(manual) {
    if (!gameRunning || paused || inputLocked) return;
    if (manual) {
      if (shufflesLeft <= 0) { showToast('洗牌次数已用完', COLORS.danger); return; }
      shufflesLeft -= 1; score = Math.max(0, score - 50);
    }
    selected = null; combo = 0; inputLocked = true; hintPair = null; mismatchPair = null; activePath = null;

    const occupied = [], values = [];
    for (let r=1;r<=rows;r++) for(let c=1;c<=cols;c++) if (board[r][c]) { occupied.push([r,c]); values.push(board[r][c]); }
    let ok = false;
    for (let attempt=0; attempt<300; attempt++) {
      shuffle(values);
      occupied.forEach((p,i)=> board[p[0]][p[1]] = values[i]);
      if (findAvailablePair()) { ok = true; break; }
    }
    if (!ok && occupied.length >= 2) {
      const by = new Map();
      values.forEach((v,i)=>{ if(!by.has(v)) by.set(v,[]); by.get(v).push(i); });
      const entry = [...by.entries()].find(([,idxs])=>idxs.length>=2);
      if (entry) {
        const pairValue = entry[0];
        let firstIndex = values.findIndex(v=>v===pairValue);
        [values[0], values[firstIndex]] = [values[firstIndex], values[0]];
        let secondIndex = values.findIndex((v,i)=>i>0 && v===pairValue);
        [values[1], values[secondIndex]] = [values[secondIndex], values[1]];
        occupied.forEach((p,i)=> board[p[0]][p[1]] = values[i]);
      }
    }
    inputLocked = false; updateInfo(); drawBoard();
    if (manual) { setStatus('已洗牌，扣除 50 分'); showToast('洗牌完成  -50 分', '#8b6bb1'); }
    else { setStatus('无可消除组合，已自动洗牌'); showToast('已自动洗牌', COLORS.accent); }
  }

  function togglePause() {
    if (!gameRunning || inputLocked) return;
    paused = !paused;
    els.pauseBtn.textContent = paused ? '继续' : '暂停';
    els.pauseOverlay.classList.toggle('hidden', !paused);
    setStatus(paused ? '游戏已暂停' : '游戏继续');
  }

  function restartGame() {
    if (!gameRunning) return;
    if (window.confirm('确定重新开始当前难度吗？')) startGame();
  }

  function returnToMenu(force=false) {
    if (!force && gameRunning && !window.confirm('当前进度不会保留，确定返回吗？')) return;
    cancelAsync(); gameRunning = false; inputLocked = false; paused = false;
    els.resultModal.classList.add('hidden');
    switchScreen('menu');
    renderDifficultyChoices(); updateHighScoreLine(); updateFullscreenLabels();
  }

  function finishGame(won) {
    if (!gameRunning) return;
    gameRunning = false; inputLocked = true; cancelAsync(); updateInfo();
    let title, msg;
    if (won) {
      const bonus = timeLeft * 3;
      score += bonus;
      const old = highScores[difficulty] || 0;
      const record = score > old;
      if (record) { highScores[difficulty] = score; saveHighScores(); }
      updateInfo();
      title = '挑战成功';
      msg = `恭喜你消除了全部图案！\n\n难度：${difficulty}\n剩余时间：${formatTime(timeLeft)}\n时间奖励：${bonus} 分\n最终得分：${score}${record ? '\n\n新纪录！' : ''}`;
    } else {
      title = '挑战失败';
      msg = `时间到，本局结束。\n\n难度：${difficulty}\n本局得分：${score}\n剩余图案：${remainingTiles}`;
    }
    els.resultTitle.textContent = title;
    els.resultMessage.textContent = msg;
    els.resultModal.classList.remove('hidden');
    updateHighScoreLine();
  }

  function showToast(text, color) {
    if (toastId) clearTimeout(toastId);
    els.toast.textContent = text;
    els.toast.style.background = color;
    els.toast.classList.remove('hidden');
    toastId = setTimeout(() => els.toast.classList.add('hidden'), 1200);
  }

  async function toggleFullscreen() {
    try {
      if (!document.fullscreenElement) await document.documentElement.requestFullscreen();
      else await document.exitFullscreen();
    } catch (_) {}
    updateFullscreenLabels();
    setTimeout(() => { if (gameRunning) resizeCanvas(); }, 80);
  }

  function updateFullscreenLabels() {
    const text = document.fullscreenElement ? '退出全屏' : '全屏';
    els.menuFullscreenBtn.textContent = text;
    els.fullscreenBtn.textContent = text;
  }

  // Events
  els.startBtn.addEventListener('click', startGame);
  els.boardCanvas.addEventListener('click', onCanvasClick);
  els.hintBtn.addEventListener('click', useHint);
  els.shuffleBtn.addEventListener('click', () => shuffleBoard(true));
  els.pauseBtn.addEventListener('click', togglePause);
  els.restartBtn.addEventListener('click', restartGame);
  els.backBtn.addEventListener('click', () => returnToMenu(false));
  els.menuFullscreenBtn.addEventListener('click', toggleFullscreen);
  els.fullscreenBtn.addEventListener('click', toggleFullscreen);
  els.playAgainBtn.addEventListener('click', startGame);
  els.modalMenuBtn.addEventListener('click', () => returnToMenu(true));
  document.addEventListener('fullscreenchange', updateFullscreenLabels);
  window.addEventListener('resize', () => {
    cancelAnimationFrame(resizeRaf);
    resizeRaf = requestAnimationFrame(() => { if (gameRunning) resizeCanvas(); });
  });

  document.addEventListener('keydown', (e) => {
    const k = e.key.toLowerCase();
    if (e.key === 'F11') { e.preventDefault(); toggleFullscreen(); return; }
    if (e.key === 'Escape') {
      if (document.fullscreenElement) { document.exitFullscreen().catch(()=>{}); return; }
      if (els.resultModal.classList.contains('hidden') && els.gameScreen.classList.contains('active')) returnToMenu(false);
      return;
    }
    if (!gameRunning || !els.gameScreen.classList.contains('active')) return;
    if (k === 'h') useHint();
    else if (k === 's') shuffleBoard(true);
    else if (k === 'r') restartGame();
    else if (e.code === 'Space') { e.preventDefault(); togglePause(); }
  });

  renderDifficultyChoices();
  updateHighScoreLine();
  updateFullscreenLabels();
})();
