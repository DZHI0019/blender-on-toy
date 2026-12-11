const snakeColumns = 16;
const snakeRows = 6;
const snakeCell = 20;
const snakeTickMs = 250;
const snakeRevealMs = 700;
const snakeDirections = {
  up: [0, -1], right: [1, 0], down: [0, 1], left: [-1, 0],
};
const snakeDirectionOrder = Object.keys(snakeDirections);
const reverseSnakeDirection = { up: 'down', right: 'left', down: 'up', left: 'right' };
const snakeArrows = { ArrowUp: 'up', ArrowRight: 'right', ArrowDown: 'down', ArrowLeft: 'left' };
let activeLoadingSnake;

export function mountLoadingSnake() {
  if (activeLoadingSnake) return activeLoadingSnake;
  const card = document.getElementById('stage-card');
  const loading = card?.querySelector('.panel-loading');
  const blenderCanvas = document.getElementById('canvas');
  const splash = document.getElementById('splash');
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const backgroundScheduler = typeof window.scheduler?.postTask === 'function' ? window.scheduler : null;
  if (!loading || (!backgroundScheduler && typeof window.requestIdleCallback !== 'function') || !canPlay()) return;

  function canPlay() {
    return card?.isConnected && card.dataset.phase === 'loading' && card.dataset.snakeWindow === 'network' &&
      !document.hidden && !motion.matches && !splash?.classList.contains('done') &&
      !blenderCanvas?.classList.contains('ready');
  }

  let root;
  let board;
  let context;
  let toggle;
  let hint;
  let timer;
  let idle;
  let body;
  let food;
  let heading;
  let requested;
  let manual = false;
  let manualSteps = 0;
  let pointer;
  let steps = 0;
  let shownAt;
  const events = new AbortController();
  const lifecycle = new MutationObserver(() => { if (!canPlay()) stop(); });

  function stop() {
    if (activeLoadingSnake !== stop) return;
    activeLoadingSnake = undefined;
    clearTimeout(timer);
    if (idle !== undefined) cancelIdleCallback(idle);
    lifecycle.disconnect();
    events.abort();
    root?.remove();
    if (shownAt !== undefined) {
      card.dataset.toySnakeResult = JSON.stringify({
        start: Math.round(shownAt), steps, mode: manual ? 'semi-auto' : 'auto',
      });
    }
  }

  function cellAhead(cell, direction) {
    const [dx, dy] = snakeDirections[direction];
    const x = cell % snakeColumns + dx;
    const y = Math.floor(cell / snakeColumns) + dy;
    return x >= 0 && y >= 0 && x < snakeColumns && y < snakeRows ? y * snakeColumns + x : -1;
  }

  function isFree(cell) {
    return cell >= 0 && (!body.includes(cell) || (cell === body.at(-1) && cell !== food));
  }

  function resetRound() {
    const head = Math.floor(snakeRows / 2) * snakeColumns + 4;
    body = [head, head - 1, head - 2];
    heading = 'right';
    food = head + 3;
    requested = undefined;
    manualSteps = 0;
  }

  function placeFood() {
    const size = snakeColumns * snakeRows;
    const start = Math.floor(Math.random() * size);
    for (let offset = 0; offset < size; offset++) {
      const cell = (start + offset) % size;
      if (!body.includes(cell)) {
        food = cell;
        return;
      }
    }
    resetRound();
  }

  function botDirection() {
    let best;
    let bestDistance = Infinity;
    for (const direction of snakeDirectionOrder) {
      if (direction === reverseSnakeDirection[heading]) continue;
      const cell = cellAhead(body[0], direction);
      if (!isFree(cell)) continue;
      const distance = Math.abs(cell % snakeColumns - food % snakeColumns) +
        Math.abs(Math.floor(cell / snakeColumns) - Math.floor(food / snakeColumns));
      if (distance < bestDistance || (distance === bestDistance && direction === heading)) {
        best = direction;
        bestDistance = distance;
      }
    }
    return best;
  }

  function step() {
    let direction = requested;
    requested = undefined;
    if (direction) manualSteps = 2;
    else if (manualSteps > 0 && isFree(cellAhead(body[0], heading))) direction = heading;
    if (manualSteps > 0) manualSteps--;
    direction ||= botDirection();
    const next = direction ? cellAhead(body[0], direction) : -1;
    if (!isFree(next)) {
      resetRound();
    } else {
      heading = direction;
      body.unshift(next);
      if (next === food) placeFood();
      else body.pop();
    }
    steps++;
  }

  function paint() {
    const x = cell => cell % snakeColumns * snakeCell;
    const y = cell => Math.floor(cell / snakeColumns) * snakeCell;
    const head = body[0];
    const center = snakeCell / 2;
    context.clearRect(0, 0, board.width, board.height);

    context.beginPath();
    context.arc(x(food) + center, y(food) + center, 4, 0, 2 * Math.PI);
    context.fillStyle = '#f4d5ad';
    context.strokeStyle = '#976136';
    context.fill();
    context.stroke();

    context.beginPath();
    for (const cell of body) context.roundRect(x(cell) + 2, y(cell) + 2, 16, 16, 4);
    context.fillStyle = '#bc763e';
    context.fill();

    context.beginPath();
    context.roundRect(x(head) + 2, y(head) + 2, 16, 16, 4);
    context.fillStyle = '#b45309';
    context.fill();

    const [dx, dy] = snakeDirections[heading];
    context.beginPath();
    context.arc(x(head) + center + 3 * dx, y(head) + center + 3 * dy, 1.5, 0, 2 * Math.PI);
    context.fillStyle = '#fff4e6';
    context.fill();
    if (root.dataset.direction !== heading) root.dataset.direction = heading;
    root.dataset.step = String(steps);
  }

  function chooseDirection(direction) {
    if (manual && direction !== reverseSnakeDirection[heading]) requested = direction;
  }

  function reveal() {
    root = document.createElement('section');
    root.id = 'toy-loading-snake';
    root.dataset.mode = 'auto';
    root.setAttribute('aria-label', '加载时可玩的贪吃蛇');
    root.setAttribute('aria-live', 'off');
    root.innerHTML = `<div class="toy-snake-header">
      <div class="toy-snake-title">贪吃蛇 <small>自动</small></div>
      <button type="button" data-snake-mode-toggle aria-pressed="false"><span>半自动</span></button>
    </div>
    <canvas id="toy-loading-snake-board" width="${snakeColumns * snakeCell}" height="${snakeRows * snakeCell}" tabindex="-1" aria-label="贪吃蛇棋盘"></canvas>
    <p id="toy-loading-snake-hint" hidden>方向键、轻点棋盘四边或滑动</p>`;
    board = root.querySelector('canvas');
    context = board.getContext('2d');
    if (!context) { stop(); return; }
    toggle = root.querySelector('button');
    hint = root.querySelector('p');
    resetRound();
    paint();
    loading.after(root);
    shownAt = performance.now();

    const options = { signal: events.signal };
    toggle.addEventListener('click', () => {
      manual = !manual;
      requested = undefined;
      manualSteps = 0;
      const pointerId = pointer?.id;
      pointer = undefined;
      if (pointerId !== undefined && board.hasPointerCapture(pointerId)) board.releasePointerCapture(pointerId);
      root.dataset.mode = manual ? 'semi-auto' : 'auto';
      toggle.setAttribute('aria-pressed', String(manual));
      board.tabIndex = manual ? 0 : -1;
      hint.hidden = !manual;
      if (manual) {
        board.setAttribute('aria-describedby', hint.id);
        board.focus({ preventScroll: true });
      } else {
        board.removeAttribute('aria-describedby');
      }
    }, options);
    root.addEventListener('keydown', event => {
      if (!manual || !Object.hasOwn(snakeArrows, event.key)) return;
      const direction = snakeArrows[event.key];
      event.preventDefault();
      chooseDirection(direction);
    }, options);
    board.addEventListener('pointerdown', event => {
      if (!manual || pointer || event.button !== 0) return;
      pointer = { id: event.pointerId, x: event.clientX, y: event.clientY };
      try { board.setPointerCapture(event.pointerId); } catch {}
    }, options);
    board.addEventListener('pointerup', event => {
      if (pointer?.id !== event.pointerId) return;
      let dx = event.clientX - pointer.x;
      let dy = event.clientY - pointer.y;
      pointer = undefined;
      if (Math.hypot(dx, dy) < 10) {
        const bounds = board.getBoundingClientRect();
        dx = (event.clientX - bounds.left) / bounds.width - 0.5;
        dy = (event.clientY - bounds.top) / bounds.height - 0.5;
        if (Math.hypot(dx, dy) < 0.08) return;
      }
      chooseDirection(Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up'));
    }, options);
    for (const name of ['pointercancel', 'lostpointercapture']) {
      board.addEventListener(name, event => {
        if (pointer?.id === event.pointerId) pointer = undefined;
      }, options);
    }
  }

  function drawFrame() {
    if (!canPlay()) { stop(); return; }
    try {
      if (!root) reveal();
      else {
        step();
        paint();
      }
    } catch {
      stop();
    }
    if (activeLoadingSnake === stop) schedule(snakeTickMs);
  }

  function schedule(delay) {
    // Chrome may never deliver idle callbacks inside the Toy iframe.
    // Queue a single delayed background task when the scheduler is available.
    if (backgroundScheduler) {
      backgroundScheduler.postTask(drawFrame, {
        delay, priority: 'background', signal: events.signal,
      }).catch(stop);
      return;
    }
    timer = setTimeout(() => {
      if (!canPlay()) { stop(); return; }
      idle = requestIdleCallback(deadline => {
        idle = undefined;
        if (!canPlay()) { stop(); return; }
        if (!deadline.didTimeout && deadline.timeRemaining() >= 5) drawFrame();
        else schedule(snakeTickMs);
      });
    }, delay);
  }

  const options = { signal: events.signal };
  document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); }, options);
  window.addEventListener('pagehide', stop, options);
  motion.addEventListener('change', () => { if (motion.matches) stop(); }, options);
  lifecycle.observe(card, { attributes: true, attributeFilter: ['data-phase', 'data-snake-window'] });
  activeLoadingSnake = stop;
  schedule(snakeRevealMs);
  return stop;
}
