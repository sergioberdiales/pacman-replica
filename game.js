(() => {
  "use strict";

  const RAW_MAP = [
    "#####################",
    "#.........#.........#",
    "#.###.###.#.###.###.#",
    "#o###.###.#.###.###o#",
    "#...................#",
    "#.###.#.#####.#.###.#",
    "#.....#...#...#.....#",
    "#####.###.#.###.#####",
    "#####.#.......#.#####",
    "#####.#.##=##.#.#####",
    "......#.#   #.#......",
    "#####.#.#####.#.#####",
    "#####.#.......#.#####",
    "#####.#.#####.#.#####",
    "#.........#.........#",
    "#.###.###.#.###.###.#",
    "#o..#...........#..o#",
    "###.#.#.#####.#.#.###",
    "#.....#...#...#.....#",
    "#.#######.#.#######.#",
    "#...................#",
    "#####################"
  ];

  const TILE = 24;
  const COLS = RAW_MAP[0].length;
  const ROWS = RAW_MAP.length;
  const canvas = document.querySelector("#game");
  const ctx = canvas.getContext("2d");
  canvas.width = COLS * TILE;
  canvas.height = ROWS * TILE;

  const ui = {
    score: document.querySelector("#score"), high: document.querySelector("#highScore"),
    level: document.querySelector("#level"), lives: document.querySelector("#lives"),
    message: document.querySelector("#message"), overlay: document.querySelector("#overlay"),
    title: document.querySelector("#overlayTitle"), text: document.querySelector("#overlayText"),
    start: document.querySelector("#startBtn"), pause: document.querySelector("#pauseBtn"),
    sound: document.querySelector("#soundBtn")
  };

  const DIRS = {
    left: { x: -1, y: 0, angle: Math.PI }, right: { x: 1, y: 0, angle: 0 },
    up: { x: 0, y: -1, angle: -Math.PI / 2 }, down: { x: 0, y: 1, angle: Math.PI / 2 },
    none: { x: 0, y: 0, angle: 0 }
  };
  const OPPOSITE = { left: "right", right: "left", up: "down", down: "up", none: "none" };
  const GHOST_DATA = [
    { name: "Blinky", color: "#ff304f", start: [10, 8], scatter: [19, 1] },
    { name: "Pinky", color: "#ff8dcc", start: [9, 10], scatter: [1, 1] },
    { name: "Inky", color: "#20e6e6", start: [10, 10], scatter: [19, 20] },
    { name: "Clyde", color: "#ff9c34", start: [11, 10], scatter: [1, 20] }
  ];

  let map, player, ghosts, score = 0, highScore = Number(localStorage.getItem("pacmaze-high") || 10000);
  let level = 1, lives = 3, state = "idle", remaining = 0, last = 0, elapsed = 0;
  let frightened = 0, ghostCombo = 0, readyTimer = 0, audioOn = true, audioCtx;

  function center(c, r) { return { x: c * TILE + TILE / 2, y: r * TILE + TILE / 2 }; }
  function gridPos(entity) { return { c: Math.floor(entity.x / TILE), r: Math.floor(entity.y / TILE) }; }
  function atCenter(entity) {
    const g = gridPos(entity), p = center(g.c, g.r);
    return entity.centerKey !== `${g.c},${g.r}` && Math.abs(entity.x - p.x) < 1.7 && Math.abs(entity.y - p.y) < 1.7;
  }
  function isWall(c, r, ghost = false) {
    if (r < 0 || r >= ROWS) return true;
    if (c < 0 || c >= COLS) return false;
    const tile = map[r][c];
    return tile === "#" || (!ghost && tile === "=");
  }
  function canMove(entity, dirName, ghost = false) {
    const d = DIRS[dirName], g = gridPos(entity);
    return !isWall(g.c + d.x, g.r + d.y, ghost);
  }
  function snap(entity) {
    const g = gridPos(entity), p = center(g.c, g.r);
    entity.x = p.x; entity.y = p.y;
    entity.centerKey = `${g.c},${g.r}`;
  }
  function wrap(entity) {
    if (entity.x < -TILE / 2) entity.x = canvas.width + TILE / 2;
    if (entity.x > canvas.width + TILE / 2) entity.x = -TILE / 2;
  }

  function initMap() {
    map = RAW_MAP.map(row => row.split(""));
    remaining = 0;
    for (const row of map) for (const cell of row) if (cell === "." || cell === "o") remaining++;
  }

  function resetActors() {
    const p = center(10, 16);
    player = { ...p, dir: "left", next: "left", speed: 92, mouth: 0, centerKey: null };
    ghosts = GHOST_DATA.map((data, i) => {
      const pos = center(...data.start);
      return { ...data, ...pos, dir: i === 0 ? "left" : "up", speed: 78, dead: false, release: i * 1.45, centerKey: null };
    });
    frightened = 0; ghostCombo = 0; readyTimer = 1.4;
  }

  function newGame() {
    score = 0; level = 1; lives = 3; elapsed = 0;
    initMap(); resetActors(); state = "playing";
    ui.overlay.classList.add("hidden");
    ui.message.textContent = "¡LISTO!";
    updateUI(); ensureAudio(); tone(440, .06, "square", .035);
  }

  function nextLevel() {
    level++; elapsed = 0; initMap(); resetActors();
    ui.message.textContent = "NIVEL " + level;
    tone(660, .12, "square", .04); setTimeout(() => tone(880, .14, "square", .04), 120);
    updateUI();
  }

  function updateUI() {
    ui.score.textContent = String(score).padStart(2, "0");
    highScore = Math.max(highScore, score);
    ui.high.textContent = String(highScore).padStart(5, "0");
    ui.level.textContent = String(level).padStart(2, "0");
    ui.lives.innerHTML = Array.from({ length: Math.max(0, lives) }, () => '<span class="life"></span>').join("");
    ui.lives.setAttribute("aria-label", `${lives} vidas`);
    localStorage.setItem("pacmaze-high", String(highScore));
  }

  function setDirection(name) {
    if (state === "idle" || state === "over") { newGame(); }
    if (state === "paused") togglePause();
    if (player) {
      player.next = name;
      // Si estaba parado en el centro, permite evaluar inmediatamente la
      // nueva dirección sin esperar a abandonar la casilla.
      if (player.dir === "none") player.centerKey = null;
    }
  }

  function togglePause() {
    if (state === "playing") {
      state = "paused"; ui.message.textContent = "PAUSA"; ui.pause.textContent = "SEGUIR";
    } else if (state === "paused") {
      state = "playing"; ui.message.textContent = ""; ui.pause.textContent = "PAUSA"; last = performance.now();
    }
  }

  function ensureAudio() {
    if (!audioOn) return;
    audioCtx ||= new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === "suspended") audioCtx.resume();
  }
  function tone(freq, duration, type = "square", volume = .022) {
    if (!audioOn) return;
    ensureAudio();
    const osc = audioCtx.createOscillator(), gain = audioCtx.createGain();
    osc.type = type; osc.frequency.value = freq;
    gain.gain.setValueAtTime(volume, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(.0001, audioCtx.currentTime + duration);
    osc.connect(gain).connect(audioCtx.destination); osc.start(); osc.stop(audioCtx.currentTime + duration);
  }

  function eatTile() {
    const g = gridPos(player), cell = map[g.r]?.[g.c];
    if (cell !== "." && cell !== "o") return;
    map[g.r][g.c] = " "; remaining--;
    if (cell === "o") {
      score += 50; frightened = Math.max(3.2, 7 - level * .35); ghostCombo = 0;
      ghosts.forEach(gh => { if (!gh.dead) gh.dir = OPPOSITE[gh.dir]; });
      tone(180, .16, "sawtooth", .035);
    } else {
      score += 10; tone(score % 20 ? 260 : 330, .025, "square", .012);
    }
    updateUI();
    if (!remaining) nextLevel();
  }

  function movePlayer(dt) {
    if (atCenter(player)) {
      snap(player);
      if (canMove(player, player.next)) player.dir = player.next;
      if (!canMove(player, player.dir)) player.dir = "none";
      eatTile();
    }
    const d = DIRS[player.dir], boost = Math.min(.18, level * .012);
    player.x += d.x * player.speed * (1 + boost) * dt;
    player.y += d.y * player.speed * (1 + boost) * dt;
    player.mouth += dt * 11; wrap(player);
  }

  function targetFor(ghost, index) {
    const pg = gridPos(player), pd = DIRS[player.dir];
    if (ghost.dead) return { c: 10, r: 10 };
    if (frightened > 0) return { c: Math.floor(Math.random() * COLS), r: Math.floor(Math.random() * ROWS) };
    const scatter = Math.floor(elapsed / 7) % 3 === 2;
    if (scatter) return { c: ghost.scatter[0], r: ghost.scatter[1] };
    if (index === 0) return pg;
    if (index === 1) return { c: pg.c + pd.x * 4, r: pg.r + pd.y * 4 };
    if (index === 2) return { c: pg.c + pd.x * 2 + (pg.c - gridPos(ghosts[0]).c), r: pg.r + pd.y * 2 + (pg.r - gridPos(ghosts[0]).r) };
    const gg = gridPos(ghost), dist = Math.hypot(pg.c - gg.c, pg.r - gg.r);
    return dist > 7 ? pg : { c: ghost.scatter[0], r: ghost.scatter[1] };
  }

  function chooseGhostDirection(ghost, index) {
    const g = gridPos(ghost), target = targetFor(ghost, index);
    const options = ["up", "left", "down", "right"].filter(name => canMove(ghost, name, true) && name !== OPPOSITE[ghost.dir]);
    if (!options.length) return OPPOSITE[ghost.dir];
    if (frightened > 0 && !ghost.dead) return options[Math.floor(Math.random() * options.length)];
    options.sort((a, b) => {
      const da = DIRS[a], db = DIRS[b];
      return Math.hypot(g.c + da.x - target.c, g.r + da.y - target.r) - Math.hypot(g.c + db.x - target.c, g.r + db.y - target.r);
    });
    return options[0];
  }

  function moveGhosts(dt) {
    ghosts.forEach((ghost, index) => {
      if (elapsed < ghost.release && index > 0) return;
      if (atCenter(ghost)) {
        snap(ghost); ghost.dir = chooseGhostDirection(ghost, index);
        if (ghost.dead && gridPos(ghost).c === 10 && gridPos(ghost).r === 10) ghost.dead = false;
      }
      const d = DIRS[ghost.dir];
      let speed = ghost.dead ? 145 : frightened > 0 ? 56 : ghost.speed + Math.min(18, level * 2.2);
      ghost.x += d.x * speed * dt; ghost.y += d.y * speed * dt; wrap(ghost);
    });
  }

  function checkCollisions() {
    for (const ghost of ghosts) {
      if (ghost.dead || Math.hypot(player.x - ghost.x, player.y - ghost.y) > TILE * .72) continue;
      if (frightened > 0) {
        ghost.dead = true; ghostCombo++;
        const bonus = 100 * (2 ** ghostCombo); score += bonus;
        ui.message.textContent = `${bonus} PTS`; updateUI(); tone(720, .13, "square", .045);
      } else { loseLife(); }
      break;
    }
  }

  function loseLife() {
    lives--; updateUI(); state = "dying"; readyTimer = 1.25;
    ui.message.textContent = lives ? "¡OUCH!" : "GAME OVER";
    tone(150, .45, "sawtooth", .055);
    setTimeout(() => {
      if (lives > 0) { resetActors(); state = "playing"; ui.message.textContent = "¡LISTO!"; }
      else {
        state = "over"; ui.title.textContent = "GAME OVER";
        ui.text.textContent = `Puntuación: ${score}. ¿Otra partida?`;
        ui.start.textContent = "REINTENTAR"; ui.overlay.classList.remove("hidden");
      }
    }, 1250);
  }

  function roundedRectPath(x, y, w, h, r) {
    ctx.beginPath(); ctx.roundRect(x, y, w, h, r);
  }

  function drawMaze(time) {
    ctx.fillStyle = "#000008"; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.lineCap = "round"; ctx.lineJoin = "round";
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
      const cell = map[r][c], x = c * TILE, y = r * TILE;
      if (cell === "#") {
        ctx.fillStyle = "#07165c"; roundedRectPath(x + 2, y + 2, TILE - 4, TILE - 4, 5); ctx.fill();
        ctx.strokeStyle = "#2452ff"; ctx.lineWidth = 1.7; roundedRectPath(x + 4.5, y + 4.5, TILE - 9, TILE - 9, 3.5); ctx.stroke();
      } else if (cell === "=") {
        ctx.strokeStyle = "#ff8dcc"; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(x + 3, y + TILE / 2); ctx.lineTo(x + TILE - 3, y + TILE / 2); ctx.stroke();
      } else if (cell === ".") {
        ctx.fillStyle = "#ffe8c8"; ctx.beginPath(); ctx.arc(x + TILE / 2, y + TILE / 2, 2.2, 0, Math.PI * 2); ctx.fill();
      } else if (cell === "o" && Math.floor(time / 180) % 2 === 0) {
        ctx.fillStyle = "#fff2d6"; ctx.beginPath(); ctx.arc(x + TILE / 2, y + TILE / 2, 6, 0, Math.PI * 2); ctx.fill();
      }
    }
  }

  function drawPlayer() {
    if (state === "dying" && Math.floor(performance.now() / 90) % 2) return;
    const d = DIRS[player.dir], angle = player.dir === "none" ? 0 : d.angle;
    const mouth = .12 + Math.abs(Math.sin(player.mouth)) * .24;
    ctx.fillStyle = "#ffd800"; ctx.shadowColor = "#ffd800"; ctx.shadowBlur = 8;
    ctx.beginPath(); ctx.moveTo(player.x, player.y);
    ctx.arc(player.x, player.y, 10.5, angle + mouth * Math.PI, angle + (2 - mouth) * Math.PI);
    ctx.closePath(); ctx.fill(); ctx.shadowBlur = 0;
  }

  function drawGhost(ghost, time) {
    const x = ghost.x, y = ghost.y, r = 10.5;
    if (ghost.dead) { drawEyes(x, y, ghost.dir); return; }
    const flashing = frightened < 1.7 && Math.floor(time / 150) % 2;
    ctx.fillStyle = frightened > 0 ? (flashing ? "#f6f6ff" : "#233adf") : ghost.color;
    ctx.beginPath(); ctx.arc(x, y - 1, r, Math.PI, 0);
    ctx.lineTo(x + r, y + 9);
    for (let i = 0; i < 4; i++) {
      const sx = x + r - i * (r * 2 / 3);
      ctx.lineTo(sx - r / 3, y + (i % 2 ? 5 : 9));
    }
    ctx.lineTo(x - r, y + 9); ctx.closePath(); ctx.fill();
    if (frightened > 0) {
      ctx.fillStyle = flashing ? "#e22b45" : "#fff";
      ctx.fillRect(x - 5.5, y - 1, 3, 3); ctx.fillRect(x + 3, y - 1, 3, 3);
      ctx.strokeStyle = flashing ? "#e22b45" : "#fff"; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(x - 6, y + 5); ctx.lineTo(x - 3, y + 3); ctx.lineTo(x, y + 5); ctx.lineTo(x + 3, y + 3); ctx.lineTo(x + 6, y + 5); ctx.stroke();
    } else drawEyes(x, y, ghost.dir);
  }

  function drawEyes(x, y, direction) {
    const d = DIRS[direction] || DIRS.left;
    ctx.fillStyle = "white";
    ctx.beginPath(); ctx.ellipse(x - 4, y - 2, 3.7, 4.5, 0, 0, Math.PI * 2); ctx.ellipse(x + 4, y - 2, 3.7, 4.5, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#183eea";
    ctx.beginPath(); ctx.arc(x - 4 + d.x * 1.5, y - 2 + d.y * 1.5, 1.8, 0, Math.PI * 2); ctx.arc(x + 4 + d.x * 1.5, y - 2 + d.y * 1.5, 1.8, 0, Math.PI * 2); ctx.fill();
  }

  function draw(time) {
    drawMaze(time);
    if (player) { drawPlayer(); ghosts.forEach(g => drawGhost(g, time)); }
    if (readyTimer > 0 && state === "playing") {
      ctx.fillStyle = "#ffd800"; ctx.font = '10px "Press Start 2P", monospace'; ctx.textAlign = "center";
      ctx.fillText("¡LISTO!", canvas.width / 2, 14 * TILE - 7);
    }
  }

  function updateGame(dt) {
    if (state === "playing") {
      if (readyTimer > 0) readyTimer -= dt;
      else {
        elapsed += dt; frightened = Math.max(0, frightened - dt);
        if (!frightened) ghostCombo = 0;
        movePlayer(dt); moveGhosts(dt); checkCollisions(); ui.message.textContent = frightened > 0 ? "¡A POR ELLOS!" : "";
      }
    }
  }

  function tick(now) {
    // Recupera el tiempo real transcurrido y lo divide en pasos pequeños. Así
    // el juego sigue fluido incluso si el navegador reduce la frecuencia de
    // actualización de la pestaña.
    let pending = Math.min((now - last) / 1000 || 0, 1);
    last = now;
    while (pending > 0) {
      const step = Math.min(pending, 1 / 60);
      updateGame(step);
      pending -= step;
    }
    draw(now);
  }

  const keyMap = { ArrowLeft: "left", a: "left", A: "left", ArrowRight: "right", d: "right", D: "right", ArrowUp: "up", w: "up", W: "up", ArrowDown: "down", s: "down", S: "down" };
  window.addEventListener("keydown", e => {
    if (keyMap[e.key]) { e.preventDefault(); setDirection(keyMap[e.key]); }
    if (e.key === "Escape" || e.key.toLowerCase() === "p") togglePause();
    if (e.key.toLowerCase() === "r") newGame();
    if ((e.key === " " || e.key === "Enter") && (state === "idle" || state === "over")) newGame();
  });
  document.querySelectorAll("[data-dir]").forEach(btn => {
    const act = e => { e.preventDefault(); btn.classList.add("active"); setDirection(btn.dataset.dir); };
    btn.addEventListener("pointerdown", act); btn.addEventListener("pointerup", () => btn.classList.remove("active")); btn.addEventListener("pointerleave", () => btn.classList.remove("active"));
  });
  ui.start.addEventListener("click", newGame);
  ui.pause.addEventListener("click", togglePause);
  ui.sound.addEventListener("click", () => {
    audioOn = !audioOn; ui.sound.classList.toggle("off", !audioOn); ui.sound.setAttribute("aria-pressed", String(audioOn));
    if (audioOn) tone(520, .08);
  });

  initMap(); resetActors(); updateUI(); draw(0);
  last = performance.now();
  // La simulación no depende de requestAnimationFrame: algunos navegadores
  // integrados lo suspenden aunque la pestaña siga visible.
  window.setInterval(() => tick(performance.now()), 1000 / 60);
})();
