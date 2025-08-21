/* Vampire Survivors-like MVP
   Features: player move, auto-shoot, enemy spawn/seek, collisions, exp/level, upgrades, timer, pause/restart
   No external assets. All shapes drawn on canvas.
*/

(() => {
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');

  let VIEW = { w: 0, h: 0 };

  const ui = {
    hpBar: document.getElementById('hp-bar'),
    hpText: document.getElementById('hp-text'),
    expBar: document.getElementById('exp-bar'),
    levelText: document.getElementById('level-text'),
    timer: document.getElementById('timer'),
    kills: document.getElementById('kills'),
    pauseBtn: document.getElementById('pauseBtn'),
    levelUpModal: document.getElementById('levelUpModal'),
    upgradeList: document.getElementById('upgradeList'),
    gameOverModal: document.getElementById('gameOverModal'),
    resultText: document.getElementById('resultText'),
    restartBtn: document.getElementById('restartBtn'),
    shareBtn: document.getElementById('shareBtn'),
    buffBar: document.getElementById('buffBar'),
  };

  // Canvas resize
  function fitCanvas() {
    const dpr = Math.max(1, Math.min(2, window.devicePixelRatio || 1));
    const rect = canvas.getBoundingClientRect();
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // track logical view size (CSS pixels)
    VIEW.w = rect.width; VIEW.h = rect.height;
    // re-center camera on player so玩家始终在屏幕中
    if (G) {
      G.camera.x = clamp(G.player.x - VIEW.w/2, 0, G.world.w - VIEW.w);
      G.camera.y = clamp(G.player.y - VIEW.h/2, 0, G.world.h - VIEW.h);
    }
  }
  /* resize bound after init */

  // Input
  const input = {
    up: false, down: false, left: false, right: false,
    pointer: { x: 0, y: 0, active: false },
  };
  window.addEventListener('keydown', (e) => {
    if (e.key === 'w' || e.key === 'W' || e.key === 'ArrowUp') input.up = true;
    if (e.key === 's' || e.key === 'S' || e.key === 'ArrowDown') input.down = true;
    if (e.key === 'a' || e.key === 'A' || e.key === 'ArrowLeft') input.left = true;
    if (e.key === 'd' || e.key === 'D' || e.key === 'ArrowRight') input.right = true;
    if (e.key === 'p' || e.key === 'P') togglePause();
  });
  window.addEventListener('keyup', (e) => {
    if (e.key === 'w' || e.key === 'W' || e.key === 'ArrowUp') input.up = false;
    if (e.key === 's' || e.key === 'S' || e.key === 'ArrowDown') input.down = false;
    if (e.key === 'a' || e.key === 'A' || e.key === 'ArrowLeft') input.left = false;
    if (e.key === 'd' || e.key === 'D' || e.key === 'ArrowRight') input.right = false;
  });
  canvas.addEventListener('pointerdown', (e) => {
    input.pointer.active = true; updatePointer(e);
  });
  canvas.addEventListener('pointermove', updatePointer);
  window.addEventListener('pointerup', () => input.pointer.active = false);
  function updatePointer(e) {
    const rect = canvas.getBoundingClientRect();
    input.pointer.x = e.clientX - rect.left;
    input.pointer.y = e.clientY - rect.top;
  }

  // Game objects
  const rnd = (min, max) => Math.random() * (max - min) + min;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const dist2 = (a, b) => { const dx = a.x - b.x, dy = a.y - b.y; return dx*dx + dy*dy; };

  function applyDamage(e, dmg) {
    e.hp -= dmg;
    if (e.hp <= 0) {
      e.hp = 0;
      G.kills += 1;
      const expAmt = Math.max(1, Math.round((e.exp || 4) * rnd(0.9, 1.3)));
      spawnOrb(e.x, e.y, expAmt);
      spawnExplosion(e.x, e.y, ENEMY_TYPES[e.type]?.color || '#fff');
    }
  }

  const initialState = () => ({
    running: true,
    time: 0, // seconds
    lastFrame: performance.now(),
    world: { w: 2000, h: 2000 },
    camera: { x: 0, y: 0 },
    spawnAcc: 0,
    player: {
      x: 1000, y: 1000, r: 14,
      speed: 180,
      hp: 100, maxHp: 100,
      lvl: 1, exp: 0, nextExp: 20,
      proj: { dmg: 22, speed: 560, cd: .38, last: 0, pierce: 3, multishot: 2, spread: 0.14, critC: 0.2, critM: 2.2, splash: 50 },
      dirAngle: 0,
      magnet: 100, pickup: 1,
    },
    enemies: [],
    bullets: [],
    orbs: [],
    items: [],
    particles: [],
    skills: {
      blade: { owned: false, radius: 70, count: 4, dmg: 8, speed: 2.2 },
      thunder: { owned: false, cd: 3, last: 0, dmg: 50, strikes: 1, range: 220 },
      field: { owned: false, radius: 90, dps: 20 },
      scatter: { owned: false, pellets: 6, spread: Math.PI/4, dmg: 7, cd: .8, last: 0 },
      shockwave: { owned: false, cd: 4, last: 0, dmg: 35, rings: 2, maxR: 260, width: 10, time: 0 },
    },
    kills: 0,
    paused: false,
    difficulty: 1,
  });

  // Sync OWNED flags with current skills
  function syncOwned() {
    if (!OWNED) return;
    OWNED.blade = !!G.skills.blade.owned;
    OWNED.thunder = !!G.skills.thunder.owned;
    OWNED.field = !!G.skills.field.owned;
    OWNED.scatter = !!G.skills.scatter.owned;
    OWNED.shockwave = !!G.skills.shockwave.owned;
  }

  let G = initialState();

  // Setup resize after G exists, then do first fit
  window.addEventListener('resize', fitCanvas);
  fitCanvas();

  function resetGame() {
    G = initialState();
    syncOwned();
    hideModal(ui.gameOverModal);
    hideModal(ui.levelUpModal);
  }

  // Enemies definitions: types and scaling by time
  const ENEMY_TYPES = {
    grunt:  { r: 12, speed: 50,  hp: 6,  exp: 4,  color: '#ef4444' }, // 基础杂兵
    runner: { r: 10, speed: 90,  hp: 5,  exp: 5,  color: '#f59e0b' }, // 快速脆皮
    brute:  { r: 16, speed: 35,  hp: 28, exp: 12, color: '#a855f7' }, // 肉盾
    elite:  { r: 18, speed: 65,  hp: 60, exp: 25, color: '#22d3ee' }, // 精英
  };
  function pickEnemyType(t) {
    // 时间解锁更强类型（但不移除弱怪，保证混合生态）
    const pool = [];
    // 0-999s 动态权重
    const add = (k, w) => { for (let i=0;i<w;i++) pool.push(k); };
    add('grunt', 8);
    if (t > 15) add('runner', 4);
    if (t > 45) add('brute', Math.min(1 + Math.floor((t-45)/30), 4));
    if (t > 90) add('elite', Math.min(1 + Math.floor((t-90)/30), 3));
    return pool.length ? pool[Math.floor(Math.random()*pool.length)] : 'grunt';
  }
  function makeEnemy(type, x, y) {
    const d = ENEMY_TYPES[type] || ENEMY_TYPES.grunt;
    return { type, x, y, r: d.r, speed: d.speed, hp: d.hp, maxHp: d.hp, exp: d.exp, color: d.color };
  }

  // Spawners
  // Items drop
  const ITEM_TYPES = {
    heal:   { key: 'heal',   color:'#22c55e', radius:9, icon:'❤', desc:'+30 HP', apply:()=>{ G.player.hp = Math.min(G.player.maxHp, G.player.hp + 30); } },
    admg:   { key: 'admg',   color:'#ef4444', radius:9, icon:'⚔', desc:'攻击+8', apply:()=>{ G.player.proj.dmg += 8; } },
    aspeed: { key: 'aspeed', color:'#3b82f6', radius:9, icon:'⇄', desc:'移速+15%', apply:()=>{ G.player.speed *= 1.15; } },
    vac:    { key: 'vac',    color:'#a78bfa', radius:9, icon:'⤴', desc:'吸走所有经验', apply:()=>{ for (const o of G.orbs){ o.x = G.player.x; o.y = G.player.y; } } },
    nuke:   { key: 'nuke',   color:'#f97316', radius:9, icon:'✸', desc:'清屏', apply:()=>{ for (const e of G.enemies){ if (e.hp>0){ e.hp = 0; G.kills++; const expAmt=Math.max(1, Math.round((e.exp || 4) * rnd(0.9, 1.3))); spawnOrb(e.x,e.y,expAmt); } } } },
  };
  function maybeDropItem(x,y){
    const r = Math.random();
    let t = null;
    if (r < 0.035) t = 'heal';
    else if (r < 0.045) t = 'admg'; // 稀有属性提升，极低概率
    else if (r < 0.055) t = 'aspeed'; // 稀有属性提升，极低概率
    else if (r < 0.07) t = 'vac';
    else if (r < 0.08) t = 'nuke';
    if (t) {
      const d = ITEM_TYPES[t];
      G.items.push({ x, y, r:d.radius, type:t, color:d.color });
    }
  }

  function spawnEnemy(dt) {
    // base rate increases with time; wave multiplier creates periodic surges
    const t = G.time;
    const base = 1.8 + t * 0.12; // 基线显著提升
    const waveMul = 1 + 1.2 * Math.max(0, Math.sin((2*Math.PI/24) * t)); // 更频繁更猛烈：24s 半周期
    const rate = base * waveMul;

    G.spawnAcc += rate * dt;
    let spawnCandidate = Math.floor(G.spawnAcc);
    const maxEnemies = 720; // 上限翻倍
    const allowed = Math.max(0, maxEnemies - G.enemies.length);
    const toSpawn = Math.min(spawnCandidate, allowed);
    if (toSpawn < spawnCandidate) {
      G.spawnAcc = Math.min(G.spawnAcc, 5);
    } else {
      G.spawnAcc -= toSpawn;
    }
    for (let i = 0; i < toSpawn; i++) {
      const pad = 120; // 稍远一些，保证屏幕边缘刷新但不贴边
      const side = Math.floor(rnd(0,4));
      const view = { w: VIEW.w, h: VIEW.h };
      let x, y;
      if (side === 0) { x = rnd(0, view.w); y = -pad; }
      else if (side === 1) { x = view.w + pad; y = rnd(0, view.h); }
      else if (side === 2) { x = rnd(0, view.w); y = view.h + pad; }
      else { x = -pad; y = rnd(0, view.h); }
      x += G.camera.x; y += G.camera.y;
      const type = pickEnemyType(t);
      G.enemies.push(makeEnemy(type, x, y));
    }
  }

  function orbColorByExp(amount){
    if (amount>=20) return '#f59e0b';
    if (amount>=10) return '#4f46e5';
    if (amount>=6) return '#06b6d4';
    return '#34d399';
  }
  function spawnOrb(x, y, amount) {
    const color = orbColorByExp(amount);
    G.orbs.push({ x, y, r: 6, amount, color });
  }

  // Combat
  function shoot(dt) {
    G.player.proj.last -= dt;
    if (G.player.proj.last <= 0) {
      // 开场无敌感：前 10 秒稍微提高攻速
      const cdBoost = G.time < 10 ? 0.7 : 1.0;
      // aim at nearest enemy
      let nearest = null; let nDist = Infinity;
      for (const e of G.enemies) {
        const d2 = dist2(G.player, e);
        if (d2 < nDist) { nDist = d2; nearest = e; }
      }
      if (nearest) {
        const base = G.player.proj;
        const dx = nearest.x - G.player.x;
        const dy = nearest.y - G.player.y;
        const len = Math.hypot(dx, dy) || 1;
        const ax = dx/len, ay = dy/len;
        const baseAngle = Math.atan2(ay, ax);
        const shots = 1 + (base.multishot||0);
        for (let i=0;i<shots;i++) {
          const offset = (i - (shots-1)/2) * base.spread;
          const ang = baseAngle + offset;
          const vx = Math.cos(ang) * base.speed;
          const vy = Math.sin(ang) * base.speed;
          G.player.dirAngle = ang;
          const crit = Math.random() < (base.critC||0) ? (base.critM||2) : 1;
          const dmg = base.dmg * crit;
          G.bullets.push({ x: G.player.x, y: G.player.y, r: 4.4, vx, vy, dmg, pierce: base.pierce, life: 2, splash: base.splash||0 });
        }
        sfxShoot();
        G.player.proj.last = G.player.proj.cd * cdBoost;
      }
    }
  }

  // Level / Upgrades
  // 记录技能是否已授予，避免重复
  const OWNED = { blade:false, thunder:false, field:false, scatter:false, shockwave:false };
  const BUFFS = {}; // key -> {name, iconBg, iconTxt, lv}

  function pushBuff(key, name, iconBg, iconTxt){
    if (!BUFFS[key]) BUFFS[key] = { name, iconBg, iconTxt, lv: 0 };
    BUFFS[key].lv += 1;
    renderBuffBar();
  }
  function renderBuffBar(){
    if (!ui.buffBar) return;
    ui.buffBar.innerHTML = '';
    Object.keys(BUFFS).forEach(k => {
      const b = BUFFS[k];
      const el = document.createElement('div'); el.className = 'buff';
      el.innerHTML = `<span class="ico" style="background:${b.iconBg}">${b.iconTxt}</span><span>${b.name}</span><span class="lv">x${b.lv}</span>`;
      ui.buffBar.appendChild(el);
    });
  }

  // 用于判定“技能 → 强化”解锁顺序
  function canOfferUpgrade(optKey) {
    switch(optKey){
      case 'skill_blade_2': return OWNED.blade;
      case 'skill_thunder_2': return OWNED.thunder;
      case 'skill_field_2': return OWNED.field;
      case 'skill_scatter_2': return OWNED.scatter;
      case 'skill_shock_2': return OWNED.shockwave;
      default: return true;
    }
  }

  const UPGRADE_POOL = [
    { key: 'dmg', name: '攻击力 +12', desc: '投射物伤害 +12', apply: p => { p.proj.dmg += 12; pushBuff('dmg','攻击+12','#ef4444','⚔'); } },
    { key: 'spd', name: '移动 +15%', desc: '移动速度提升 15%', apply: p => p.speed *= 1.15 },
    { key: 'firerate', name: '攻速 +30%', desc: '冷却缩短 30%', apply: p => { p.proj.cd *= 0.7; pushBuff('firerate','攻速+30%','#3b82f6','⏱'); } },
    { key: 'projspd', name: '弹速 +30%', desc: '投射物速度 +30%', apply: p => { p.proj.speed *= 1.3; pushBuff('projspd','弹速+30%','#06b6d4','➤'); } },
    { key: 'multishot', name: '齐射 +2', desc: '一次多发两枚弹丸（小幅散布）', apply: p => { p.proj.multishot += 2; pushBuff('multishot','齐射+2','#f59e0b','≡'); } },
    { key: 'crit', name: '暴击 12%→24%', desc: '暴击率翻倍，暴击倍率 +0.5', apply: p => { p.proj.critC = (p.proj.critC||0.12)*2; p.proj.critM = (p.proj.critM||2.0)+0.5; pushBuff('crit','暴击↑','#a78bfa','✦'); } },
    { key: 'splash', name: '溅射 60px', desc: '投射物命中时对周围造成 50% 伤害', apply: p => { p.proj.splash = Math.max(p.proj.splash||0, 60); pushBuff('splash','溅射','#10b981','◎'); } },
    { key: 'pierce', name: '贯穿 +2', desc: '投射物可多穿透 2 个敌人', apply: p => { p.proj.pierce += 2; pushBuff('pierce','贯穿+2','#ef4444','⇶'); } },
    { key: 'maxhp', name: '生命上限 +20', desc: '提高最大生命值 20 点并回满', apply: p => { p.maxHp += 20; p.hp = p.maxHp; pushBuff('maxhp','上限+20','#22c55e','❤'); } },
    { key: 'magnet', name: '吸附范围 +80', desc: '更容易吸到经验宝珠', apply: p => { p.magnet += 80; pushBuff('magnet','磁吸+80','#06b6d4','↯'); } },
  ,
    // Skills acquire/upgrade
    { key: 'skill_blade', name: '环绕刀刃', desc: '获得旋转刀刃，持续割敌', apply: p => { G.skills.blade.owned = true; OWNED.blade = true; } },
    { key: 'skill_blade_2', name: '刀刃强化', desc: '刀刃数量 +2，半径 +16，伤害 +30%', apply: p => { G.skills.blade.count += 2; G.skills.blade.radius += 16; G.skills.blade.dmg *= 1.3; } },
    { key: 'skill_thunder', name: '雷击', desc: '周期性对最近敌人降雷', apply: p => { G.skills.thunder.owned = true; OWNED.thunder = true; } },
    { key: 'skill_thunder_2', name: '雷击强化', desc: '冷却 -45%，伤害 +60%，连锁 +2，范围 +80', apply: p => { G.skills.thunder.cd *= 0.55; G.skills.thunder.dmg *= 1.6; G.skills.thunder.chain = 2; G.skills.thunder.range += 80; } },
    { key: 'skill_field', name: '能量领域', desc: '获得范围持续伤害', apply: p => { G.skills.field.owned = true; OWNED.field = true; } },
    { key: 'skill_field_2', name: '领域扩张', desc: '半径 +30，DPS +40%', apply: p => { G.skills.field.radius += 30; G.skills.field.dps *= 1.4; } },
    { key: 'skill_scatter', name: '散射', desc: '周期性喷射弹幕', apply: p => { G.skills.scatter.owned = true; OWNED.scatter = true; } },
    { key: 'skill_scatter_2', name: '散射强化', desc: '弹丸 +3，冷却 -25%，伤害 +20%', apply: p => { G.skills.scatter.pellets += 3; G.skills.scatter.cd *= 0.75; G.skills.scatter.dmg *= 1.2; } },
    { key: 'skill_shock', name: '冲击波', desc: '周期性扩散环形伤害', apply: p => { G.skills.shockwave.owned = true; OWNED.shockwave = true; } },
    { key: 'skill_shock_2', name: '冲击波强化', desc: '环数 +1，伤害 +40%，最大半径 +60', apply: p => { G.skills.shockwave.rings += 1; G.skills.shockwave.dmg *= 1.4; G.skills.shockwave.maxR += 60; } },
  ];

  function gainExp(amount) {
    G.player.exp += amount;
    while (G.player.exp >= G.player.nextExp) {
      G.player.exp -= G.player.nextExp;
      G.player.lvl += 1;
      G.player.nextExp = Math.floor(G.player.nextExp * 1.4 + 5);
      // show upgrades (3 options)
      showLevelUp();
    }
  }

  function showLevelUp() {
    pauseGame(true);
    ui.upgradeList.innerHTML = '';
    // 根据已拥有技能过滤：若未拥有，则更可能抽到获取卡
    const pool = UPGRADE_POOL.filter(o => {
      if (o.key === 'skill_blade' && OWNED.blade) return false;
      if (o.key === 'skill_thunder' && OWNED.thunder) return false;
      if (o.key === 'skill_field' && OWNED.field) return false;
      if (o.key === 'skill_scatter' && OWNED.scatter) return false;
      if (o.key === 'skill_shock' && OWNED.shockwave) return false;
      return true;
    });
    const filtered = (pool.length ? pool : UPGRADE_POOL).filter(o => canOfferUpgrade(o.key));
    const options = pickN(filtered.length >= 3 ? filtered : UPGRADE_POOL.filter(o=>canOfferUpgrade(o.key)), 3);
    for (const opt of options) {
      const div = document.createElement('button');
      div.className = 'upgrade';
      div.innerHTML = `<h3>${opt.name}</h3><p>${opt.desc}</p>`;
      div.onclick = () => {
        opt.apply(G.player);
        hideModal(ui.levelUpModal);
        pauseGame(false);
      };
      ui.upgradeList.appendChild(div);
    }
    showModal(ui.levelUpModal);
  }

  function pickN(arr, n) {
    const a = [...arr];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a.slice(0, n);
  }

  // Update
  function update(dt) {
    if (!G.running || G.paused) return;

    G.time += dt;

    // difficulty scaling removed per request: keep constant difficulty
    G.difficulty = 1;

    // player move
    let ax = 0, ay = 0;
    if (input.up) ay -= 1; if (input.down) ay += 1; if (input.left) ax -= 1; if (input.right) ax += 1;
    // optional pointer-direction move on touch
    if (input.pointer.active) {
      const dx = input.pointer.x + G.camera.x - G.player.x;
      const dy = input.pointer.y + G.camera.y - G.player.y;
      const len = Math.hypot(dx, dy) || 1;
      ax = dx / len; ay = dy / len;
    }
    const len = Math.hypot(ax, ay) || 1;
    if (len > 0) {
      G.player.x += (ax/len) * G.player.speed * dt;
      G.player.y += (ay/len) * G.player.speed * dt;
    }
    G.player.x = clamp(G.player.x, 0, G.world.w);
    G.player.y = clamp(G.player.y, 0, G.world.h);

    // camera center on player
    const view = { w: VIEW.w, h: VIEW.h };
    G.camera.x = clamp(G.player.x - view.w/2, 0, G.world.w - view.w);
    G.camera.y = clamp(G.player.y - view.h/2, 0, G.world.h - view.h);

    // shooting
    shoot(dt);

    // skills update
    updateSkills(dt);

    // spawn enemies
    spawnEnemy(dt);

    // update enemies toward player（同时对超出极远范围的敌人做轻度回收，避免无穷累积）
    for (const e of G.enemies) {
      const dx = G.player.x - e.x;
      const dy = G.player.y - e.y;
      const L = Math.hypot(dx, dy) || 1;
      const chase = clamp(e.speed, 20, 320);
      e.x += (dx / L) * chase * dt;
      e.y += (dy / L) * chase * dt;
    }

    // bullets (含主武器与散射弹丸)
    for (const b of G.bullets) {
      b.x += b.vx * dt; b.y += b.vy * dt; b.life -= dt;
    }

    // collisions bullet-enemy
    for (const b of G.bullets) {
      if (b.life <= 0) continue;
      for (const e of G.enemies) {
        if (e.hp <= 0) continue;
        const d2 = dist2(b, e);
        const rr = (b.r + e.r) * (b.r + e.r);
        if (d2 <= rr) {
          e.hp -= b.dmg;
          // 溅射伤害
          if (b.splash && b.splash > 0) {
            for (const o of G.enemies) {
              if (o===e || o.hp<=0) continue;
              const d = Math.hypot(o.x - e.x, o.y - e.y);
              if (d <= b.splash) { o.hp -= b.dmg*0.5; if (o.hp<=0){G.kills++; spawnOrb(o.x,o.y,Math.floor(rnd(3,7)));} }
            }
          }
          if (e.hp <= 0) {
            G.kills += 1;
            const expAmt = Math.max(1, Math.round((e.exp || 4) * rnd(0.9, 1.3)));
            spawnOrb(e.x, e.y, expAmt);
            maybeDropItem(e.x, e.y);
            spawnExplosion(e.x, e.y, ENEMY_TYPES[e.type]?.color || '#fff');
          }
          b.pierce -= 1;
          if (b.pierce <= 0) { b.life = 0; break; }
        }
      }
    }

    // enemy collide with player
    for (const e of G.enemies) {
      if (e.hp <= 0) continue;
      const rr = (e.r + G.player.r) * (e.r + G.player.r);
      if (dist2(e, G.player) <= rr) {
        G.player.hp -= 12 * dt * G.difficulty; // dps when touching
        if (G.player.hp <= 0) {
          G.player.hp = 0; gameOver(); return;
        }
      }
    }

    // items pickup
    for (const it of G.items) {
      const rr = (it.r + G.player.r) * (it.r + G.player.r);
      if (dist2(it, G.player) <= rr) {
        ITEM_TYPES[it.type].apply();
        it.type = 'collected';
      }
    }

    // orbs: magnet and pickup
    for (const o of G.orbs) {
      const d2p = dist2(o, G.player);
      if (d2p < G.player.magnet * G.player.magnet) {
        const dx = G.player.x - o.x;
        const dy = G.player.y - o.y;
        const L = Math.hypot(dx, dy) || 1;
        o.x += (dx / L) * 200 * dt;
        o.y += (dy / L) * 200 * dt;
      }
      const rr = (o.r + G.player.r) * (o.r + G.player.r);
      if (d2p <= rr) {
        gainExp(o.amount);
        o.amount = 0; // mark for removal
      }
    }

    // cleanup dead bullets/enemies/orbs and cull offscreen enemies
    G.bullets = G.bullets.filter(b => b.life > 0 && b.x > 0 && b.y > 0 && b.x < G.world.w && b.y < G.world.h);
    G.enemies = G.enemies.filter(e => e.hp > 0 && e.x > -200 && e.y > -200 && e.x < G.world.w + 200 && e.y < G.world.h + 200);
    G.orbs = G.orbs.filter(o => o.amount > 0);
    G.items = G.items.filter(it => it.type !== 'collected');

    // UI
    ui.hpBar.style.width = `${(G.player.hp / G.player.maxHp) * 100}%`;
    ui.hpText.textContent = `${Math.ceil(G.player.hp)}/${G.player.maxHp}`;
    ui.expBar.style.width = `${(G.player.exp / G.player.nextExp) * 100}%`;
    ui.levelText.textContent = `Lv. ${G.player.lvl}`;
    ui.kills.textContent = `Kills ${G.kills}`;
    ui.timer.textContent = formatTime(G.time);
  }

  function formatTime(t) {
    const m = Math.floor(t / 60); const s = Math.floor(t % 60);
    return `${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}`;
  }

  // Skills update
  function updateSkills(dt) {
    const S = G.skills;
    const P = G.player;

    // 环绕刀刃：若拥有，按角速度旋转，触碰即伤害
    if (S.blade.owned) {
      S.blade._angle = (S.blade._angle || 0) + S.blade.speed * dt;
      // 与敌人判定
      const cnt = S.blade.count;
      for (const e of G.enemies) {
        if (e.hp <= 0) continue;
        for (let i = 0; i < cnt; i++) {
          const a = S.blade._angle + i * (Math.PI*2/cnt);
          const bx = P.x + Math.cos(a) * S.blade.radius;
          const by = P.y + Math.sin(a) * S.blade.radius;
          const rr = (e.r + 8) * (e.r + 8);
          if ((e.x - bx)*(e.x - bx) + (e.y - by)*(e.y - by) <= rr) {
            applyDamage(e, S.blade.dmg * dt); // 刀刃为持续伤害
          }
        }
      }
    }

    // 雷击：定时对最近目标落雷
    if (S.thunder.owned) {
      S.thunder.last -= dt;
      if (S.thunder.last <= 0) {
        const hitList = [];
        let current = nearestEnemyInRange(P, S.thunder.range);
        let chains = 1 + (S.thunder.chain||0);
        while (current && chains>0) {
          applyDamage(current, S.thunder.dmg);
          hitList.push(current);
          chains--;
          // 下一个目标：离当前最近，且未命中过
          let next=null, best=Infinity;
          for (const e of G.enemies) {
            if (e.hp<=0 || hitList.includes(e)) continue;
            const d2 = dist2(current, e);
            if (d2 < best && d2 <= S.thunder.range*S.thunder.range) { best = d2; next = e; }
          }
          current = next;
        }
        if (hitList.length) {
          const last = hitList[hitList.length-1];
          S.thunder._fx = { x: last.x, y: last.y, t: 0.2 };
          sfxSkill();
        }
        S.thunder.last = S.thunder.cd;
      }
      if (S.thunder._fx) {
        S.thunder._fx.t -= dt; if (S.thunder._fx.t <= 0) S.thunder._fx = null;
      }
    }

    // 能量领域：范围持续伤害
    if (S.field.owned) {
      for (const e of G.enemies) {
        if (e.hp <= 0) continue;
        const d2p = dist2(e, P);
        if (d2p <= S.field.radius * S.field.radius) {
          applyDamage(e, S.field.dps * dt);
        }
      }
    }

    // 散射：以玩家朝向随机方向喷射弹丸（BUFF：强化感更强）
    if (S.scatter.owned) {
      S.scatter.last -= dt;
      if (S.scatter.last <= 0) {
        const baseAngle = Math.random() * Math.PI * 2;
        for (let i = 0; i < S.scatter.pellets; i++) {
          const a = baseAngle + (Math.random()-0.5) * S.scatter.spread;
          const vx = Math.cos(a) * 360;
          const vy = Math.sin(a) * 360;
          G.bullets.push({ x: P.x, y: P.y, r: 3.2, vx, vy, dmg: S.scatter.dmg*1.2, pierce: 1, life: 1.25 });
          sfxShoot();
        }
        S.scatter.last = S.scatter.cd;
      }
    }

    // 冲击波：从玩家向外扩散的环形伤害
    if (S.shockwave.owned) {
      S.shockwave.last -= dt;
      if (S.shockwave.last <= 0) {
        S.shockwave.time = 0.6; // 动画持续
        S.shockwave.last = S.shockwave.cd;
        sfxSkill();
      }
      if (S.shockwave.time > 0) {
        S.shockwave.time -= dt;
        const progress = 1 - S.shockwave.time / 0.6;
        for (let r = 0; r < S.shockwave.rings; r++) {
          const rad = (progress + r*0.12) * S.shockwave.maxR;
          // 判定：敌人与圆环距离 < 宽度/2
          for (const e of G.enemies) {
            if (e.hp <= 0) continue;
            const d = Math.hypot(e.x - P.x, e.y - P.y);
            if (Math.abs(d - rad) < S.shockwave.width/2) {
              applyDamage(e, S.shockwave.dmg * dt);
            }
          }
        }
      }
    }
  }

  function nearestEnemyInRange(p, range) {
    let best = null; let bestD2 = range*range;
    for (const e of G.enemies) {
      if (e.hp <= 0) continue;
      const d2 = dist2(p, e);
      if (d2 < bestD2) { bestD2 = d2; best = e; }
    }
    return best;
  }

  // Render
  function render() {
    // clear
    ctx.clearRect(0, 0, VIEW.w, VIEW.h);

    // draw background grid parallax
    const grid = 48;
    ctx.save();
    ctx.translate(-G.camera.x % grid, -G.camera.y % grid);
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 1;
    for (let x = -grid; x < VIEW.w + grid; x += grid) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, canvas.height); ctx.stroke();
    }
    for (let y = -grid; y < VIEW.h + grid; y += grid) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(canvas.width, y); ctx.stroke();
    }
    ctx.restore();

    // world bounds shadow
    ctx.save();
    ctx.strokeStyle = 'rgba(90,200,250,.25)';
    ctx.lineWidth = 2;
    ctx.strokeRect(-G.camera.x, -G.camera.y, G.world.w, G.world.h);
    // vignette edges
    const grd = ctx.createRadialGradient(VIEW.w/2, VIEW.h/2, Math.min(VIEW.w, VIEW.h)*0.2, VIEW.w/2, VIEW.h/2, Math.max(VIEW.w, VIEW.h)*0.7);
    grd.addColorStop(0, 'rgba(0,0,0,0)');
    grd.addColorStop(1, 'rgba(0,0,0,0.25)');
    ctx.fillStyle = grd; ctx.fillRect(0,0,VIEW.w,VIEW.h);
    ctx.restore();

    // player as a meaningful sprite: a tiny ship (triangle) with direction
    const px = G.player.x - G.camera.x;
    const py = G.player.y - G.camera.y;
    drawShip(px, py, G.player.dirAngle || 0, 14, '#60a5fa');
    drawRing(px, py, G.player.magnet, 'rgba(96,165,250,.08)');

    // skill visuals
    drawSkills(px, py);


    // enemies as meaningful sprites
    for (const e of G.enemies) {
      const ex = e.x - G.camera.x, ey = e.y - G.camera.y;
      drawEnemy(ex, ey, e);
      // 敌人血条（短小，不干扰战斗）
      const w = 18, h = 3;
      const hpPct = clamp(e.hp / e.maxHp, 0, 1);
      ctx.save();
      ctx.translate(ex - w/2, ey - e.r - 8);
      ctx.fillStyle = 'rgba(0,0,0,.35)';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#22c55e';
      ctx.fillRect(0, 0, w * hpPct, h);
      ctx.strokeStyle = 'rgba(255,255,255,.25)';
      ctx.lineWidth = 0.5;
      ctx.strokeRect(0, 0, w, h);
      ctx.restore();
    }

    // bullets (含主武器与散射弹丸)
    for (const b of G.bullets) {
      drawCircle(b.x - G.camera.x, b.y - G.camera.y, b.r, '#93c5fd');
    }

    // items（带图标）
    for (const it of G.items) {
      drawCircle(it.x - G.camera.x, it.y - G.camera.y, it.r, it.color || '#fff');
      if (ITEM_TYPES[it.type]?.icon) {
        ctx.save();
        ctx.fillStyle = '#000';
        ctx.font = '12px system-ui';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(ITEM_TYPES[it.type].icon, it.x - G.camera.x, it.y - G.camera.y + 0.5);
        ctx.restore();
      }
    }

    // orbs
    for (const o of G.orbs) {
      drawCircle(o.x - G.camera.x, o.y - G.camera.y, o.r, o.color || '#34d399');
    }
  }

  function drawShip(x, y, angle, size, color) {
    ctx.save();
    ctx.translate(x, y); ctx.rotate(angle);
    ctx.fillStyle = color; ctx.strokeStyle = 'rgba(255,255,255,.2)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(size, 0);
    ctx.lineTo(-size*0.6, size*0.55);
    ctx.lineTo(-size*0.3, 0);
    ctx.lineTo(-size*0.6, -size*0.55);
    ctx.closePath();
    ctx.fill(); ctx.stroke();
    // cockpit glow
    ctx.beginPath(); ctx.arc(size*0.2, 0, 3, 0, Math.PI*2); ctx.fillStyle = '#93c5fd'; ctx.fill();
    ctx.restore();
  }

  function drawCircle(x, y, r, color, withGlow=false) {
    ctx.save();
    if (withGlow) {
      ctx.shadowColor = color; ctx.shadowBlur = 18;
    }
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI*2); ctx.fill();
    ctx.restore();
  }
  function drawSkills(px, py) {
    const S = G.skills;
    const P = G.player;

    // 环绕刀刃
    if (S.blade.owned) {
      const cnt = S.blade.count;
      for (let i = 0; i < cnt; i++) {
        const a = (S.blade._angle || 0) + i * (Math.PI*2/cnt);
        const x = px + Math.cos(a) * S.blade.radius;
        const y = py + Math.sin(a) * S.blade.radius;
        drawCircle(x, y, 6, '#fbbf24', true);
      }
    }

    // 雷击特效
    if (S.thunder._fx) {
      const x = S.thunder._fx.x - G.camera.x;
      const y = S.thunder._fx.y - G.camera.y;
      ctx.save();
      ctx.strokeStyle = '#a78bfa';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(x, y - 40);
      ctx.lineTo(x + 3, y + 22);
      ctx.lineTo(x - 3, y + 30);
      ctx.stroke();
      ctx.restore();
    }

    // 能量领域显示
    if (S.field.owned) {
      drawRing(px, py, S.field.radius, 'rgba(59,130,246,.25)');
    }

    // 冲击波显示
    if (S.shockwave.time > 0) {
      const progress = 1 - S.shockwave.time / 0.6;
      for (let r = 0; r < S.shockwave.rings; r++) {
        const rad = (progress + r*0.12) * S.shockwave.maxR;
        drawRing(px, py, rad, 'rgba(250,204,21,.35)');
      }
    }
  }

  function drawEnemy(x, y, e) {
    ctx.save();
    const t = e.type;
    if (t === 'grunt') {
      // beetle-like
      ctx.fillStyle = ENEMY_TYPES[t].color; ctx.strokeStyle = 'rgba(0,0,0,.4)';
      ctx.beginPath(); ctx.ellipse(x, y, e.r, e.r*0.75, 0, 0, Math.PI*2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#000'; ctx.fillRect(x-3, y-2, 2, 2); ctx.fillRect(x+1, y-2, 2, 2);
    } else if (t === 'runner') {
      // hornet
      ctx.fillStyle = ENEMY_TYPES[t].color;
      ctx.beginPath(); ctx.moveTo(x+e.r, y); ctx.lineTo(x-e.r*0.6, y-e.r*0.5); ctx.lineTo(x-e.r*0.6, y+e.r*0.5); ctx.closePath(); ctx.fill();
    } else if (t === 'brute') {
      // golem
      ctx.fillStyle = ENEMY_TYPES[t].color; ctx.strokeStyle = 'rgba(0,0,0,.5)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.rect(x-e.r, y-e.r, e.r*2, e.r*2); ctx.fill(); ctx.stroke();
    } else if (t === 'elite') {
      // drone
      ctx.strokeStyle = ENEMY_TYPES[t].color; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(x, y, e.r-2, 0, Math.PI*2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x-6,y); ctx.lineTo(x+6,y); ctx.moveTo(x,y-6); ctx.lineTo(x,y+6); ctx.stroke();
    } else {
      drawCircle(x, y, e.r, ENEMY_TYPES[e.type]?.color || '#ef4444');
    }
    ctx.restore();
  }

  function spawnExplosion(x, y, color) {
    // ring burst + fragments
    for (let i=0;i<14;i++) {
      const a = Math.random()*Math.PI*2;
      const s = rnd(60, 180);
      G.particles.push({ x, y, vx: Math.cos(a)*s, vy: Math.sin(a)*s, r: rnd(2,4), color, life: 0.4, maxLife: 0.4 });
    }
    // inner flash
    G.particles.push({ x, y, vx:0, vy:0, r: 10, color: 'rgba(255,255,255,0.9)', life: 0.08, maxLife: 0.08 });
  }

  function drawRing(x, y, r, color) {
    ctx.save();
    ctx.strokeStyle = color; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI*2); ctx.stroke();
    ctx.restore();
  }

  // Game loop
  function loop(now) {
    const dt = Math.min(0.033, (now - G.lastFrame) / 1000);
    G.lastFrame = now;
    update(dt);
    render();
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);

  // Pause / GameOver
  function togglePause() { pauseGame(!G.paused); }
  function pauseGame(p) {
    G.paused = p; ui.pauseBtn.textContent = p ? '继续' : '暂停';
  }
  ui.pauseBtn.addEventListener('click', togglePause);

  // Audio simple system
  const audio = {
    enabled: true,
    bgm: null,
    ctx: null,
  };

  const soundBtn = document.getElementById('soundBtn');
  if (soundBtn) {
    soundBtn.addEventListener('click', () => {
      audio.enabled = !audio.enabled;
      soundBtn.textContent = audio.enabled ? '🔊' : '🔇';
      if (audio.enabled) startBGM8bit(); else stopBGM8bit();
    });
  }
  // 首次用户交互自动尝试启动 BGM（兼容浏览器自动播放限制）
  const tryStart = () => { if (audio.enabled) startBGM8bit(); window.removeEventListener('pointerdown', tryStart); window.removeEventListener('keydown', tryStart); };
  window.addEventListener('pointerdown', tryStart);
  window.addEventListener('keydown', tryStart);

  function ensureAudioCtx() {
    if (!audio.ctx) audio.ctx = new (window.AudioContext || window.webkitAudioContext)();
    if (audio.ctx.state === 'suspended') audio.ctx.resume();
    return audio.ctx;
  }
  function playBeep(freq = 440, duration = 0.08, type = 'sine', gain = 0.03) {
    // fallback simple beep
    if (!audio.enabled) return;
    const ctxA = ensureAudioCtx();
    const osc = ctxA.createOscillator();
    const g = ctxA.createGain();
    osc.type = type; osc.frequency.value = freq;
    g.gain.setValueAtTime(gain, ctxA.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, ctxA.currentTime + duration);
    osc.connect(g).connect(ctxA.destination);
    osc.start(); osc.stop(ctxA.currentTime + duration);
  }
  // 更动听的事件音效（合成）
  function sfxShoot() { // 短促电子射击
    if (!audio.enabled) return; const ctxA = ensureAudioCtx();
    const o = ctxA.createOscillator(); o.type = 'square'; o.frequency.setValueAtTime(880, ctxA.currentTime);
    const g = ctxA.createGain(); g.gain.setValueAtTime(0.08, ctxA.currentTime);
    o.frequency.exponentialRampToValueAtTime(440, ctxA.currentTime + 0.05);
    g.gain.exponentialRampToValueAtTime(0.0001, ctxA.currentTime + 0.06);
    o.connect(g).connect(ctxA.destination); o.start(); o.stop(ctxA.currentTime + 0.07);
  }
  function sfxHit() { // 命中
    if (!audio.enabled) return; const ctxA = ensureAudioCtx();
    const o = ctxA.createOscillator(); o.type = 'triangle'; o.frequency.value = 740;
    const g = ctxA.createGain(); g.gain.setValueAtTime(0.05, ctxA.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, ctxA.currentTime + 0.05);
    o.connect(g).connect(ctxA.destination); o.start(); o.stop(ctxA.currentTime + 0.05);
  }
  function sfxKill() { // 击杀
    if (!audio.enabled) return; const ctxA = ensureAudioCtx();
    const o = ctxA.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 220;
    const g = ctxA.createGain(); g.gain.setValueAtTime(0.07, ctxA.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, ctxA.currentTime + 0.12);
    o.connect(g).connect(ctxA.destination); o.start(); o.stop(ctxA.currentTime + 0.12);
  }
  function sfxSkill() { // 技能触发
    if (!audio.enabled) return; const ctxA = ensureAudioCtx();
    const o = ctxA.createOscillator(); o.type = 'sine'; o.frequency.value = 600;
    const g = ctxA.createGain(); g.gain.setValueAtTime(0.06, ctxA.currentTime);
    o.frequency.exponentialRampToValueAtTime(1200, ctxA.currentTime + 0.1);
    g.gain.exponentialRampToValueAtTime(0.0001, ctxA.currentTime + 0.12);
    o.connect(g).connect(ctxA.destination); o.start(); o.stop(ctxA.currentTime + 0.13);
  }

  // 复古合成（8-bit风格）背景音乐：双方波琶音 + 三角低音 + 简单节拍
  function startBGM8bit() {
    if (!audio.enabled) return;
    const ctxA = ensureAudioCtx();
    if (audio.bgm) return;

    const master = ctxA.createGain(); master.gain.value = 0.05; master.connect(ctxA.destination);

    // 创建方波 PeriodicWave（占空比 25%）
    function createPulseOsc(freq) {
      const real = new Float32Array(2);
      const imag = new Float32Array(2);
      // 简化：使用基础谐波模拟脉冲
      real[0] = 0; imag[0] = 0;
      real[1] = 1; imag[1] = 0;
      const wave = ctxA.createPeriodicWave(real, imag);
      const o = ctxA.createOscillator();
      o.setPeriodicWave(wave); o.frequency.value = freq;
      return o;
    }

    const tempo = 120; // BPM
    const stepMs = 60000 / (tempo * 2); // 8分音符
    // A小调音阶（A4为440Hz）
    const A4 = 440;
    const scale = [A4, A4*Math.pow(2,3/12), A4*Math.pow(2,7/12), A4*2]; // A, C, E, A
    let step = 0;

    // 两个方波 lead
    const leadG = ctxA.createGain(); leadG.gain.value = 0.06; leadG.connect(master);
    const lead1 = createPulseOsc(scale[0]);
    const lead2 = createPulseOsc(scale[2]);
    lead1.connect(leadG); lead2.connect(leadG);
    lead1.start(); lead2.start();

    // 低音三角
    const bass = ctxA.createOscillator(); bass.type = 'triangle'; bass.frequency.value = A4/2;
    const bassG = ctxA.createGain(); bassG.gain.value = 0.05; bass.connect(bassG).connect(master); bass.start();

    // 简易节拍（噪声模拟 hi-hat）
    const hatG = ctxA.createGain(); hatG.gain.value = 0.02; hatG.connect(master);
    function triggerHat() {
      const buffer = ctxA.createBuffer(1, ctxA.sampleRate * 0.05, ctxA.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i=0; i<data.length; i++) data[i] = (Math.random()*2-1) * (1 - i/data.length);
      const src = ctxA.createBufferSource(); src.buffer = buffer;
      const f = ctxA.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 4000;
      src.connect(f).connect(hatG);
      src.start();
    }

    const timer = setInterval(() => {
      // 琶音循环
      step = (step + 1) % 16;
      const idx = [0,1,2,1][step % 4];
      const idx2 = [2,1,0,1][step % 4];
      lead1.frequency.setValueAtTime(scale[idx], ctxA.currentTime);
      lead2.frequency.setValueAtTime(scale[idx2], ctxA.currentTime);
      // 每拍触发 hi-hat
      triggerHat();
      // 低音在偶数步跳动
      if (step % 2 === 0) bass.frequency.setValueAtTime(A4/2 * (step%4===0?1:0.75), ctxA.currentTime);
    }, stepMs);

    audio.bgm = {
      stop: () => {
        clearInterval(timer);
        try { lead1.stop(); lead2.stop(); bass.stop(); } catch(e) {}
      }
    };
  }
  function stopBGM8bit() {
    if (!audio.bgm) return; audio.bgm.stop(); audio.bgm = null;
  }
  // 电子背景（复古 8-bit 已默认，去掉备用方案）
  // 移除老的 BGM 方案，统一使用 8-bit 背景音

  // hook events to play sfx
  const _applyDamage = applyDamage;
  applyDamage = function(e, dmg) {
    const prev = e.hp;
    _applyDamage(e, dmg);
    if (!audio.enabled) return;
    if (e.hp <= 0 && prev > 0) sfxKill(); // 击杀
    else sfxHit(); // 命中
  }

  function gameOver() {
    G.running = false; pauseGame(true);
    ui.resultText.textContent = `存活时间 ${formatTime(G.time)} · 击败 ${G.kills} 敌人 · 等级 ${G.player.lvl}`;
    showModal(ui.gameOverModal);
    playBeep(120, 0.2, 'sawtooth', 0.06);
  }

  ui.restartBtn.addEventListener('click', () => { resetGame(); });
  ui.shareBtn.addEventListener('click', async () => {
    const text = `我在幸存者MVP中存活 ${formatTime(G.time)}，击败 ${G.kills}，等级 ${G.player.lvl}！`;
    try {
      await navigator.share?.({ title: '幸存者MVP战绩', text });
    } catch (e) {
      navigator.clipboard?.writeText(text);
      alert('已复制战绩到剪贴板');
    }
  });

  // Modals helpers
  function showModal(el) { el.classList.remove('hidden'); }
  function hideModal(el) { el.classList.add('hidden'); }

})();
