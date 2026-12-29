import {
  forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState,
  type PointerEvent, type ReactNode,
} from 'react';
import { clamp } from '../../lib/utils';
import { captureSheet, dragProgress, drawCurl } from './paperCurl';

export type PageTurnHandle = {
  go: (page: number) => void;
  step: (delta: number) => void;
  destination: () => number;
};

type Props = {
  page: number;
  count: number;
  theme: 'paper' | 'sepia' | 'night';
  scale: number;
  onCommit: (page: number) => void;
  children: (page: number) => ReactNode;
};

type Drag = {
  id: number; x: number; y: number; width: number; height: number;
  lastX: number; lastTime: number; velocity: number; moved: boolean;
};

type Turn = {
  target: number;
  progress: number;
  tilt: number;
  top: boolean;
  drag?: Drag;
  settle?: { from: number; to: number; start: number; duration: number };
};

// The original page remains selectable until the destination PDF is ready.
// Keep the destination mounted on commit, including its text and annotations.
export const PageTurnEffect = forwardRef<PageTurnHandle, Props>(function PageTurnEffect(
  { page, count, theme, scale, onCommit, children }, ref,
) {
  const book = useRef<HTMLDivElement>(null);
  const overlay = useRef<HTMLCanvasElement>(null);
  const active = useRef<Turn | null>(null);
  const frame = useRef(0);
  const queued = useRef<number | null>(null);
  const [target, setTarget] = useState<number | null>(null);
  const suppressClick = useRef(false);

  const clear = () => {
    cancelAnimationFrame(frame.current);
    active.current = null;
    setTarget(null);
  };

  useLayoutEffect(() => {
    if (target === null) {
      book.current?.classList.remove('turning');
      if (overlay.current) overlay.current.width = overlay.current.height = 0;
    }
  }, [target]);

  useLayoutEffect(() => {
    if (active.current) {
      const turn = active.current;
      queued.current = null;
      clear();
      if (!turn.drag && turn.settle?.to !== 0) onCommit(turn.target);
    }
    return () => cancelAnimationFrame(frame.current);
  }, [theme, scale]);

  const begin = (dest: number, pointer?: PointerEvent<HTMLButtonElement>) => {
    if (active.current) {
      if (!pointer) queued.current = dest;
      return;
    }
    if (dest === page || dest < 1 || dest > count) return;
    const root = book.current;
    const canvas = overlay.current;
    const ctx = canvas?.getContext('2d');
    const source = root?.querySelector<HTMLElement>('.sheet.current .pdf-page');
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const face = source && !reduced ? captureSheet(source, theme) : null;
    if (!root || !source || !canvas || !ctx || !face) {
      if (!pointer) onCommit(dest);
      return;
    }
    const rect = source.getBoundingClientRect();
    canvas.width = face.width;
    canvas.height = face.height;
    const backward = dest < page;
    const turn: Turn = {
      target: dest, progress: 0, tilt: .5, top: false,
    };
    if (pointer) {
      pointer.currentTarget.setPointerCapture(pointer.pointerId);
      turn.top = pointer.clientY < rect.top + rect.height / 2;
      turn.drag = {
        id: pointer.pointerId, x: pointer.clientX, y: pointer.clientY, width: rect.width, height: rect.height,
        lastX: pointer.clientX, lastTime: performance.now(), velocity: 0, moved: false,
      };
    }
    active.current = turn;
    setTarget(dest);
    const requested = performance.now();
    let ready = false;
    let drawn = -1;
    const tick = (now: number) => {
      if (active.current !== turn) return;
      if (!ready) {
        const status = root.querySelector<HTMLElement>('.sheet.pending .pdf-page')?.dataset.status;
        if (status === 'error' || now - requested > 3500) {
          clear();
          if (!turn.drag && turn.settle?.to !== 0) onCommit(dest);
          return;
        }
        if (status !== 'ready') {
          frame.current = requestAnimationFrame(tick);
          return;
        }
        ready = true;
        root.classList.add('turning');
      }
      if (!turn.drag) {
        turn.settle ??= { start: now, from: 0, to: 1, duration: 790 };
        const motion = turn.settle;
        if (!motion.start) motion.start = now;
        const t = clamp((now - motion.start) / motion.duration, 0, 1);
        const ease = motion.from === 0 ? t * t * (3 - 2 * t) : 1 - (1 - t) ** 3;
        turn.progress = motion.from + (motion.to - motion.from) * ease;
        if (t === 1) {
          clear();
          if (motion.to) onCommit(dest);
          return;
        }
      }
      if (drawn !== turn.progress) {
        drawCurl(ctx, face, theme, turn.progress, backward, turn.top, turn.tilt);
        drawn = turn.progress;
      }
      frame.current = requestAnimationFrame(tick);
    };
    frame.current = requestAnimationFrame(tick);
  };

  useImperativeHandle(ref, () => ({
    go: begin,
    step: (delta: number) => begin((queued.current ?? active.current?.target ?? page) + delta),
    destination: () => queued.current ?? active.current?.target ?? page,
  }));

  useEffect(() => {
    if (target !== null || queued.current === null) return;
    const dest = queued.current;
    queued.current = null;
    begin(dest);
  }, [target, page]);

  const move = (event: PointerEvent<HTMLButtonElement>) => {
    const turn = active.current;
    const drag = turn?.drag;
    if (!turn || !drag || event.pointerId !== drag.id) return;
    const direction = turn.target > page ? -1 : 1;
    const now = performance.now();
    const dx = direction * (event.clientX - drag.x);
    const dy = (turn.top ? 1 : -1) * (event.clientY - drag.y);
    if (Math.hypot(dx, dy) >= 6) drag.moved = true;
    drag.velocity = direction * (event.clientX - drag.lastX) / Math.max(1, now - drag.lastTime);
    drag.lastX = event.clientX;
    drag.lastTime = now;
    turn.progress = dragProgress(dx, dy, drag.width, drag.height);
    const tilt = Math.atan2(Math.max(0, dy), Math.max(1, dx));
    turn.tilt = clamp(tilt / (1 - turn.progress) ** 1.65, .24, .86);
  };

  const release = (event: PointerEvent<HTMLButtonElement>, cancel = false) => {
    const turn = active.current;
    const drag = turn?.drag;
    if (!turn || !drag || event.pointerId !== drag.id) return;
    const tap = !drag.moved && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 6;
    const flick = performance.now() - drag.lastTime < 90 && drag.velocity > .55;
    const commit = !cancel && (tap || turn.progress >= .21 || (turn.progress > .055 && flick));
    suppressClick.current = true;
    turn.drag = undefined;
    if (tap) turn.tilt = .5;
    if (!commit && turn.progress === 0) {
      clear();
      return;
    }
    const remaining = commit ? 1 - turn.progress : turn.progress;
    turn.settle = {
      start: 0, from: turn.progress, to: Number(commit),
      duration: tap ? 790 : 160 + remaining * 430,
    };
  };

  return (
    <div className="bound-book" ref={book}>
      {[page, ...(target === null ? [] : [target])].map(number => (
        <div className={number === page ? 'sheet current' : 'sheet pending'} key={number} inert={number !== page}>
          {children(number)}
        </div>
      ))}
      <canvas ref={overlay} className="page-turn" aria-hidden="true" />
      {[-1, 1].map(step => (
        <button key={step} type="button" className={`page-edge ${step < 0 ? 'prev' : 'next'}`}
          disabled={page + step < 1 || page + step > count}
          aria-label={step < 0 ? '从左侧页角翻到上一页' : '从右侧页角翻到下一页'}
          title="点击或拖动页角翻页"
          onPointerDown={(e) => {
            if (e.button !== 0 || !e.isPrimary) return;
            suppressClick.current = false;
            begin(page + step, e);
          }}
          onPointerMove={move}
          onPointerUp={(e) => release(e)}
          onPointerCancel={(e) => release(e, true)}
          onLostPointerCapture={(e) => release(e, true)}
          onClick={(e) => {
            if (!suppressClick.current || !e.detail) begin(page + step);
            suppressClick.current = false;
          }}
        />
      ))}
    </div>
  );
});
