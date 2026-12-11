(() => {
  const canvas = document.getElementById('canvas');
  const controls = document.getElementById('touch-controls');
  const toggle = controls.querySelector('[data-touch-toggle]');
  const modes = [...controls.querySelectorAll('[data-touch-mode]')];
  const pointers = new Map();
  const pens = new Set();
  const heldShiftKeys = new Set();
  const dragThreshold = 6;
  const pinchThreshold = 0.065;
  const touchPairWindow = 90;
  let mode = 'select';
  let gesture = null;
  let pressedMouse = null;
  let pairFrame = 0;
  let selectTimer = 0;

  function setMode(next) {
    mode = next;
    for (const button of modes) {
      button.setAttribute('aria-pressed', String(button.dataset.touchMode === mode));
    }
  }

  controls.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (button === toggle) {
      const expanded = toggle.getAttribute('aria-expanded') === 'true';
      toggle.setAttribute('aria-expanded', String(!expanded));
      controls.toggleAttribute('data-collapsed', expanded);
    } else if (button?.dataset.touchMode) {
      setMode(button.dataset.touchMode);
    } else if (button?.hasAttribute('data-touch-confirm')) {
      finishOperation('Enter');
    } else if (button?.hasAttribute('data-touch-cancel')) {
      finishOperation('Escape');
    }
  });

  function trackShift(event) {
    if (!event.isTrusted || !['ShiftLeft', 'ShiftRight'].includes(event.code)) return;
    if (event.type === 'keydown') heldShiftKeys.add(event.code);
    else heldShiftKeys.delete(event.code);
  }

  window.addEventListener('keydown', trackShift, true);
  window.addEventListener('keyup', trackShift, true);

  function key(type, value, code, location = KeyboardEvent.DOM_KEY_LOCATION_STANDARD) {
    window.dispatchEvent(new KeyboardEvent(type, {
      key: value, code, location, shiftKey: value === 'Shift' && type === 'keydown', bubbles: true,
    }));
  }

  function shift(type) {
    key(type, 'Shift', 'ShiftLeft', KeyboardEvent.DOM_KEY_LOCATION_LEFT);
  }

  function finishOperation(code) {
    canvas.focus({ preventScroll: true });
    key('keydown', code, code);
    key('keyup', code, code);
    stopTouchGesture();
  }

  function mouse(type, point) {
    const active = pressedMouse;
    canvas.dispatchEvent(new MouseEvent(type, {
      bubbles: true, cancelable: true, view: window,
      clientX: point.x, clientY: point.y,
      button: active?.button ?? 0,
      buttons: active && type !== 'mouseup' ? [1, 4, 2][active.button] : 0,
      shiftKey: Boolean(active?.pan || heldShiftKeys.size),
    }));
  }

  function beginMouse(point, button, pan = false) {
    mouse('mousemove', point);
    const virtualShift = pan && !heldShiftKeys.size;
    if (virtualShift) shift('keydown');
    pressedMouse = { button, pan, virtualShift, point };
    mouse('mousedown', point);
  }

  function moveMouse(point) {
    pressedMouse.point = point;
    mouse('mousemove', point);
  }

  function releaseMouse(point = pressedMouse?.point) {
    if (!pressedMouse) return;
    const releaseShift = pressedMouse.virtualShift && !heldShiftKeys.has('ShiftLeft');
    mouse('mouseup', point);
    pressedMouse = null;
    if (releaseShift) shift('keyup');
    mouse('mousemove', point);
  }

  function wheel(point, steps) {
    if (!steps) return;
    mouse('mousemove', point);
    const count = Math.min(Math.abs(steps), 6);
    for (let index = 0; index < count; index++) {
      canvas.dispatchEvent(new WheelEvent('wheel', {
        bubbles: true, cancelable: true, view: window, deltaMode: WheelEvent.DOM_DELTA_PIXEL,
        clientX: point.x, clientY: point.y, deltaY: Math.sign(steps) * 100,
      }));
    }
  }

  function position(event) {
    return { x: event.clientX, y: event.clientY };
  }

  function distance(a, b) {
    return Math.hypot(b.x - a.x, b.y - a.y);
  }

  function pair(ids) {
    const [a, b] = ids.map(id => pointers.get(id));
    return {
      center: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
      span: Math.max(1, distance(a, b)),
    };
  }

  function movePair(state) {
    const { center, span } = pair(state.ids);
    const pinch = Math.log(span / state.start.span);
    if (!state.action) {
      const travel = distance(center, state.start.center);
      if (Math.abs(pinch) >= pinchThreshold && Math.abs(pinch) / pinchThreshold >= travel / 9) {
        state.action = 'zoom';
      } else if (travel >= 9) {
        state.action = 'pan';
        beginMouse(state.start.center, 1, true);
      }
    }
    if (state.action === 'pan') {
      moveMouse(center);
    } else if (state.action === 'zoom') {
      const target = Math.trunc(-pinch / pinchThreshold);
      wheel(center, target - state.steps);
      state.steps = target;
    }
  }

  function moveSingle(state, point, force = false) {
    if (!state.dragging) {
      if (distance(state.start, point) < dragThreshold) return;
      const wait = state.pairDeadline - performance.now();
      if (state.mode === 'select' && !force && wait > 0) {
        // A second finger often arrives just after the first finger drifts.
        // Defer only the native left drag, so this can still become a pinch.
        if (!selectTimer) {
          selectTimer = setTimeout(() => {
            selectTimer = 0;
            if (gesture === state) moveSingle(state, pointers.get(state.id), true);
          }, wait);
        }
        return;
      }
      clearSelectionDelay();
      state.dragging = true;
      if (state.mode === 'orbit' || state.mode === 'pan') {
        beginMouse(state.start, 1, state.mode === 'pan');
      } else if (state.mode === 'select') {
        beginMouse(state.start, 0);
      }
    }
    if (state.mode === 'zoom') {
      const target = Math.trunc((point.y - state.start.y) / 20);
      wheel(state.start, target - state.steps);
      state.steps = target;
    } else if (pressedMouse) {
      moveMouse(point);
    }
  }

  canvas.addEventListener('pointerdown', event => {
    if (!canvas.classList.contains('ready')) return;
    if (event.pointerType === 'pen') {
      pens.add(event.pointerId);
      if (pressedMouse) finishOperation('Escape');
      else stopTouchGesture();
      return;
    }
    if (event.pointerType !== 'touch') return;
    event.preventDefault();
    document.documentElement.setAttribute('data-touch-input', '');
    canvas.setPointerCapture(event.pointerId);
    const point = position(event);
    pointers.set(event.pointerId, point);
    // Keep tracking ignored contacts until lift. A resting palm must not
    // become a click or drag when the pen is lifted.
    if (pens.size) return;
    canvas.focus({ preventScroll: true });
    if (pointers.size === 1) {
      gesture = {
        kind: 'single', id: event.pointerId, mode, start: point,
        pairDeadline: performance.now() + touchPairWindow, dragging: false, steps: 0,
      };
    } else if (pointers.size === 2 && gesture?.kind === 'single' && !gesture.dragging) {
      clearSelectionDelay();
      const ids = [...pointers.keys()];
      gesture = { kind: 'pair', ids, start: pair(ids), action: null, steps: 0 };
    }
  }, { passive: false });

  canvas.addEventListener('pointermove', event => {
    if (!pointers.has(event.pointerId)) return;
    const point = position(event);
    pointers.set(event.pointerId, point);
    if (gesture?.kind === 'single' && gesture.id === event.pointerId) moveSingle(gesture, point);
    else if (gesture?.kind === 'pair' && gesture.ids.includes(event.pointerId) && !pairFrame) {
      // Browsers deliver one pointer event per moving finger. Measure both
      // positions after that batch to avoid mistaking translation for pinch.
      pairFrame = requestAnimationFrame(() => {
        pairFrame = 0;
        if (gesture?.kind === 'pair') movePair(gesture);
      });
    }
  });

  function clearSelectionDelay() {
    clearTimeout(selectTimer);
    selectTimer = 0;
  }

  function stopTouchGesture() {
    clearSelectionDelay();
    cancelAnimationFrame(pairFrame);
    pairFrame = 0;
    releaseMouse();
    gesture = null;
  }

  function endPointer(event) {
    if (!pointers.delete(event.pointerId)) return;
    const point = position(event);
    if (gesture?.kind === 'single' && gesture.id === event.pointerId) {
      clearSelectionDelay();
      if (!gesture.dragging && event.type === 'pointerup') moveSingle(gesture, point, true);
      if (!gesture.dragging && event.type === 'pointerup') {
        beginMouse(point, gesture.mode === 'menu' ? 2 : 0);
        if (gesture.mode === 'menu') setMode('select');
      }
      releaseMouse(event.type === 'pointerup' ? point : undefined);
      gesture = null;
    } else if (gesture?.kind === 'pair' && gesture.ids.includes(event.pointerId)) {
      stopTouchGesture();
    }
  }

  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    canvas.addEventListener(event, endPointer);
  }

  function resetInteraction() {
    stopTouchGesture();
    heldShiftKeys.clear();
    pens.clear();
    const pending = [...pointers.keys()];
    pointers.clear();
    for (const id of pending) {
      if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
    }
  }

  for (const event of ['pointerup', 'pointercancel']) {
    window.addEventListener(event, ({ pointerId }) => pens.delete(pointerId), true);
  }
  window.addEventListener('blur', resetInteraction);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) resetInteraction();
  });
})();
