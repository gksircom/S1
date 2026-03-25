/* ============================================================
   GANIT GURU FINAL - Logic Fix (No Over-Scoring 12/10)
   ============================================================ */

const Logic = (() => {
  let user = {
    name: 'Guest', score: 0, totalPlayTime: 0,
    sessionStartTime: Date.now(),
    games: { pahada: { level: 1, stats: {} }, varg: { level: 1, stats: {} }, vargmool: { level: 1, stats: {} } }
  };

  let game = {
    active: false, mode: '', diff: 'easy', timeLimit: 10, timeLeft: 10,
    interval: null, hearts: 5, qCount: 0, correctCount: 0, mistakes: 0,
    currentQ: null, pool: [], repeatQueue: [], answered: false
  };

  // --- DB ENGINE ---
  const dbName = "GanitGuruDB_Final";
  const dbSave = async () => {
    const now = Date.now();
    const diff = Math.floor((now - user.sessionStartTime) / 1000);
    user.totalPlayTime += diff; user.sessionStartTime = now;
    try {
      const db = await initDB();
      db.transaction("userdata", "readwrite").objectStore("userdata").put({ id: "current_user", ...user });
      localStorage.setItem("gg_v2_backup", JSON.stringify(user));
    } catch (e) {}
  };
  const initDB = () => new Promise((res, rej) => {
    const r = indexedDB.open(dbName, 1);
    r.onupgradeneeded = (e) => e.target.result.createObjectStore("userdata", { keyPath: "id" });
    r.onsuccess = (e) => res(e.target.result); r.onerror = e => rej(e);
  });
  const dbLoad = async () => {
    try {
      const db = await initDB();
      return new Promise(res => {
        db.transaction("userdata").objectStore("userdata").get("current_user").onsuccess = (e) => {
          if (e.target.result) { user = { ...user, ...e.target.result }; user.sessionStartTime = Date.now(); res(true); }
          else { const b = localStorage.getItem("gg_v2_backup"); if (b) { user = JSON.parse(b); user.sessionStartTime = Date.now(); res(true); } else res(false); }
        };
      });
    } catch (e) { return false; }
  };

  // AUDIO
  const sfx = {
    ctx: null, init() { if(!this.ctx) this.ctx = new (window.AudioContext || window.webkitAudioContext)(); },
    play(f, d, t='sine', v=0.1) {
      if(!this.ctx) return; if(this.ctx.state === 'suspended') this.ctx.resume();
      const o=this.ctx.createOscillator(); const g=this.ctx.createGain(); o.connect(g); g.connect(this.ctx.destination);
      o.type=t; o.frequency.setValueAtTime(f, this.ctx.currentTime);
      g.gain.setValueAtTime(v, this.ctx.currentTime); g.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime+d);
      o.start(); o.stop(this.ctx.currentTime+d);
    },
    tick() { this.play(800, 0.05, 'square', 0.05); },
    correct() { this.play(523, 0.1); setTimeout(()=>this.play(659, 0.2), 100); },
    wrong() { this.play(200, 0.15, 'sawtooth'); },
    level() { [523, 587, 659, 698, 784].forEach((f, i)=>setTimeout(()=>this.play(f, 0.15), i*100)); }
  };

  const UI = {
    showScreen(id) {
       document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
       const sc = document.getElementById(id); if (sc) sc.classList.add('active');
       if (id === 'screen-dashboard') this.updateDash();
       if (id === 'screen-analytics') this.renderAnalytics();
       if (id === 'screen-mistakes') this.renderMistakes();
    },
    updateDash() {
       document.getElementById('d-name').textContent = user.name;
       document.getElementById('d-avatar').textContent = user.name[0]?.toUpperCase() || '?';
       const lvls = user.games;
       document.getElementById('p-lvl-pahada').textContent = lvls.pahada.level;
       document.getElementById('p-lvl-varg').textContent = lvls.varg.level;
       document.getElementById('p-lvl-vargmool').textContent = lvls.vargmool.level;
       const total = user.totalPlayTime + Math.floor((Date.now() - user.sessionStartTime)/1000);
       document.getElementById('session-time-text').textContent = `${Math.floor(total/60)}m ${total%60}s`;
    },
    renderAnalytics() {
       const grid = document.getElementById('analytics-grid'); grid.innerHTML = '';
       const stats = user.games.pahada.stats; let mastered = 0;
       for(let t=2; t<=50; t++) {
          let count = 0;
          for(let m=2; m<=10; m++) { const s=stats[`${t}x${m}`]; if(s && (s.bt < 2 || s.c >= 2)) count++; }
          const tile = document.createElement('div'); tile.className = `m-tile ${count===9?'mastered':count>0?'learning':'new'}`;
          if(count===9) mastered++; tile.innerHTML = `<span>${t}</span><small>${count}/9</small>`; grid.appendChild(tile);
       }
       document.getElementById('best-stat').textContent = mastered;
    },
    renderMistakes() {
       const box = document.getElementById('mistakes-book-list'); box.innerHTML='';
       const entries = Object.entries(user.games.pahada.stats).filter(e => e[1].w > 0).sort((a,b)=>b[1].w - a[1].w);
       if(entries.length===0) { box.innerHTML='<div class="glass-card p-24 text-center">🏆 कोई गलती नहीं!</div>'; return; }
       entries.forEach(([k,s]) => {
         const d=document.createElement('div'); d.className='mistake-card';
         d.innerHTML=`<div><span class="mi-title font-eczar">${k.replace('x',' × ')} = ${Logic.keyToAns(k)}</span><span class="mi-best">Speed: ${s.bt===9.9?'N/A':s.bt.toFixed(2)+'s'}</span></div><div class="mi-errs"><label>गलतियाँ</label><span>${s.w}</span></div>`;
         box.appendChild(d);
       });
    },
    toast(m) { const t=document.createElement('div'); t.className='toast'; t.textContent=m; document.body.appendChild(t); setTimeout(()=>t.classList.add('active'),10); setTimeout(()=>{t.classList.remove('active');setTimeout(()=>t.remove(),400)},2000); }
  };

  const nextQ = () => {
    // Check if we mastered ALL 10 unique questions from pool
    const passedUnique = game.pool.filter(q => q.passed).length;
    if (passedUnique >= 10 && game.repeatQueue.length === 0) {
       endGame(game.mistakes === 0); return; 
    }
    if (game.repeatQueue.length > 0 && (game.qCount >= game.pool.length || Math.random() < 0.3)) {
       game.currentQ = game.repeatQueue.shift();
    } else if (game.qCount < game.pool.length) {
       game.currentQ = game.pool[game.qCount++];
    } else {
       game.currentQ = game.repeatQueue.shift();
    }
    if(!game.currentQ) { endGame(game.mistakes === 0); return; }
    renderQ();
  };

  const renderQ = () => {
    game.answered = false; const sc = document.getElementById('screen-game');
    sc.innerHTML = `
      <div id="game-fx-overlay" class="fx-overlay hidden"></div>
      <div class="game-top">
        <button class="btn-quit" onclick="Logic.quitGame()">बंद (X)</button>
        <div class="timer-area">
          <div class="timer-bar-wrap"><div id="timer-bar" class="timer-bar" style="width:100%"></div></div>
          <span id="timer-text">${game.timeLimit.toFixed(1)}</span>
        </div>
        <div class="hearts-row">${'❤'.repeat(game.hearts)}${'🖤'.repeat(5-game.hearts)}</div>
      </div>
      <div class="game-body">
        <div id="speed-feedback" class="speed-label" style="color:var(--gold)">पहले सोचें... 🧘</div>
        <div class="question-container glass-card"><h2>${game.currentQ.q} = ?</h2></div>
        <div class="options-grid" id="game-opts" style="visibility:hidden"></div>
      </div>`;
    setTimeout(() => {
       const disp = document.getElementById('game-opts'); if(!disp) return;
       disp.style.visibility = 'visible';
       document.getElementById('speed-feedback').textContent = "जवाब दें! ⚡";
       document.getElementById('speed-feedback').style.color = "var(--primary)";
       renderOptions(game.currentQ.a); startTimer();
    }, 1000);
  };

  const renderOptions = (ans) => {
    const opts = new Set([ans]); while(opts.size < 6) { let o=ans + (Math.floor(Math.random()*11)-5); if(o>0 && o!==ans) opts.add(o); }
    const grid = document.getElementById('game-opts');
    Logic.shuffle([...opts]).forEach(o => {
      const b=document.createElement('button'); b.className='ans-opt'; b.textContent=o;
      b.onclick=(e)=>checkAns(o, e.target); grid.appendChild(b);
    });
  };

  const startTimer = () => {
    clearInterval(game.interval); game.timeLeft = game.timeLimit;
    game.interval = setInterval(() => {
       game.timeLeft -= 0.1; if(game.timeLeft <= 0) checkAns(-1, null);
       const bar=document.getElementById('timer-bar'); const txt=document.getElementById('timer-text');
       if(bar) bar.style.width = (game.timeLeft/game.timeLimit*100)+'%';
       if(txt) txt.textContent = Math.max(0, game.timeLeft).toFixed(1);
       if(game.timeLeft < 2) sfx.tick();
    }, 100);
  };

  const checkAns = (val, btn) => {
    if(game.answered) return; game.answered = true; clearInterval(game.interval);
    const correct = game.currentQ.a; const stats = user.games[game.mode].stats;
    const key = game.currentQ.k; const timeTaken = game.timeLimit - game.timeLeft;
    if(!stats[key]) stats[key] = { c:0, w:0, bt:9.9 };
    const s = stats[key]; const fx = document.getElementById('game-fx-overlay');
    fx.classList.remove('hidden', 'green', 'red');

    if (val === correct) {
       sfx.correct(); 
       if(!game.currentQ.passed) { game.correctCount++; game.currentQ.passed = true; }
       s.c++; if(timeTaken < s.bt) s.bt = timeTaken;
       fx.classList.add('green'); fx.textContent='✅'; if(btn) btn.classList.add('correct');
       if(!(s.bt < 2 || s.c >= 2)) game.repeatQueue.push(game.currentQ);
    } else {
       sfx.wrong(); game.hearts--; s.w++; game.mistakes++;
       fx.classList.add('red'); fx.textContent='❌'; if(btn) btn.classList.add('wrong');
       game.repeatQueue.push(game.currentQ); Logic.shuffle(game.repeatQueue);
    }
    dbSave();
    setTimeout(() => { if(game.hearts <= 0) endGame(false); else nextQ(); }, 800);
  };

  const endGame = (win) => {
    clearInterval(game.interval); game.active = false;
    const perfect = win && (game.correctCount === 10);
    if(perfect) { user.games[game.mode].level++; sfx.level(); }
    dbSave();
    UI.showScreen('screen-results');
    document.getElementById('screen-results').innerHTML = `
      <div class="full-centered">
        <div class="glass-card" style="text-align:center">
          <div style="font-size:5rem">${perfect ? '🏆' : '⚠️'}</div>
          <h2 class="font-eczar">${perfect ? 'अद्भुत! लेवल पार' : 'प्रयास करें (10/10 चाहिए)'}</h2>
          <div class="rs-box" style="margin:20px 0; background:#f8f9fa; padding:15px; border-radius:15px">
             <span style="font-size:2.2rem; font-weight:800; color:var(--primary)">${game.correctCount}/10</span><br><label style="font-size:0.8rem; font-weight:800">सही जवाब</label>
          </div>
          <button class="btn-3d btn-primary" onclick="UI.showScreen('screen-dashboard')">ठीक है</button>
        </div>
      </div>`;
  };

  const generatePool = () => {
    const list = []; const lvl = user.games[game.mode].level;
    if(game.mode === 'pahada') { const t=lvl+1; for(let m=1;m<=10;m++) list.push({ q:`${t} × ${m}`, a:t*m, k:`${t}x${m}`, passed:false }); }
    else if(game.mode === 'varg') { const i=lvl+1; list.push({ q:`${i}²`, a:i*i, k:`sq${i}`, passed:false }); for(let x=2;x<=11;x++) if(x!==i) list.push({ q:`${x}²`, a:x*x, k:`sq${x}`, passed:false }); }
    else { const i=lvl+1; list.push({ q:`√${i*i}`, a:i, k:`sqrt${i*i}`, passed:false }); for(let x=2;x<=11;x++) if(x!==i) list.push({ q:`√${x*x}`, a:x, k:`sqrt${x*x}`, passed:false }); }
    game.pool = Logic.shuffle(list).slice(0, 10);
  };

  return {
    saveUser: () => { const v=document.getElementById('p-name').value.trim(); if(!v){ UI.toast("नाम लिखें!"); return; } user.name=v; user.sessionStartTime=Date.now(); dbSave(); sfx.init(); UI.showScreen('screen-dashboard'); },
    selectGame: (m) => { game.mode=m; UI.showScreen('screen-difficulty'); },
    startGame: (d) => { game.diff=d; game.timeLimit=d==='easy'?10:d==='hard'?5:3; game.hearts=5; game.qCount=0; game.correctCount=0; game.mistakes=0; game.repeatQueue=[]; game.active=true; generatePool(); UI.showScreen('screen-game'); nextQ(); },
    quitGame() { clearInterval(game.interval); UI.showScreen('screen-dashboard'); },
    generateCertificate: () => {
       document.getElementById('cert-name').textContent = user.name;
       const t = user.totalPlayTime + Math.floor((Date.now() - user.sessionStartTime)/1000);
       document.getElementById('cert-time').textContent = `${Math.floor(t/60)}m ${t%60}s`;
       document.getElementById('cert-details').textContent = `Tables: Lvl ${user.games.pahada.level} | Squares: Lvl ${user.games.varg.level}`;
       document.getElementById('cert-date').textContent = new Date().toLocaleDateString('hi-IN');
       const bc = document.getElementById('cert-barcode'); bc.innerHTML = '';
       for(let i=0; i<45; i++) { const b=document.createElement('div'); b.className='bbar'; b.style.width=(Math.floor(Math.random()*3)+1)+'px'; b.style.height='100%'; bc.appendChild(b); }
       UI.showScreen('screen-certificate');
    },
    downloadCertificate: () => html2canvas(document.getElementById('certificate-capture'), { scale:2 }).then(c => { const l=document.createElement('a'); l.download=`Cert_${user.name}.png`; l.href=c.toDataURL(); l.click(); }),
    shuffle: (a) => { let arr = [...a]; for(let i=arr.length-1; i>0; i--){ const j=Math.floor(Math.random()*(i+1)); [arr[i],arr[j]]=[arr[j],arr[i]]; } return arr; },
    keyToAns: (k) => { if(k.includes('x')) return eval(k.replace('x','*')); if(k.startsWith('sq')) return Math.pow(parseInt(k.replace('sq','')),2); if(k.startsWith('sqrt')) return Math.sqrt(parseInt(k.replace('sqrt',''))); return 0; },
    dbLoad, UI
  };
})();

window.Logic = Logic; window.UI = Logic.UI;
window.onload = async () => { if(await Logic.dbLoad()) { setInterval(()=>Logic.UI.updateDash(), 1000); Logic.UI.showScreen('screen-dashboard'); } else Logic.UI.showScreen('screen-onboarding'); };
