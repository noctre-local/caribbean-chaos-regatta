// Contrôles hybrides : clavier PC (ZQSD/flèches via e.code, compatible AZERTY)
// + joystick tactile virtuel et boutons d'action mobiles.

export class Controls {
  constructor() {
    this.keys = new Set();
    this.state = { steer: 0, throttle: 0, turbo: false, trim: 0.65 };
    this.jumpQueued = false;
    this.hornQueued = false;
    this.touchSteer = 0;
    this.touchThrottle = 0;
    this.touchTurbo = false;
    this.wheelSteer = 0;
    this.trim = 0.65;
    this._bindKeyboard();
    this._bindTouch();
    this._bindWheel();
  }

  _bindKeyboard() {
    window.addEventListener('keydown', (e) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
      this.keys.add(e.code);
      if (e.code === 'Space' && !e.repeat) this.jumpQueued = true;
      if ((e.code === 'KeyH' || e.code === 'KeyB') && !e.repeat) this.hornQueued = true;
      this._detectTouch = this._detectTouch; // noop : le tactile est détecté au premier touchstart
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
  }

  _bindTouch() {
    const joy = document.getElementById('joystick');
    const nub = document.getElementById('joystickNub');
    if (joy && nub) {
      let activeId = null;
      const radius = 42;
      const setFromEvent = (e) => {
        const rect = joy.getBoundingClientRect();
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;
        let dx = e.clientX - cx;
        let dy = e.clientY - cy;
        const len = Math.hypot(dx, dy);
        if (len > radius) { dx = dx / len * radius; dy = dy / len * radius; }
        nub.style.transform = `translate(${dx}px, ${dy}px)`;
        this.touchSteer = dx / radius;
        this.touchThrottle = -dy / radius;
      };
      const reset = () => {
        activeId = null;
        nub.style.transform = 'translate(0px, 0px)';
        this.touchSteer = 0; this.touchThrottle = 0;
      };
      joy.addEventListener('pointerdown', (e) => {
        activeId = e.pointerId;
        joy.setPointerCapture(e.pointerId);
        setFromEvent(e);
        e.preventDefault();
      });
      joy.addEventListener('pointermove', (e) => { if (e.pointerId === activeId) setFromEvent(e); });
      joy.addEventListener('pointerup', (e) => { if (e.pointerId === activeId) reset(); });
      joy.addEventListener('pointercancel', reset);
    }

    const bindBtn = (id, down, up) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.addEventListener('pointerdown', (e) => { e.preventDefault(); el.classList.add('active'); down(); });
      const release = () => { el.classList.remove('active'); if (up) up(); };
      el.addEventListener('pointerup', release);
      el.addEventListener('pointercancel', release);
      el.addEventListener('pointerleave', release);
      el.addEventListener('contextmenu', (e) => e.preventDefault());
    };
    bindBtn('btnJump', () => { this.jumpQueued = true; });
    bindBtn('btnHorn', () => { this.hornQueued = true; });
    bindBtn('btnTurbo', () => { this.touchTurbo = true; }, () => { this.touchTurbo = false; });

    window.addEventListener('touchstart', () => document.body.classList.add('touch-ui'), { passive: true });
  }

  // Barre à roue draggable (glisser horizontal) + réglage d'écoute de voile
  _bindWheel() {
    const wheel = document.getElementById('wheel');
    if (wheel) {
      let activeId = null;
      let startX = 0;
      wheel.addEventListener('pointerdown', (e) => {
        activeId = e.pointerId;
        startX = e.clientX;
        wheel.setPointerCapture(e.pointerId);
        e.preventDefault();
      });
      wheel.addEventListener('pointermove', (e) => {
        if (e.pointerId !== activeId) return;
        this.wheelSteer = Math.max(-1, Math.min(1, (e.clientX - startX) / 70));
      });
      const release = (e) => {
        if (e.pointerId !== activeId) return;
        activeId = null;
        this.wheelSteer = 0;
      };
      wheel.addEventListener('pointerup', release);
      wheel.addEventListener('pointercancel', release);
    }
    const slider = document.getElementById('trimSlider');
    const trimVal = document.getElementById('trimVal');
    if (slider) {
      const apply = () => {
        this.trim = Number(slider.value) / 100;
        if (trimVal) trimVal.textContent = slider.value + '%';
      };
      slider.addEventListener('input', apply);
      apply();
    }
  }

  read() {
    const left = this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0;
    const right = this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0;
    const fwd = this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0;
    const back = this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0;
    const keySteer = right - left; // +1 = droite
    const keyThrottle = fwd - back;
    this.state.steer = Math.abs(this.touchSteer) > 0.08 ? this.touchSteer
      : (Math.abs(this.wheelSteer) > 0.08 ? this.wheelSteer : keySteer);
    this.state.throttle = Math.abs(this.touchThrottle) > 0.08 ? this.touchThrottle : keyThrottle;
    this.state.turbo = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.touchTurbo;
    this.state.trim = this.trim;
    return this.state;
  }

  consumeJump() { const v = this.jumpQueued; this.jumpQueued = false; return v; }
  consumeHorn() { const v = this.hornQueued; this.hornQueued = false; return v; }
  clearQueues() { this.jumpQueued = false; this.hornQueued = false; this.touchTurbo = false; }
}
