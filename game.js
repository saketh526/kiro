(() => {
  'use strict';

  // ===== Constants =====
  const TILE = 16;
  const COLS = 28;
  const ROWS = 31;
  const SPEED = 1.6;          // pixels per frame for Pac-Man
  const GHOST_SPEED = 1.4;    // pixels per frame for ghosts
  const FRIGHT_SPEED = 0.9;
  const FRIGHT_TIME = 6 * 60; // 6 seconds at 60fps
  const DOT_SCORE = 10;
  const PELLET_SCORE = 50;
  const GHOST_SCORE = 200;

  // ===== Maze layout =====
  // 1 = wall, 0 = dot, 2 = empty, 3 = power pellet, 4 = ghost door, 5 = tunnel (no dot)
  const MAZE_TEMPLATE = [
    "1111111111111111111111111111",
    "1000000000000110000000000001",
    "1011110111110110111110111101",
    "1311110111110110111110111131",
    "1011110111110110111110111101",
    "1000000000000000000000000001",
    "1011110110111111110110111101",
    "1011110110111111110110111101",
    "1000000110000110000110000001",
    "1111110111112112111110111111",
    "5555510111112112111110155555",
    "5555510112222222222110155555",
    "5555510112111441112110155555",
    "1111110112122222212110111111",
    "5555550002122222212000555555",
    "1111110112122222212110111111",
    "5555510112111111112110155555",
    "5555510112222222222110155555",
    "5555510112111111112110155555",
    "1111110112111111112110111111",
    "1000000000000110000000000001",
    "1011110111110110111110111101",
    "1011110111110110111110111101",
    "1300110000000000000000110031",
    "1110110110111111110110110111",
    "1110110110111111110110110111",
    "1000000110000110000110000001",
    "1011111111110110111111111101",
    "1011111111110110111111111101",
    "1000000000000000000000000001",
    "1111111111111111111111111111",
  ];

  // ===== State =====
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  const scoreEl = document.getElementById('score');
  const highEl = document.getElementById('high-score');
  const livesEl = document.getElementById('lives');
  const messageEl = document.getElementById('message');

  let maze = [];
  let dotsRemaining = 0;
  let score = 0;
  let highScore = parseInt(localStorage.getItem('pacman_high') || '0', 10);
  let lives = 3;
  let level = 1;
  let frightTimer = 0;
  let ghostMultiplier = 1;
  let gameState = 'ready'; // ready, playing, dying, won, gameover
  let stateTimer = 0;
  let frame = 0;

  highEl.textContent = highScore;

  // ===== Helpers =====
  const Dir = {
    NONE:  { x: 0, y: 0, name: 'none' },
    UP:    { x: 0, y: -1, name: 'up' },
    DOWN:  { x: 0, y: 1, name: 'down' },
    LEFT:  { x: -1, y: 0, name: 'left' },
    RIGHT: { x: 1, y: 0, name: 'right' },
  };

  function tileAt(col, row) {
    if (row < 0 || row >= ROWS) return 1;
    // tunnel wrap
    if (col < 0 || col >= COLS) return 2;
    return maze[row][col];
  }

  function isWall(col, row) {
    const t = tileAt(col, row);
    return t === 1 || t === 4; // ghost door is wall to pacman
  }

  function isWallForGhost(col, row, canUseDoor) {
    const t = tileAt(col, row);
    if (t === 1) return true;
    if (t === 4 && !canUseDoor) return true;
    return false;
  }

  function pixelToTile(px, py) {
    return { col: Math.floor(px / TILE), row: Math.floor(py / TILE) };
  }

  function tileCenter(col, row) {
    return { x: col * TILE + TILE / 2, y: row * TILE + TILE / 2 };
  }

  function resetMaze() {
    maze = MAZE_TEMPLATE.map(row => row.split('').map(c => parseInt(c, 10)));
    dotsRemaining = 0;
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        if (maze[r][c] === 0 || maze[r][c] === 3) dotsRemaining++;
      }
    }
  }

  // ===== Entities =====
  class Entity {
    constructor(col, row, color) {
      const c = tileCenter(col, row);
      this.x = c.x;
      this.y = c.y;
      this.startCol = col;
      this.startRow = row;
      this.dir = Dir.NONE;
      this.nextDir = Dir.NONE;
      this.color = color;
      this.speed = SPEED;
    }

    reset() {
      const c = tileCenter(this.startCol, this.startRow);
      this.x = c.x;
      this.y = c.y;
      this.dir = Dir.NONE;
      this.nextDir = Dir.NONE;
    }

    get tile() {
      return pixelToTile(this.x, this.y);
    }

    get atTileCenter() {
      return (this.x - TILE / 2) % TILE === 0 && (this.y - TILE / 2) % TILE === 0;
    }

    canMove(dir, blockerFn) {
      const t = this.tile;
      const nc = t.col + dir.x;
      const nr = t.row + dir.y;
      return !blockerFn(nc, nr);
    }

    moveBy(dx, dy) {
      this.x += dx;
      this.y += dy;
      // tunnel wrap
      if (this.x < -TILE / 2) this.x = COLS * TILE + TILE / 2;
      else if (this.x > COLS * TILE + TILE / 2) this.x = -TILE / 2;
    }
  }

  class PacMan extends Entity {
    constructor() {
      super(13, 23, '#ffcc00');
      this.x = 14 * TILE; // between 13 and 14
      this.startX = this.x;
      this.startY = this.y;
      this.mouthAngle = 0.2;
      this.mouthDir = 1;
      this.dying = 0;
    }

    reset() {
      this.x = this.startX;
      this.y = this.startY;
      this.dir = Dir.NONE;
      this.nextDir = Dir.NONE;
      this.dying = 0;
    }

    update() {
      if (this.dying > 0) {
        this.dying++;
        return;
      }

      // Try to apply nextDir if at center and not blocked
      if (this.nextDir !== Dir.NONE) {
        const onCol = Math.abs(this.x - (this.tile.col * TILE + TILE / 2)) < 1;
        const onRow = Math.abs(this.y - (this.tile.row * TILE + TILE / 2)) < 1;
        // For horizontal-vertical changes, must be aligned on the perpendicular axis
        if ((this.nextDir.x !== 0 && onRow) || (this.nextDir.y !== 0 && onCol)) {
          if (this.canMove(this.nextDir, isWall)) {
            this.dir = this.nextDir;
            this.nextDir = Dir.NONE;
            // snap to grid on the perpendicular axis
            if (this.dir.x !== 0) this.y = this.tile.row * TILE + TILE / 2;
            else this.x = this.tile.col * TILE + TILE / 2;
          }
        }
      }

      // Stop if next tile in current direction is a wall (and aligned)
      if (this.dir !== Dir.NONE) {
        const onCol = Math.abs(this.x - (this.tile.col * TILE + TILE / 2)) < 1;
        const onRow = Math.abs(this.y - (this.tile.row * TILE + TILE / 2)) < 1;
        if (((this.dir.x !== 0 && onCol) || (this.dir.y !== 0 && onRow)) && !this.canMove(this.dir, isWall)) {
          // snap and stop
          this.x = this.tile.col * TILE + TILE / 2;
          this.y = this.tile.row * TILE + TILE / 2;
          this.dir = Dir.NONE;
        }
      }

      this.moveBy(this.dir.x * this.speed, this.dir.y * this.speed);

      // Eat dots
      const t = this.tile;
      if (t.col >= 0 && t.col < COLS && t.row >= 0 && t.row < ROWS) {
        const cell = maze[t.row][t.col];
        if (cell === 0) {
          maze[t.row][t.col] = 2;
          dotsRemaining--;
          addScore(DOT_SCORE);
        } else if (cell === 3) {
          maze[t.row][t.col] = 2;
          dotsRemaining--;
          addScore(PELLET_SCORE);
          frightTimer = FRIGHT_TIME;
          ghostMultiplier = 1;
          ghosts.forEach(g => g.frighten());
        }
      }

      // Mouth animation
      if (this.dir !== Dir.NONE) {
        this.mouthAngle += 0.06 * this.mouthDir;
        if (this.mouthAngle > 0.5) this.mouthDir = -1;
        else if (this.mouthAngle < 0.05) this.mouthDir = 1;
      }
    }

    draw() {
      ctx.save();
      ctx.translate(this.x, this.y);
      let rot = 0;
      if (this.dir === Dir.LEFT) rot = Math.PI;
      else if (this.dir === Dir.UP) rot = -Math.PI / 2;
      else if (this.dir === Dir.DOWN) rot = Math.PI / 2;
      ctx.rotate(rot);

      if (this.dying > 0) {
        // shrinking death animation
        const t = Math.min(1, this.dying / 60);
        const open = 0.05 + t * Math.PI;
        ctx.fillStyle = this.color;
        ctx.beginPath();
        ctx.arc(0, 0, TILE * 0.8, open, Math.PI * 2 - open);
        ctx.lineTo(0, 0);
        ctx.fill();
      } else {
        const a = this.mouthAngle * Math.PI;
        ctx.fillStyle = this.color;
        ctx.beginPath();
        ctx.arc(0, 0, TILE * 0.8, a, Math.PI * 2 - a);
        ctx.lineTo(0, 0);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  class Ghost extends Entity {
    constructor(col, row, color, name, scatterTile) {
      super(col, row, color);
      this.name = name;
      this.speed = GHOST_SPEED;
      this.mode = 'scatter'; // scatter, chase, frightened, eaten
      this.scatterTile = scatterTile;
      this.releaseDelay = 0;
    }

    reset() {
      super.reset();
      this.mode = 'scatter';
    }

    frighten() {
      if (this.mode !== 'eaten') {
        this.mode = 'frightened';
        // reverse direction
        this.dir = { x: -this.dir.x, y: -this.dir.y, name: 'rev' };
      }
    }

    targetTile(pac) {
      if (this.mode === 'scatter') return this.scatterTile;
      if (this.mode === 'eaten') return { col: 13, row: 14 }; // ghost house
      // chase
      const pt = pac.tile;
      switch (this.name) {
        case 'blinky': return pt;
        case 'pinky': return { col: pt.col + pac.dir.x * 4, row: pt.row + pac.dir.y * 4 };
        case 'inky': {
          const ahead = { col: pt.col + pac.dir.x * 2, row: pt.row + pac.dir.y * 2 };
          const b = ghosts[0].tile;
          return { col: ahead.col + (ahead.col - b.col), row: ahead.row + (ahead.row - b.row) };
        }
        case 'clyde': {
          const dx = this.tile.col - pt.col;
          const dy = this.tile.row - pt.row;
          if (dx * dx + dy * dy > 64) return pt;
          return this.scatterTile;
        }
      }
      return pt;
    }

    update(pac) {
      // adjust speed
      if (this.mode === 'frightened') this.speed = FRIGHT_SPEED;
      else if (this.mode === 'eaten') this.speed = GHOST_SPEED * 1.8;
      else this.speed = GHOST_SPEED;

      // If eaten and reached ghost house, respawn
      if (this.mode === 'eaten') {
        const t = this.tile;
        if (t.col === 13 && t.row === 14) {
          this.mode = 'scatter';
        }
      }

      const onCol = Math.abs(this.x - (this.tile.col * TILE + TILE / 2)) < 1;
      const onRow = Math.abs(this.y - (this.tile.row * TILE + TILE / 2)) < 1;

      // Choose direction at tile center
      if (onCol && onRow) {
        // snap
        this.x = this.tile.col * TILE + TILE / 2;
        this.y = this.tile.row * TILE + TILE / 2;

        const target = this.targetTile(pac);
        const opts = [Dir.UP, Dir.LEFT, Dir.DOWN, Dir.RIGHT]; // priority order for ties
        const reverse = { x: -this.dir.x, y: -this.dir.y };
        const canUseDoor = this.mode === 'eaten' || this.tile.row <= 14;

        let best = null;
        let bestDist = Infinity;
        for (const d of opts) {
          // can't reverse
          if (d.x === reverse.x && d.y === reverse.y && this.dir !== Dir.NONE) continue;
          const nc = this.tile.col + d.x;
          const nr = this.tile.row + d.y;
          if (isWallForGhost(nc, nr, canUseDoor)) continue;
          // tunnel rows: allow passage even off-grid
          let dist;
          if (this.mode === 'frightened') {
            dist = Math.random();
          } else {
            const dx = nc - target.col;
            const dy = nr - target.row;
            dist = dx * dx + dy * dy;
          }
          if (dist < bestDist) {
            bestDist = dist;
            best = d;
          }
        }
        if (best) this.dir = best;
      }

      this.moveBy(this.dir.x * this.speed, this.dir.y * this.speed);
    }

    draw() {
      ctx.save();
      ctx.translate(this.x, this.y);
      const r = TILE * 0.8;

      let bodyColor = this.color;
      if (this.mode === 'frightened') {
        bodyColor = (frightTimer < 120 && Math.floor(frame / 10) % 2 === 0) ? '#ffffff' : '#2121de';
      } else if (this.mode === 'eaten') {
        bodyColor = null; // only eyes
      }

      if (bodyColor) {
        ctx.fillStyle = bodyColor;
        ctx.beginPath();
        ctx.arc(0, -2, r, Math.PI, 0);
        ctx.lineTo(r, r);
        // wavy bottom
        const waves = 4;
        const step = (r * 2) / waves;
        for (let i = 0; i < waves; i++) {
          const x1 = r - step * (i + 0.5);
          const x2 = r - step * (i + 1);
          ctx.lineTo(x1, r - 4);
          ctx.lineTo(x2, r);
        }
        ctx.closePath();
        ctx.fill();
      }

      // Eyes
      const eyeOffsetX = this.dir.x * 2;
      const eyeOffsetY = this.dir.y * 2;
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.arc(-4, -2, 3, 0, Math.PI * 2);
      ctx.arc(4, -2, 3, 0, Math.PI * 2);
      ctx.fill();

      if (this.mode === 'frightened') {
        // scared face: small dots
        ctx.fillStyle = '#ff8888';
        ctx.beginPath();
        ctx.arc(-4, -2, 1.5, 0, Math.PI * 2);
        ctx.arc(4, -2, 1.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#ff8888';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(-7, 5); ctx.lineTo(-4, 3); ctx.lineTo(-1, 5);
        ctx.lineTo(2, 3); ctx.lineTo(5, 5); ctx.lineTo(8, 3);
        ctx.stroke();
      } else {
        ctx.fillStyle = '#1414c8';
        ctx.beginPath();
        ctx.arc(-4 + eyeOffsetX, -2 + eyeOffsetY, 1.6, 0, Math.PI * 2);
        ctx.arc(4 + eyeOffsetX, -2 + eyeOffsetY, 1.6, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();
    }
  }

  // ===== Initialize entities =====
  const pac = new PacMan();
  const ghosts = [
    new Ghost(13, 11, '#ff0000', 'blinky', { col: 25, row: -3 }),
    new Ghost(13, 14, '#ffb8de', 'pinky',  { col: 2,  row: -3 }),
    new Ghost(11, 14, '#00ffff', 'inky',   { col: 27, row: 33 }),
    new Ghost(15, 14, '#ffb852', 'clyde',  { col: 0,  row: 33 }),
  ];
  // Stagger their starting directions so they don't all clump
  ghosts[0].dir = Dir.LEFT;
  ghosts[1].dir = Dir.UP;
  ghosts[2].dir = Dir.UP;
  ghosts[3].dir = Dir.UP;

  // ===== Score =====
  function addScore(n) {
    score += n;
    scoreEl.textContent = score;
    if (score > highScore) {
      highScore = score;
      highEl.textContent = highScore;
      localStorage.setItem('pacman_high', String(highScore));
    }
  }

  // ===== Drawing =====
  function drawMaze() {
    ctx.lineWidth = 2;
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const cell = maze[r][c];
        const x = c * TILE;
        const y = r * TILE;
        if (cell === 1) {
          ctx.fillStyle = '#000';
          ctx.fillRect(x, y, TILE, TILE);
          ctx.strokeStyle = '#2121de';
          ctx.strokeRect(x + 1, y + 1, TILE - 2, TILE - 2);
        } else if (cell === 4) {
          ctx.fillStyle = '#000';
          ctx.fillRect(x, y, TILE, TILE);
          ctx.fillStyle = '#ffb8de';
          ctx.fillRect(x, y + TILE / 2 - 1, TILE, 2);
        } else if (cell === 0) {
          ctx.fillStyle = '#ffb897';
          ctx.beginPath();
          ctx.arc(x + TILE / 2, y + TILE / 2, 2, 0, Math.PI * 2);
          ctx.fill();
        } else if (cell === 3) {
          // Power pellet pulsing
          const radius = 5 + Math.sin(frame * 0.2) * 1.5;
          ctx.fillStyle = '#ffb897';
          ctx.beginPath();
          ctx.arc(x + TILE / 2, y + TILE / 2, radius, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  }

  function drawHUD() {
    livesEl.textContent = lives;
  }

  function showMessage(text, persistent = false) {
    messageEl.textContent = text;
    messageEl.classList.remove('hidden');
    if (!persistent) {
      setTimeout(() => messageEl.classList.add('hidden'), 1500);
    }
  }

  function hideMessage() {
    messageEl.classList.add('hidden');
  }

  // ===== Collision =====
  function checkGhostCollisions() {
    for (const g of ghosts) {
      const dx = g.x - pac.x;
      const dy = g.y - pac.y;
      if (dx * dx + dy * dy < (TILE * 0.8) * (TILE * 0.8)) {
        if (g.mode === 'frightened') {
          g.mode = 'eaten';
          addScore(GHOST_SCORE * ghostMultiplier);
          ghostMultiplier *= 2;
        } else if (g.mode !== 'eaten') {
          // Pac-Man dies
          pac.dying = 1;
          gameState = 'dying';
          stateTimer = 0;
        }
      }
    }
  }

  // ===== Game loop =====
  function loop() {
    frame++;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    drawMaze();

    if (gameState === 'ready') {
      pac.draw();
      ghosts.forEach(g => g.draw());
      ctx.fillStyle = '#ffcc00';
      ctx.font = 'bold 16px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('READY!', canvas.width / 2, 17 * TILE - 4);
      stateTimer++;
      if (stateTimer > 90) {
        gameState = 'playing';
        hideMessage();
      }
    } else if (gameState === 'playing') {
      pac.update();

      if (frightTimer > 0) {
        frightTimer--;
        if (frightTimer === 0) {
          ghosts.forEach(g => {
            if (g.mode === 'frightened') g.mode = 'scatter';
          });
          ghostMultiplier = 1;
        }
      }

      ghosts.forEach(g => g.update(pac));
      checkGhostCollisions();

      pac.draw();
      ghosts.forEach(g => g.draw());

      if (dotsRemaining <= 0) {
        gameState = 'won';
        stateTimer = 0;
        showMessage('LEVEL CLEAR!', true);
      }
    } else if (gameState === 'dying') {
      ghosts.forEach(g => g.draw());
      pac.dying++;
      pac.draw();
      if (pac.dying > 90) {
        lives--;
        if (lives < 0) {
          gameState = 'gameover';
          stateTimer = 0;
          showMessage('GAME OVER - Press SPACE', true);
        } else {
          pac.reset();
          ghosts.forEach(g => g.reset());
          ghosts[0].dir = Dir.LEFT;
          ghosts[1].dir = Dir.UP;
          ghosts[2].dir = Dir.UP;
          ghosts[3].dir = Dir.UP;
          frightTimer = 0;
          gameState = 'ready';
          stateTimer = 0;
        }
      }
    } else if (gameState === 'won') {
      pac.draw();
      stateTimer++;
      if (stateTimer > 120) {
        level++;
        resetMaze();
        pac.reset();
        ghosts.forEach(g => g.reset());
        ghosts[0].dir = Dir.LEFT;
        gameState = 'ready';
        stateTimer = 0;
      }
    } else if (gameState === 'gameover') {
      pac.draw();
      ghosts.forEach(g => g.draw());
    }

    drawHUD();
    requestAnimationFrame(loop);
  }

  // ===== Input =====
  const keyToDir = {
    ArrowUp: Dir.UP, ArrowDown: Dir.DOWN, ArrowLeft: Dir.LEFT, ArrowRight: Dir.RIGHT,
    w: Dir.UP, s: Dir.DOWN, a: Dir.LEFT, d: Dir.RIGHT,
    W: Dir.UP, S: Dir.DOWN, A: Dir.LEFT, D: Dir.RIGHT,
  };

  window.addEventListener('keydown', (e) => {
    if (keyToDir[e.key]) {
      pac.nextDir = keyToDir[e.key];
      e.preventDefault();
    } else if (e.key === ' ') {
      if (gameState === 'gameover') {
        startNewGame();
      }
      e.preventDefault();
    }
  });

  // ===== Start =====
  function startNewGame() {
    score = 0;
    lives = 3;
    level = 1;
    scoreEl.textContent = '0';
    resetMaze();
    pac.reset();
    ghosts.forEach(g => g.reset());
    ghosts[0].dir = Dir.LEFT;
    ghosts[1].dir = Dir.UP;
    ghosts[2].dir = Dir.UP;
    ghosts[3].dir = Dir.UP;
    frightTimer = 0;
    gameState = 'ready';
    stateTimer = 0;
    hideMessage();
  }

  resetMaze();
  showMessage('READY!', true);
  setTimeout(hideMessage, 1500);
  requestAnimationFrame(loop);
})();
