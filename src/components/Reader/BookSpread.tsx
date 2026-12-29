import {
  forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState,
  type CSSProperties, type PointerEvent, type ReactNode,
} from 'react';
import { clamp } from '../../lib/utils';
import type { PageTurnHandle } from './PageTurnEffect';
import { captureLeaf, drawBookCurl, tipProjectionX } from './bookCurl';
import { nextSpreadAnchor, prevSpreadAnchor, spreadOf } from './spread';

type Theme = 'paper' | 'sepia' | 'night';

type Props = {
  page: number;
  count: number;
  theme: Theme;
  scale: number;
  pageWidth: number;
  pageHeight: number;
  onCommit: (page: number) => void;
  children: (page: number) => ReactNode;
};

type PendingSpread = {
  fromLeft: number | null;
  fromRight: number | null;
  toLeft: number | null;
  toRight: number | null;
  leafFront: number | null;
  leafBack: number | null;
  forward: boolean;
  commitPage: number;
};

type Settle = { from: number; to: number; start: number; duration: number; commit: boolean };

type Drag = {
  id: number;
  x: number;
  lastX: number;
  lastTime: number;
  velocity: number;
  moved: boolean;
  spineX: number;
  pageW: number;
  pageH: number;
  pageTop: number;
  table: number[];
};

type Turn = {
  info: PendingSpread;
  progress: number;
  skew: number;
  ready: boolean;
  earlyCommit?: boolean;
  face?: HTMLCanvasElement;
  backFace?: HTMLCanvasElement;
  ctx?: CanvasRenderingContext2D;
  geom?: { spineX: number; pageW: number; pageH: number };
  drag?: Drag;
  settle?: Settle;
};

const HALF = 2;

function Endpaper({ side }: { side: 'front' | 'back' }) {
  return (
    <div className={`endpaper endpaper-${side}`} aria-hidden="true">
      {side === 'front' && (
        <div className="bookplate">
          <span className="bp-kicker">EX LIBRIS</span>
          <svg viewBox="0 0 40 28" className="bp-mark" aria-hidden="true">
            <path d="M20 6C15 2 8 2 3 4v18c5-2 12-2 17 2 5-4 12-4 17-2V4c-5-2-12-2-17 2z" fill="none" stroke="currentColor" strokeWidth="1.4" />
            <path d="M20 6v18" stroke="currentColor" strokeWidth="1.2" />
            <path d="M25 1a4.5 4.5 0 1 0 4 6.5A3.5 3.5 0 1 1 25 1z" fill="currentColor" />
          </svg>
          <span className="bp-title">PageCat 藏书</span>
          <span className="bp-sub">夜读 · 慢想 · 深思</span>
        </div>
      )}
    </div>
  );
}

