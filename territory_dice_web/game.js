(() => {
  'use strict';

  const DEFAULT_SIZE = 16;
  const MIN_SIZE = 8;
  const MAX_SIZE = 30;
  const BOARD_PIXELS = 728;
  const AI_LEVELS = ['简单', '普通', '困难'];
  const PLAYER_NAMES = { 1: '甲方', 2: '乙方' };

  const COLORS = {
    red: '#B9473D', redD: '#7E2D29', redL: '#E8B3A7',
    blue: '#47747A', blueD: '#2D555A', blueL: '#AFCCCA',
    e1: '#F4E8CC', e2: '#E9D8B5', gold: '#B68A43', green: '#4D765C',
    grid: '#C7B895'
  };

  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => [...document.querySelectorAll(sel)];

  const screens = {
    cover: $('#coverScreen'),
    game: $('#gameScreen'),
    settlement: $('#settlementScreen')
  };

  const ui = {
    sizeInput: $('#sizeInput'),
    startBtn: $('#startBtn'),
    rulesBtn: $('#rulesBtn'),
    exitBtn: $('#exitBtn'),
    rulesModal: $('#rulesModal'),
    closeRulesBtn: $('#closeRulesBtn'),
    boardCanvas: $('#boardCanvas'),
    settlementCanvas: $('#settlementCanvas'),
    turnBadge: $('#turnBadge'),
    statusText: $('#statusText'),
    diceText: $('#diceText'),
    hintText: $('#hintText'),
    scoreText: $('#scoreText'),
    rollBtn: $('#rollBtn'),
    resignBtn: $('#resignBtn'),
    dimensionSelect: $('#dimensionSelect'),
    rotateBtn: $('#rotateBtn'),
    difficultyRow: $('#difficultyRow'),
    difficultySelect: $('#difficultySelect'),
    metaCard: $('#metaCard'),
    restartBtn: $('#restartBtn'),
    backBtn: $('#backBtn'),
    winnerBadge: $('#winnerBadge'),
    winnerTitle: $('#winnerTitle'),
    finishReason: $('#finishReason'),
    statsCard: $('#statsCard'),
    settlementMeta: $('#settlementMeta'),
    againBtn: $('#againBtn'),
    settlementBackBtn: $('#settlementBackBtn'),
    settlementExitBtn: $('#settlementExitBtn'),
    toast: $('#toast')
  };

  class ButtonSound {
    constructor() {
      this.ctx = null;
    }

    play() {
      try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;
        this.ctx ||= new AudioCtx();
        if (this.ctx.state === 'suspended') this.ctx.resume();

        const now = this.ctx.currentTime;
        const master = this.ctx.createGain();
        master.gain.setValueAtTime(0.0001, now);
        master.gain.exponentialRampToValueAtTime(0.26, now + 0.001);
        master.gain.exponentialRampToValueAtTime(0.0001, now + 0.115);
        master.connect(this.ctx.destination);

        [[650, .68], [1120, .34], [1480, .16]].forEach(([freq, gain]) => {
          const osc = this.ctx.createOscillator();
          const amp = this.ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(freq, now);
          amp.gain.setValueAtTime(gain, now);
          amp.gain.exponentialRampToValueAtTime(0.0001, now + 0.1);
          osc.connect(amp).connect(master);
          osc.start(now);
          osc.stop(now + 0.12);
        });
      } catch (_) {
        // 浏览器禁用音频时静默降级。
      }
    }
  }

  const sound = new ButtonSound();
  let toastTimer = null;

  function showToast(message) {
    clearTimeout(toastTimer);
    ui.toast.textContent = message;
    ui.toast.classList.add('show');
    toastTimer = setTimeout(() => ui.toast.classList.remove('show'), 1700);
  }

  function switchScreen(name) {
    Object.entries(screens).forEach(([key, el]) => el.classList.toggle('active', key === name));
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  function choiceGroup(selector, attr, onChange) {
    const buttons = $$(selector);
    buttons.forEach(btn => {
      btn.addEventListener('click', () => {
        if (btn.disabled) return;
        sound.play();
        buttons.forEach(x => x.classList.remove('selected'));
        btn.classList.add('selected');
        onChange?.(btn.dataset[attr]);
      });
    });
  }

  let appConfig = { mode: 'PVE', level: '普通', size: DEFAULT_SIZE };
  let game = null;
  let lastResult = null;

  choiceGroup('[data-mode]', 'mode', mode => {
    appConfig.mode = mode;
    const disable = mode !== 'PVE';
    $$('#levelButtons .choice-btn').forEach(btn => btn.disabled = disable);
  });
  choiceGroup('[data-level]', 'level', level => appConfig.level = level);

  function openRules() {
    sound.play();
    ui.rulesModal.classList.add('open');
    ui.rulesModal.setAttribute('aria-hidden', 'false');
  }
  function closeRules() {
    sound.play();
    ui.rulesModal.classList.remove('open');
    ui.rulesModal.setAttribute('aria-hidden', 'true');
  }

  ui.rulesBtn.addEventListener('click', openRules);
  ui.closeRulesBtn.addEventListener('click', closeRules);
  ui.rulesModal.addEventListener('click', e => { if (e.target === ui.rulesModal) closeRules(); });

  function startFromCover() {
    sound.play();
    const size = Number.parseInt(ui.sizeInput.value, 10);
    if (!Number.isInteger(size) || size < MIN_SIZE || size > MAX_SIZE) {
      showToast(`棋盘边长必须为 ${MIN_SIZE}～${MAX_SIZE} 的整数。`);
      ui.sizeInput.focus();
      return;
    }
    const selectedMode = $('[data-mode].selected')?.dataset.mode || 'PVE';
    const selectedLevel = $('[data-level].selected')?.dataset.level || '普通';
    appConfig = { mode: selectedMode, level: selectedLevel, size };
    startGame(appConfig.mode, appConfig.level, appConfig.size);
  }

  ui.startBtn.addEventListener('click', startFromCover);
  ui.exitBtn.addEventListener('click', () => {
    sound.play();
    showToast('网页版无法直接关闭浏览器标签页，可直接关闭当前页面。');
  });

  function makeBoard(size) {
    return Array.from({ length: size }, () => Array(size).fill(0));
  }

  class Placement {
    constructor(row, col, width, height) {
      this.row = row;
      this.col = col;
      this.width = width;
      this.height = height;
    }
  }

  class Game {
    constructor(mode, level, size) {
      this.mode = mode;
      this.level = level;
      this.size = size;
      this.board = makeBoard(size);
      this.board[size - 1][0] = 1;
      this.board[0][size - 1] = 2;
      this.player = 1;
      this.turn = 1;
      this.dice = null;
      this.allowed = [];
      this.legal = new Map();
      this.hover = null;
      this.over = false;
      this.aiTimer = null;
      this.aiTarget = null;
      this.canvas = ui.boardCanvas;
      this.ctx = this.canvas.getContext('2d');
      this.cell = BOARD_PIXELS / size;

      this.canvas.width = BOARD_PIXELS;
      this.canvas.height = BOARD_PIXELS;
      this.bindCanvas();
      this.refreshMeta();
      ui.difficultySelect.value = level;
      ui.difficultyRow.style.display = mode === 'PVE' ? 'flex' : 'none';
      ui.dimensionSelect.innerHTML = '';
      ui.rotateBtn.disabled = true;
      ui.rollBtn.disabled = false;
      ui.resignBtn.disabled = false;
      this.setStatus('甲方先手，请掷骰子。');
      ui.diceText.textContent = '尚未掷骰子';
      ui.hintText.textContent = mode === 'PVE'
        ? '人机模式：玩家为甲方，电脑为乙方。'
        : '双人模式：甲、乙双方均由玩家操作。';
      this.updateScore();
      this.draw();
    }

    destroy() {
      this.cancelAI();
      this.canvas.onmousemove = null;
      this.canvas.onmouseleave = null;
      this.canvas.onclick = null;
    }

    bindCanvas() {
      this.canvas.onmousemove = e => this.motion(e);
      this.canvas.onmouseleave = () => this.leave();
      this.canvas.onclick = e => this.click(e);
    }

    name(player) {
      if (this.mode === 'PVE') return player === 1 ? '玩家（甲）' : '电脑（乙）';
      return PLAYER_NAMES[player];
    }

    setStatus(text) {
      ui.statusText.textContent = `第 ${this.turn} 回合｜${text}`;
      ui.turnBadge.textContent = `${PLAYER_NAMES[this.player]}回合`;
      ui.turnBadge.className = `turn-badge ${this.player === 1 ? 'red' : 'blue'}`;
    }

    counts() {
      let a = 0, b = 0;
      for (const row of this.board) {
        for (const cell of row) {
          if (cell === 1) a++;
          else if (cell === 2) b++;
        }
      }
      return [a, b];
    }

    updateScore() {
      const [a, b] = this.counts();
      ui.scoreText.textContent = `甲方：${a} 格    乙方：${b} 格    空白：${this.size * this.size - a - b} 格`;
    }

    refreshMeta() {
      ui.metaCard.innerHTML = `模式：${this.mode === 'PVE' ? 'PVE 人机' : 'PVP 双人'}<br>` +
        `难度：${this.mode === 'PVE' ? this.level : '不适用'}<br>` +
        `棋盘：${this.size}×${this.size}`;
    }

    *neighbors(row, col) {
      for (const [dr, dc] of [[-1,0],[1,0],[0,-1],[0,1]]) {
        const nr = row + dr, nc = col + dc;
        if (nr >= 0 && nr < this.size && nc >= 0 && nc < this.size) yield [nr, nc];
      }
    }

    legalPlacement(p, player) {
      const cells = new Set();
      for (let row = p.row; row < p.row + p.height; row++) {
        for (let col = p.col; col < p.col + p.width; col++) {
          if (this.board[row][col] !== 0) return false;
          cells.add(`${row},${col}`);
        }
      }
      for (const key of cells) {
        const [row, col] = key.split(',').map(Number);
        for (const [nr, nc] of this.neighbors(row, col)) {
          if (!cells.has(`${nr},${nc}`) && this.board[nr][nc] === player) return true;
        }
      }
      return false;
    }

    collect(dimensions, player = this.player) {
      const out = new Map();
      for (const [width, height] of dimensions) {
        const placements = [];
        for (let row = 0; row <= this.size - height; row++) {
          for (let col = 0; col <= this.size - width; col++) {
            const p = new Placement(row, col, width, height);
            if (this.legalPlacement(p, player)) placements.push(p);
          }
        }
        out.set(this.key(width, height), placements);
      }
      return out;
    }

    shrinkDimensions(first, second) {
      const seen = new Set();
      const dims = [];
      const add = (w, h) => {
        const key = this.key(w, h);
        if (!seen.has(key)) { seen.add(key); dims.push([w, h]); }
      };
      for (let w = 1; w <= first; w++) {
        for (let h = 1; h <= second; h++) {
          add(w, h); add(h, w);
        }
      }
      return dims.sort((a,b) => {
        const area = b[0]*b[1] - a[0]*a[1];
        if (area) return area;
        const max = Math.max(...b) - Math.max(...a);
        if (max) return max;
        const min = Math.min(...b) - Math.min(...a);
        if (min) return min;
        return this.key(...a).localeCompare(this.key(...b));
      });
    }

    draw() {
      const ctx = this.ctx;
      ctx.clearRect(0, 0, BOARD_PIXELS, BOARD_PIXELS);
      const cell = this.cell;

      for (let row = 0; row < this.size; row++) {
        for (let col = 0; col < this.size; col++) {
          const owner = this.board[row][col];
          ctx.fillStyle = owner === 1 ? COLORS.red : owner === 2 ? COLORS.blue : ((row + col) % 2 === 0 ? COLORS.e1 : COLORS.e2);
          ctx.fillRect(col * cell, row * cell, cell, cell);
          if (cell >= 8) {
            ctx.strokeStyle = COLORS.grid;
            ctx.lineWidth = 1;
            ctx.strokeRect(col * cell, row * cell, cell, cell);
          }
        }
      }

      this.marker(this.size - 1, 0, 1);
      this.marker(0, this.size - 1, 2);

      if (this.hover) {
        const p = this.hover;
        ctx.fillStyle = this.player === 1 ? COLORS.redL : COLORS.blueL;
        for (let row = p.row; row < p.row + p.height; row++) {
          for (let col = p.col; col < p.col + p.width; col++) {
            ctx.fillRect(col * cell, row * cell, cell, cell);
            ctx.strokeStyle = COLORS.grid;
            ctx.strokeRect(col * cell, row * cell, cell, cell);
          }
        }
        ctx.strokeStyle = COLORS.gold;
        ctx.lineWidth = 5;
        ctx.strokeRect(p.col * cell + 2, p.row * cell + 2, p.width * cell - 4, p.height * cell - 4);
      }

      const dims = this.selectedDims();
      if (this.dice && dims && !this.over) {
        const radius = Math.max(3, Math.min(8, cell * 0.26));
        for (const p of this.legal.get(this.key(...dims)) || []) {
          const x = p.col * cell + cell / 2;
          const y = p.row * cell + cell / 2;
          ctx.beginPath();
          ctx.arc(x, y, radius, 0, Math.PI * 2);
          ctx.fillStyle = COLORS.green;
          ctx.fill();
          ctx.strokeStyle = '#fff';
          ctx.lineWidth = 2;
          ctx.stroke();
        }
      }
    }

    marker(row, col, player) {
      const ctx = this.ctx;
      const x = col * this.cell + this.cell / 2;
      const y = row * this.cell + this.cell / 2;
      const radius = Math.max(5, Math.min(13, this.cell * 0.38));
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fillStyle = player === 1 ? COLORS.redD : COLORS.blueD;
      ctx.fill();
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `700 ${Math.max(8, Math.min(13, this.cell * .30))}px "Microsoft YaHei UI", sans-serif`;
      ctx.fillText(player === 1 ? '甲' : '乙', x, y + .5);
    }

    roll() {
      if (!this.over && !this.dice && !this.aiTurn()) {
        sound.play();
        this.prepareRoll(this.d6(), this.d6());
      }
    }

    prepareRoll(first, second) {
      this.dice = [first, second];
      ui.diceText.textContent = `${this.name(this.player)}掷出：${first} 和 ${second}`;

      const full = this.uniqueDims([[first, second], [second, first]]).sort((a,b) => a[0]-b[0] || a[1]-b[1]);
      let legal = this.collect(full);
      if ([...legal.values()].some(arr => arr.length)) {
        this.allowed = full.filter(d => (legal.get(this.key(...d)) || []).length);
        this.legal = new Map(this.allowed.map(d => [this.key(...d), legal.get(this.key(...d))]));
        ui.hintText.textContent = '原始尺寸有合法位置，本回合不能缩小。';
      } else {
        const shrunk = this.shrinkDimensions(first, second);
        legal = this.collect(shrunk);
        this.allowed = shrunk.filter(d => (legal.get(this.key(...d)) || []).length);
        this.legal = new Map(this.allowed.map(d => [this.key(...d), legal.get(this.key(...d))]));
        ui.hintText.textContent = '原始尺寸无处可放，允许缩小点数。';
      }

      if (!this.allowed.length) {
        this.blocked(this.player);
        return;
      }

      ui.dimensionSelect.innerHTML = this.allowed.map(d => `<option value="${this.key(...d)}">${this.formatDimension(d)}</option>`).join('');
      ui.rollBtn.disabled = true;
      this.updateRotate();
      this.setStatus('请选择尺寸并点击绿色圆点。');
      this.draw();
    }

    dimensionChanged() {
      this.hover = null;
      this.updateRotate();
      this.draw();
    }

    updateRotate() {
      const dims = this.selectedDims();
      if (!dims || !this.dice) { ui.rotateBtn.disabled = true; return; }
      const [w,h] = dims;
      const rotated = this.key(h,w);
      ui.rotateBtn.disabled = (w === h || !this.legal.has(rotated));
    }

    rotate() {
      const dims = this.selectedDims();
      if (!dims) return;
      const [w,h] = dims;
      const key = this.key(h,w);
      if (w !== h && this.legal.has(key)) {
        ui.dimensionSelect.value = key;
        this.hover = null;
        this.updateRotate();
        this.draw();
      }
    }

    rotateFromKey() {
      if (!ui.rotateBtn.disabled) {
        sound.play();
        this.rotate();
      }
    }

    dotAt(mouseX, mouseY) {
      const dims = this.selectedDims();
      if (!dims || !this.dice || this.over) return null;
      const radius = Math.max(5, Math.min(10, this.cell * 0.34));
      for (const p of this.legal.get(this.key(...dims)) || []) {
        const x = p.col * this.cell + this.cell / 2;
        const y = p.row * this.cell + this.cell / 2;
        if ((mouseX-x)**2 + (mouseY-y)**2 <= radius**2) return p;
      }
      return null;
    }

    eventPoint(e) {
      const rect = this.canvas.getBoundingClientRect();
      return {
        x: (e.clientX - rect.left) * (this.canvas.width / rect.width),
        y: (e.clientY - rect.top) * (this.canvas.height / rect.height)
      };
    }

    motion(e) {
      const pt = this.eventPoint(e);
      const p = this.dotAt(pt.x, pt.y);
      const old = this.hover;
      if (!this.samePlacement(old, p)) {
        this.hover = p;
        this.canvas.style.cursor = p ? 'pointer' : 'default';
        this.draw();
      }
    }

    leave() {
      if (this.hover) {
        this.hover = null;
        this.canvas.style.cursor = 'default';
        this.draw();
      }
    }

    click(e) {
      if (this.over || !this.dice || this.aiTurn()) return;
      const pt = this.eventPoint(e);
      const p = this.dotAt(pt.x, pt.y);
      if (!p) { showToast('请点击绿色圆点。'); return; }
      sound.play();
      this.commit(p);
    }

    commit(p) {
      for (let row = p.row; row < p.row + p.height; row++) {
        for (let col = p.col; col < p.col + p.width; col++) this.board[row][col] = this.player;
      }
      this.hover = null;
      this.aiTarget = null;
      this.updateScore();
      this.draw();

      const nextPlayer = this.player === 1 ? 2 : 1;
      if (!this.hasCell(nextPlayer)) this.blocked(nextPlayer);
      else this.nextTurn();
    }

    hasCell(player) {
      for (let row = 0; row < this.size; row++) {
        for (let col = 0; col < this.size; col++) {
          if (this.board[row][col] !== 0) continue;
          for (const [nr,nc] of this.neighbors(row,col)) {
            if (this.board[nr][nc] === player) return true;
          }
        }
      }
      return false;
    }

    nextTurn() {
      this.player = this.player === 1 ? 2 : 1;
      this.turn++;
      this.dice = null;
      this.allowed = [];
      this.legal = new Map();
      this.hover = null;
      ui.dimensionSelect.innerHTML = '';
      ui.rotateBtn.disabled = true;
      ui.diceText.textContent = '尚未掷骰子';
      ui.rollBtn.disabled = false;
      ui.resignBtn.disabled = false;
      this.setStatus(`轮到${this.name(this.player)}。`);
      this.draw();
      if (this.aiTurn()) this.startAI();
    }

    aiTurn() { return this.mode === 'PVE' && this.player === 2; }
    cancelAI() { if (this.aiTimer) { clearTimeout(this.aiTimer); this.aiTimer = null; } }
    later(fn, delay) { this.cancelAI(); this.aiTimer = setTimeout(() => { this.aiTimer = null; fn(); }, delay); }

    startAI() {
      if (this.over) return;
      ui.rollBtn.disabled = true;
      ui.resignBtn.disabled = true;
      ui.hintText.textContent = `电脑（${this.level}）正在思考……`;
      this.later(() => this.aiRoll(), 420);
    }

    aiRoll() {
      this.prepareRoll(this.d6(), this.d6());
      if (!this.over) this.later(() => this.aiChoose(), 470);
    }

    normalScore(p) {
      const area = p.width * p.height;
      const center = (this.size - 1) / 2;
      const pr = p.row + (p.height - 1) / 2;
      const pc = p.col + (p.width - 1) / 2;
      const cells = new Set();
      for (let row = p.row; row < p.row + p.height; row++) {
        for (let col = p.col; col < p.col + p.width; col++) cells.add(`${row},${col}`);
      }
      const frontier = new Set();
      let touch = 0;
      for (const key of cells) {
        const [row,col] = key.split(',').map(Number);
        for (const [nr,nc] of this.neighbors(row,col)) {
          if (cells.has(`${nr},${nc}`)) continue;
          if (this.board[nr][nc] === 1) touch++;
          else if (this.board[nr][nc] === 0) frontier.add(`${nr},${nc}`);
        }
      }
      return area * 100000 + frontier.size * 1200 + touch * 800 - Math.trunc((Math.abs(pr-center)+Math.abs(pc-center))*100) + Math.random();
    }

    frontier(player) {
      const set = new Set();
      for (let row = 0; row < this.size; row++) {
        for (let col = 0; col < this.size; col++) {
          if (this.board[row][col] !== player) continue;
          for (const [nr,nc] of this.neighbors(row,col)) if (this.board[nr][nc] === 0) set.add(`${nr},${nc}`);
        }
      }
      return set.size;
    }

    distanceMap(player) {
      const INF = 1e9;
      const dist = Array.from({ length: this.size }, () => Array(this.size).fill(INF));
      const queue = [];
      let head = 0;
      const opponent = player === 2 ? 1 : 2;
      for (let row = 0; row < this.size; row++) {
        for (let col = 0; col < this.size; col++) {
          if (this.board[row][col] === player) { dist[row][col] = 0; queue.push([row,col]); }
        }
      }
      while (head < queue.length) {
        const [row,col] = queue[head++];
        for (const [nr,nc] of this.neighbors(row,col)) {
          if (this.board[nr][nc] === opponent) continue;
          const nd = dist[row][col] + 1;
          if (dist[nr][nc] > nd) { dist[nr][nc] = nd; queue.push([nr,nc]); }
        }
      }
      return dist;
    }

    potential() {
      const p = this.distanceMap(1);
      const a = this.distanceMap(2);
      let score = 0;
      for (let row = 0; row < this.size; row++) {
        for (let col = 0; col < this.size; col++) {
          if (this.board[row][col] !== 0) continue;
          score += a[row][col] < p[row][col] ? 1 : p[row][col] < a[row][col] ? -1 : 0;
        }
      }
      return score;
    }

    hardScore(p, base) {
      const changed = [];
      for (let row = p.row; row < p.row + p.height; row++) {
        for (let col = p.col; col < p.col + p.width; col++) {
          this.board[row][col] = 2;
          changed.push([row,col]);
        }
      }
      let score;
      try {
        score = base + (this.frontier(2)-this.frontier(1))*900 + this.potential()*350;
        if (!this.hasCell(1)) score += 1e12;
      } finally {
        for (const [row,col] of changed) this.board[row][col] = 0;
      }
      return score;
    }

    aiChoose() {
      const candidates = [];
      for (const dims of this.allowed) {
        for (const p of this.legal.get(this.key(...dims)) || []) candidates.push([dims,p]);
      }
      if (!candidates.length) { this.blocked(2); return; }

      let choice;
      if (this.level === '简单') {
        choice = candidates[Math.floor(Math.random()*candidates.length)];
      } else if (this.level === '困难') {
        const shortlist = candidates
          .map(([dims,p]) => [this.normalScore(p), dims, p])
          .sort((a,b) => b[0]-a[0])
          .slice(0, Math.min(30, candidates.length));
        let best = null;
        for (const [base,dims,p] of shortlist) {
          const s = this.hardScore(p, base);
          if (!best || s > best[0]) best = [s,dims,p];
        }
        choice = [best[1], best[2]];
      } else {
        let best = null;
        for (const [dims,p] of candidates) {
          const s = this.normalScore(p);
          if (!best || s > best[0]) best = [s,dims,p];
        }
        choice = [best[1], best[2]];
      }

      const [dims,p] = choice;
      ui.dimensionSelect.value = this.key(...dims);
      this.hover = p;
      this.aiTarget = p;
      ui.hintText.textContent = `电脑（${this.level}）选择 ${dims[0]}×${dims[1]}。`;
      this.draw();
      this.later(() => this.aiCommit(), 520);
    }

    aiCommit() {
      if (this.aiTarget && !this.over) this.commit(this.aiTarget);
    }

    changeLevel(level) {
      if (!AI_LEVELS.includes(level)) return;
      this.level = level;
      appConfig.level = level;
      this.refreshMeta();
      ui.hintText.textContent = `难度已切换为${level}，下次电脑回合生效。`;
    }

    resign() {
      if (this.over || this.aiTurn()) return;
      sound.play();
      const loser = this.player;
      const winner = loser === 1 ? 2 : 1;
      this.finish(winner, `${this.name(loser)}主动认输，${this.name(winner)}获胜。`);
    }

    blocked(player) {
      const [a,b] = this.counts();
      const winner = a > b ? 1 : b > a ? 2 : null;
      this.finish(winner, `${this.name(player)}已无任何可连接的新格子，立即结算。`);
    }

    finish(winner, reason) {
      if (this.over) return;
      this.over = true;
      this.cancelAI();
      const [a,b] = this.counts();
      const result = {
        board: this.board.map(row => row.slice()),
        size: this.size,
        mode: this.mode,
        level: this.level,
        a, b,
        empty: this.size*this.size-a-b,
        winner,
        reason
      };
      lastResult = result;
      showSettlement(result);
    }

    selectedDims() {
      const value = ui.dimensionSelect.value;
      if (!value) return null;
      return value.split('x').map(Number);
    }

    key(w,h) { return `${w}x${h}`; }
    formatDimension([w,h]) { return `${w} × ${h}`; }
    d6() { return 1 + Math.floor(Math.random()*6); }
    uniqueDims(dims) {
      const seen = new Set();
      return dims.filter(([w,h]) => {
        const k = this.key(w,h);
        if (seen.has(k)) return false;
        seen.add(k); return true;
      });
    }
    samePlacement(a,b) {
      if (a === b) return true;
      if (!a || !b) return false;
      return a.row===b.row && a.col===b.col && a.width===b.width && a.height===b.height;
    }
  }

  function startGame(mode, level, size) {
    game?.destroy();
    game = new Game(mode, level, size);
    switchScreen('game');
  }

  function showSettlement(data) {
    switchScreen('settlement');
    const winnerText = data.winner == null ? '双方平局' : `${data.mode === 'PVE' ? (data.winner === 1 ? '玩家（甲）' : '电脑（乙）') : PLAYER_NAMES[data.winner]}获胜`;
    const badgeClass = data.winner === 1 ? 'red' : data.winner === 2 ? 'blue' : 'muted';
    ui.winnerBadge.className = `turn-badge ${badgeClass}`;
    ui.winnerBadge.textContent = winnerText;
    ui.winnerTitle.textContent = winnerText;
    ui.winnerTitle.style.color = data.winner === 1 ? COLORS.redD : data.winner === 2 ? COLORS.blueD : '#665F52';
    ui.finishReason.textContent = data.reason;

    const total = data.size * data.size;
    const name1 = data.mode === 'PVE' ? '玩家（甲）' : '甲方';
    const name2 = data.mode === 'PVE' ? '电脑（乙）' : '乙方';
    ui.statsCard.innerHTML = [
      [name1, data.a, 'stat-a'],
      [name2, data.b, 'stat-b'],
      ['剩余空格', data.empty, 'stat-empty']
    ].map(([label,value,cls]) => `<div class="stat-row"><span class="${cls}">${label}</span><span>${value} 格 · ${(100*value/total).toFixed(1)}%</span></div>`).join('');

    ui.settlementMeta.innerHTML = `游戏模式：${data.mode === 'PVE' ? 'PVE 人机' : 'PVP 双人'}<br>` +
      `游戏难度：${data.mode === 'PVE' ? data.level : '不适用'}<br>` +
      `棋盘尺寸：${data.size}×${data.size}<br>棋盘总格数：${total}<br><br>剩余空格不归属任何一方。`;

    drawStaticBoard(ui.settlementCanvas, data.board, data.size);
  }

  function drawStaticBoard(canvas, board, size) {
    const ctx = canvas.getContext('2d');
    canvas.width = BOARD_PIXELS;
    canvas.height = BOARD_PIXELS;
    const cell = BOARD_PIXELS / size;
    ctx.clearRect(0,0,BOARD_PIXELS,BOARD_PIXELS);
    for (let row=0; row<size; row++) {
      for (let col=0; col<size; col++) {
        const owner = board[row][col];
        ctx.fillStyle = owner === 1 ? COLORS.red : owner === 2 ? COLORS.blue : ((row+col)%2===0 ? COLORS.e1 : COLORS.e2);
        ctx.fillRect(col*cell,row*cell,cell,cell);
        if (cell >= 8) {
          ctx.strokeStyle = COLORS.grid;
          ctx.lineWidth = 1;
          ctx.strokeRect(col*cell,row*cell,cell,cell);
        }
      }
    }
  }

  ui.rollBtn.addEventListener('click', () => game?.roll());
  ui.resignBtn.addEventListener('click', () => game?.resign());
  ui.dimensionSelect.addEventListener('change', () => game?.dimensionChanged());
  ui.rotateBtn.addEventListener('click', () => { sound.play(); game?.rotate(); });
  ui.difficultySelect.addEventListener('change', () => { sound.play(); game?.changeLevel(ui.difficultySelect.value); });
  ui.restartBtn.addEventListener('click', () => {
    if (!game) return;
    sound.play();
    const { mode, level, size } = game;
    startGame(mode, level, size);
  });
  ui.backBtn.addEventListener('click', () => {
    if (!game) return;
    sound.play();
    appConfig = { mode: game.mode, level: game.level, size: game.size };
    game.destroy();
    syncCoverConfig();
    switchScreen('cover');
  });
  ui.againBtn.addEventListener('click', () => {
    sound.play();
    if (lastResult) startGame(lastResult.mode, lastResult.level, lastResult.size);
  });
  ui.settlementBackBtn.addEventListener('click', () => {
    sound.play();
    if (lastResult) appConfig = { mode: lastResult.mode, level: lastResult.level, size: lastResult.size };
    syncCoverConfig();
    switchScreen('cover');
  });
  ui.settlementExitBtn.addEventListener('click', () => {
    sound.play();
    showToast('网页版无法直接关闭浏览器标签页，可直接关闭当前页面。');
  });

  function syncCoverConfig() {
    ui.sizeInput.value = appConfig.size;
    $$('[data-mode]').forEach(btn => btn.classList.toggle('selected', btn.dataset.mode === appConfig.mode));
    $$('[data-level]').forEach(btn => {
      btn.classList.toggle('selected', btn.dataset.level === appConfig.level);
      btn.disabled = appConfig.mode !== 'PVE';
    });
  }

  document.addEventListener('keydown', e => {
    if (ui.rulesModal.classList.contains('open')) {
      if (e.key === 'Escape') closeRules();
      return;
    }
    if (screens.cover.classList.contains('active') && e.key === 'Enter') {
      e.preventDefault();
      startFromCover();
      return;
    }
    if (!screens.game.classList.contains('active') || !game) return;
    if (e.code === 'Space' || e.key === 'r' || e.key === 'R') {
      e.preventDefault();
      game.rotateFromKey();
    }
  });

  // 简单自检：确保缩小规则与原版示例一致。
  function selfTest() {
    const g = Object.create(Game.prototype);
    g.key = Game.prototype.key;
    const dims = Game.prototype.shrinkDimensions.call(g, 2, 4).map(d => `${d[0]}x${d[1]}`);
    console.assert(dims.includes('2x4') && dims.includes('4x2') && dims.includes('1x3'));
    console.assert(!dims.includes('1x5') && !dims.includes('3x3'));
  }
  selfTest();
  syncCoverConfig();
})();