export const BookSpread = forwardRef<PageTurnHandle, Props>(function BookSpread(
  { page, count, theme, scale, pageWidth, pageHeight, onCommit, children }, ref,
) {
  const book = useRef<HTMLDivElement>(null);
  const overlay = useRef<HTMLCanvasElement>(null);
  const active = useRef<Turn | null>(null);
  const frame = useRef(0);
  const queued = useRef<{ anchor: number; commitPage: number } | null>(null);
  const [pending, setPending] = useState<PendingSpread | null>(null);
  const [turning, setTurning] = useState(false);
  const suppressClick = useRef(false);
  const propsRef = useRef({ page, count, theme, onCommit });
  propsRef.current = { page, count, theme, onCommit };

  const current = spreadOf(page, count);
  const canPrev = prevSpreadAnchor(current.anchor) !== null;
  const canNext = nextSpreadAnchor(current.anchor, count) !== null;
  const ratio = clamp((current.left ?? 0) / Math.max(1, count), 0, 1);
  const leftStack = (3 + 8.5 * ratio).toFixed(1) + 'px';
  const rightStack = (3 + 8.5 * (1 - ratio)).toFixed(1) + 'px';

  const stopActive = () => {
    cancelAnimationFrame(frame.current);
    frame.current = 0;
    active.current = null;
    setPending(null);
    setTurning(false);
    if (overlay.current) overlay.current.width = overlay.current.height = 0;
  };

  useLayoutEffect(() => {
    if (active.current) {
      const turn = active.current;
      queued.current = null;
      const shouldCommit = !turn.drag && turn.settle?.commit !== false;
      const dest = turn.info.commitPage;
      stopActive();
      if (shouldCommit) onCommit(dest);
    }
    return () => cancelAnimationFrame(frame.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [theme, scale]);

  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  const findPdf = (root: HTMLElement, half: 'left' | 'right', p: number) =>
    root.querySelector<HTMLElement>(`.spread-layer[data-half="${half}"][data-pnum="${p}"] .pdf-page`);

  const begin = (targetAnchor: number, commitPage: number, pointer?: PointerEvent<HTMLButtonElement>) => {
    const root = book.current;
    const canvas = overlay.current;
    const { count: total, page: livePage, theme: liveTheme } = propsRef.current;
    if (!root || !canvas || targetAnchor < 1 || targetAnchor > total) return;
    const cur = spreadOf(livePage, total);
    if (targetAnchor === cur.anchor) return;

    if (active.current) {
      if (pointer) return;
      queued.current = { anchor: targetAnchor, commitPage };
      const turn = active.current;
      if (turn.ready && turn.settle?.commit) {
        turn.settle = { from: turn.progress, to: 1, start: performance.now(), duration: 150, commit: true };
      }
      return;
    }

    const spread = spreadOf(targetAnchor, total);
    const forward = targetAnchor > cur.anchor;
    const leafFront = forward ? cur.right : cur.left;
    const leafBack = leafFront === null ? null : forward
      ? (leafFront + 1 <= total ? leafFront + 1 : null)
      : (leafFront - 1 >= 1 ? leafFront - 1 : null);
    const info: PendingSpread = {
      fromLeft: cur.left,
      fromRight: cur.right,
      toLeft: spread.left,
      toRight: spread.right,
      leafFront,
      leafBack,
      forward,
      commitPage,
    };
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced && !pointer) {
      onCommit(commitPage);
      return;
    }

    const turn: Turn = { info, progress: 0, ready: false, skew: 0 };
    if (pointer) {
      const pagesRect = root.querySelector('.spread-pages')?.getBoundingClientRect();
      if (pagesRect) {
        const spineScreenX = pagesRect.left + pagesRect.width / HALF;
        const side = info.forward ? 1 : -1;
        pointer.currentTarget.setPointerCapture(pointer.pointerId);
        turn.drag = {
          id: pointer.pointerId, x: pointer.clientX, lastX: pointer.clientX, lastTime: performance.now(),
          velocity: 0, moved: false, spineX: spineScreenX, pageW: pagesRect.width / HALF, pageH: pagesRect.height,
          pageTop: pagesRect.top,
          table: Array.from({ length: 65 }, (_, i) => tipProjectionX(i / 64, pagesRect.width / HALF)),
        };
        turn.skew = clamp(((pointer.clientY - pagesRect.top) / pagesRect.height - 0.5) * 1.5, -0.8, 0.8);
        // Seed initial peel from the grab point once the target is rendered.
        const fx = clamp(side * (pointer.clientX - spineScreenX), -pagesRect.width / 2, pagesRect.width / 2);
        turn.progress = inverseTip(fx, turn.drag.table);
      }
    }

    active.current = turn;
    setTurning(false);
    setPending(info);

    const requested = performance.now();
    const tick = (now: number) => {
      if (active.current !== turn) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        stopActive();
        onCommit(info.commitPage);
        return;
      }

      if (!turn.ready) {
        const targetPages = [
          info.toLeft !== null ? findPdf(root, 'left', info.toLeft) : null,
          info.toRight !== null ? findPdf(root, 'right', info.toRight) : null,
        ];
        const backEl = info.leafBack !== null
          ? findPdf(root, info.forward ? 'left' : 'right', info.leafBack)
          : null;
        const frontEl = info.leafFront !== null
          ? findPdf(root, info.forward ? 'right' : 'left', info.leafFront)
          : null;
        const statuses = targetPages.filter(Boolean).map(el => el!.dataset.status);
        const sourceStatus = frontEl?.dataset.status;
        const backStatus = backEl?.dataset.status;
        const expired = now - requested > 3500;

        if (info.leafFront === null || sourceStatus === 'error' || backStatus === 'error' || statuses.includes('error') || expired) {
          const commit = !turn.drag || turn.earlyCommit;
          stopActive();
          if (commit) onCommit(info.commitPage);
          return;
        }
        if (!backEl || !frontEl || statuses.some(s => s !== 'ready') || sourceStatus !== 'ready' || backStatus !== 'ready') {
          frame.current = requestAnimationFrame(tick);
          return;
        }

        const front = captureLeaf(frontEl, !info.forward, liveTheme);
        const back = info.leafBack !== null ? captureLeaf(backEl, info.forward, liveTheme) : front;
        if (!back) {
          stopActive();
          if (!turn.drag || turn.earlyCommit) onCommit(info.commitPage);
          return;
        }
        const pagesBox = root.querySelector('.spread-pages')?.getBoundingClientRect();
        const leftHalf = root.querySelector('.spread-half.left')?.getBoundingClientRect();
        if (!front || !back || !pagesBox || !leftHalf || !pagesBox.width || !pagesBox.height) {
          stopActive();
          onCommit(info.commitPage);
          return;
        }
        const pageW = pagesBox.width / HALF;
        const pageH = pagesBox.height;
        const ratioPx = Math.min(window.devicePixelRatio || 1, 2, 3600 / Math.max(1, pageW * HALF));
        canvas.width = Math.max(1, Math.round(pageW * HALF * ratioPx));
        canvas.height = Math.max(1, Math.round(pageH * ratioPx));
        turn.face = front;
        turn.backFace = back;
        turn.ctx = ctx;
        turn.geom = { spineX: leftHalf.right - pagesBox.left, pageW, pageH };
        turn.ready = true;
        setTurning(true);

        if (turn.earlyCommit) {
          turn.settle = { from: turn.progress, to: 1, start: now, duration: 860, commit: true };
        } else if (!turn.drag) {
          const adjacent = targetAnchor === nextSpreadAnchor(cur.anchor, total) || targetAnchor === prevSpreadAnchor(cur.anchor);
          turn.settle = { from: turn.progress, to: 1, start: now, duration: adjacent ? 880 : 780, commit: true };
        }
      }

      if (!turn.drag && turn.settle) {
        const motion = turn.settle;
        const t = clamp((now - motion.start) / motion.duration, 0, 1);
        const ease = motion.to === 1 ? t * t * (3 - 2 * t) : 1 - (1 - t) ** 3;
        turn.progress = motion.from + (motion.to - motion.from) * ease;
        if (t === 1) {
          const commit = motion.commit && motion.to > 0;
          stopActive();
          if (commit) onCommit(info.commitPage);
          return;
        }
      }

      if (turn.ctx && turn.face && turn.backFace && turn.geom) {
        drawBookCurl(turn.ctx, {
          front: turn.face, back: turn.backFace, theme: liveTheme,
          progress: turn.progress, forward: info.forward, skew: turn.skew, ...turn.geom,
        });
      }
      frame.current = requestAnimationFrame(tick);
    };
    frame.current = requestAnimationFrame(tick);
  };

  const step = (delta: number) => {
    const { count: total, page: livePage } = propsRef.current;
    const baseAnchor = queued.current?.anchor
      ?? (active.current ? spreadOf(active.current.info.commitPage, total).anchor : spreadOf(livePage, total).anchor);
    let anchor = baseAnchor;
    const dir = delta > 0 ? 1 : -1;
    for (let i = 0; i < Math.abs(delta); i++) {
      const next = dir > 0 ? nextSpreadAnchor(anchor, total) : prevSpreadAnchor(anchor);
      if (next === null) break;
      anchor = next;
    }
    if (anchor !== baseAnchor) begin(anchor, anchor, undefined);
  };

  useImperativeHandle(ref, () => ({
    go: (destPage: number) => {
      const { count: total, page: livePage, onCommit: commit } = propsRef.current;
      const target = spreadOf(destPage, total).anchor;
      if (target === spreadOf(livePage, total).anchor) commit(destPage);
      else begin(target, destPage, undefined);
    },
    step,
    destination: () => active.current?.info.commitPage ?? propsRef.current.page,
  }));

  useEffect(() => {
    if (pending !== null || active.current || queued.current === null) return;
    const next = queued.current;
    queued.current = null;
    begin(next.anchor, next.commitPage);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending, page]);

  const move = (event: PointerEvent<HTMLButtonElement>) => {
    const turn = active.current;
    const drag = turn?.drag;
    if (!turn || !drag || event.pointerId !== drag.id) return;
    const now = performance.now();
    const direction = turn.info.forward ? -1 : 1;
    drag.velocity = direction * (event.clientX - drag.lastX) / Math.max(1, now - drag.lastTime);
    drag.lastX = event.clientX;
    drag.lastTime = now;
    if (Math.hypot(event.clientX - drag.x, 0) >= 6) drag.moved = true;
    const side = turn.info.forward ? 1 : -1;
    const fx = clamp(side * (event.clientX - drag.spineX), -drag.pageW * 0.995, drag.pageW);
    turn.progress = inverseTip(fx, drag.table);
    const relY = (event.clientY - drag.pageTop) / Math.max(1, drag.pageH);
    turn.skew = clamp((relY - 0.5) * 1.5, -0.85, 0.85);
  };

  const release = (event: PointerEvent<HTMLButtonElement>, cancel = false) => {
    const turn = active.current;
    const drag = turn?.drag;
    if (!turn || !drag || event.pointerId !== drag.id) return;
    const tap = !drag.moved && Math.hypot(event.clientX - drag.x) < 6;
    const flick = performance.now() - drag.lastTime < 90 && drag.velocity > 0.55;
    const commit = !cancel && (tap || turn.progress >= 0.24 || (turn.progress > 0.05 && flick));
    suppressClick.current = true;
    turn.drag = undefined;
    turn.skew = 0;
    if (!turn.ready) {
      turn.earlyCommit = commit;
      if (!commit) stopActive();
      return;
    }
    if (cancel && turn.progress < 0.02) {
      stopActive();
      return;
    }
    const remaining = commit ? 1 - turn.progress : turn.progress;
    turn.settle = {
      from: turn.progress, to: commit ? 1 : 0, start: performance.now(),
      duration: tap ? 860 : 170 + remaining * 430, commit,
    };
  };

  const renderHalf = (side: 'left' | 'right'): ReactNode => {
    const steadyPage = side === 'left' ? current.left : current.right;
    let layers: { key: string; p: number | null; visible: boolean; z: number }[];
    if (!pending) {
      layers = [{ key: String(steadyPage ?? 'cover'), p: steadyPage, visible: true, z: 1 }];
    } else if (side === 'left') {
      layers = [
        { key: String(pending.toLeft ?? 'cover'), p: pending.toLeft, visible: true, z: 1 },
        { key: String(pending.fromLeft ?? 'cover'), p: pending.fromLeft, visible: pending.forward || !turning, z: 2 },
      ];
    } else {
      layers = [
        { key: String(pending.toRight ?? 'cover'), p: pending.toRight, visible: true, z: 1 },
        { key: String(pending.fromRight ?? 'cover'), p: pending.fromRight, visible: pending.forward ? !turning : true, z: 2 },
      ];
    }
    const needsBackCapture = pending !== null
      && ((side === 'left' && pending.forward) || (side === 'right' && !pending.forward));
    if (needsBackCapture && pending.leafBack !== null && !layers.some(layer => layer.p === pending.leafBack)) {
      layers.push({ key: `leafback-${pending.leafBack}`, p: pending.leafBack, visible: false, z: 0 });
    }
    return (
      <div className={`spread-half ${side}`} data-half={side}>
        {layers.map(layer => (
          <div
            key={layer.key}
            className="spread-layer"
            data-half={side}
            data-pnum={layer.p ?? 'cover'}
            style={{ zIndex: layer.z, visibility: layer.visible ? 'visible' : 'hidden' }}
            inert={!layer.visible || pending !== null}
          >
            {layer.p === null ? <Endpaper side={side === 'left' ? 'front' : 'back'} /> : children(layer.p)}
          </div>
        ))}
        <div className={`gutter-shade ${side}`} aria-hidden="true" />
      </div>
    );
  };

  const bookStyle = {
    '--left-stack': leftStack,
    '--right-stack': rightStack,
    '--leaf-w': `${pageWidth}px`,
    '--leaf-h': `${pageHeight}px`,
  } as CSSProperties;

  return (
    <div
      className={`bound-book spread-book${turning ? ' is-turning' : ''}`}
      ref={book}
      style={bookStyle}
      data-left={current.left ?? 0}
      data-right={current.right ?? 0}
    >
      <div className="spread-board" aria-hidden="true" />
      <div className="spread-pages">
        <div className="stack-edge left" aria-hidden="true" />
        <div className="stack-edge right" aria-hidden="true" />
        <div className="stack-edge bottom-left" aria-hidden="true" />
        <div className="stack-edge bottom-right" aria-hidden="true" />
        {renderHalf('left')}
        {renderHalf('right')}
        <div className="spine-crease" aria-hidden="true" />
        <canvas ref={overlay} className="spread-turn-canvas" aria-hidden="true" />
        <button
          type="button"
          className="page-edge prev"
          disabled={!canPrev}
          aria-label="翻到上一个跨页"
          title="拖动或点击翻到上一跨页"
          onPointerDown={(e) => {
            if (e.button !== 0 || !e.isPrimary) return;
            suppressClick.current = false;
            if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
            const target = prevSpreadAnchor(spreadOf(propsRef.current.page, propsRef.current.count).anchor);
            if (target !== null) begin(target, target, e);
          }}
          onPointerMove={move}
          onPointerUp={(e) => release(e)}
          onPointerCancel={(e) => release(e, true)}
          onLostPointerCapture={(e) => release(e, true)}
          onClick={(e) => {
            if (!suppressClick.current || !e.detail) {
              const target = prevSpreadAnchor(spreadOf(propsRef.current.page, propsRef.current.count).anchor);
              if (target !== null) begin(target, target);
            }
            suppressClick.current = false;
          }}
        />
        <button
          type="button"
          className="page-edge next"
          disabled={!canNext}
          aria-label="翻到下一个跨页"
          title="拖动或点击翻到下一跨页"
          onPointerDown={(e) => {
            if (e.button !== 0 || !e.isPrimary) return;
            suppressClick.current = false;
            if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
            const target = nextSpreadAnchor(spreadOf(propsRef.current.page, propsRef.current.count).anchor, propsRef.current.count);
            if (target !== null) begin(target, target, e);
          }}
          onPointerMove={move}
          onPointerUp={(e) => release(e)}
          onPointerCancel={(e) => release(e, true)}
          onLostPointerCapture={(e) => release(e, true)}
          onClick={(e) => {
            if (!suppressClick.current || !e.detail) {
              const target = nextSpreadAnchor(spreadOf(propsRef.current.page, propsRef.current.count).anchor, propsRef.current.count);
              if (target !== null) begin(target, target);
            }
            suppressClick.current = false;
          }}
        />
      </div>
      <div className="bookmark-ribbon" aria-hidden="true"><span /></div>
    </div>
  );
});

// Invert the monotonic tip-projection table to find the curl progress whose
// lifted page edge sits directly under the pointer.
function inverseTip(fx: number, table: number[]) {
  if (fx >= table[0]) return 0;
  const last = table.length - 1;
  if (fx <= table[last]) return 1;
  for (let i = 0; i < last; i++) {
    const a = table[i];
    const b = table[i + 1];
    if (a >= fx && b <= fx) {
      const t = a === b ? 0 : (a - fx) / (a - b);
      return (i + t) / (table.length - 1);
    }
  }
  return 0;
}
