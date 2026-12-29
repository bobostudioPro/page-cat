import { useEffect, useRef, useState, type ReactNode } from 'react';
import { GripVertical } from 'lucide-react';
import { ShelfCat } from './ShelfCat';
import { ShelfDecor } from './ShelfDecor';
import { cn } from '../../lib/utils';

type Item = 'cat' | 'plant';
type Location = { x: number; row: number | null };
type Positions = Record<Item, Location>;
export type ShelfCompanion = { item: Item; node: ReactNode; row: number; x: number };
const positionKey = 'pagecat.desk.v1';
const initial: Positions = { cat: { x: 54, row: null }, plant: { x: 78, row: null } };
const clamp = (x: number, min: number, max: number) => Math.min(max, Math.max(min, x));

function place(item: Item, target: Location, current: Positions): Positions {
  if (target.row !== null) return { ...current, [item]: target };
  const next = { ...current, [item]: target };
  let cat = clamp(next.cat.x, 47, 71);
  let plant = clamp(next.plant.x, 40, 82);
  if (next.cat.row === null && next.plant.row === null) {
    // Leave extra room for the yarn when the plant is on the cat's left.
    if (cat < plant) {
      cat = Math.min(cat, 59);
      if (item === 'cat') plant = Math.max(plant, cat + 23);
      else {
        plant = Math.max(70, plant);
        cat = Math.min(cat, plant - 23);
      }
    } else {
      cat = Math.max(cat, 66);
      plant = Math.min(plant, cat - 26);
    }
  }
  return {
    cat: next.cat.row === null ? { x: cat, row: null } : next.cat,
    plant: next.plant.row === null ? { x: plant, row: null } : next.plant,
  };
}

function loadPositions(): Positions {
  try {
    const saved = JSON.parse(localStorage.getItem(positionKey) ?? 'null');
    for (const item of ['cat','plant']) {
      if (!Number.isFinite(saved?.[item]?.x) || saved[item].x < 0 || saved[item].x > 100) return initial;
      const row = saved[item].row;
      if (row !== null && (!Number.isInteger(row) || row < 0)) return initial;
    }
    return saved;
  } catch { return initial; }
}

function surfaces() {
  return Array.from(document.querySelectorAll<HTMLElement>('.bookcase .shelf-row'));
}

export function useStudy(dragActive: boolean) {
  const [dim, setDim] = useState(false);
  const [watching, setWatching] = useState(false);
  const [items, setItems] = useState(loadPositions);
  const [moving, setMoving] = useState<Item>();
  const [active, setActive] = useState<Item>();
  const scene = useRef<HTMLDivElement>(null);
  const dismissTimer = useRef(0);
  const activate = (item?: Item) => {
    window.clearTimeout(dismissTimer.current);
    setActive(item);
  };
  const watchTimer = useRef<number>(0);
  const drag = useRef<{ x: number; y: number; center: number; scroll: number } | null>(null);

  useEffect(() => {
    const close = (event: PointerEvent) => {
      if (!(event.target as Element).closest('.companion')) setActive(undefined);
    };
    document.addEventListener('pointerdown', close);
    return () => {
      document.removeEventListener('pointerdown', close);
      window.clearTimeout(dismissTimer.current);
      window.clearTimeout(watchTimer.current);
    };
  }, []);

  const watchPlant = () => {
    setWatching(true);
    window.clearTimeout(watchTimer.current);
    watchTimer.current = window.setTimeout(() => setWatching(false), 2800);
  };

  const save = (next: Positions) => {
    setItems(next);
    try { localStorage.setItem(positionKey, JSON.stringify(next)); } catch { /* Session only. */ }
  };

  const companions: ShelfCompanion[] = [];
  const desk: ReactNode[] = [];
  for (const item of ['cat', 'plant'] as const) {
    const name = item === 'cat' ? '猫' : '盆栽';
    const { row, x } = items[item];
    const node = (
      <div key={item}
        className={cn('companion', 'shelf-' + item, moving === item && 'moving', active === item && 'engaged')}
        style={{ left: row === null ? x + '%' : undefined }}
        onPointerDown={() => activate(item)}
        onPointerEnter={(e) => { if (e.pointerType === 'mouse' && !moving) activate(item); }}
        onPointerLeave={(e) => {
          if (e.pointerType !== 'mouse' || moving) return;
          dismissTimer.current = window.setTimeout(() => setActive(undefined), 200);
        }}
        onFocus={() => activate(item)}
        onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setActive(undefined); }}
        onKeyDown={(e) => { if (e.key === 'Escape') setActive(undefined); }}
      >
        {item === 'cat'
          ? <ShelfCat watching={watching} plantRight={items.plant.x > items.cat.x} dragActive={dragActive} />
          : <ShelfDecor onCare={watchPlant} />}
        <button className="desk-grip" aria-label={`移动${name}，使用方向键或拖动，Home 复位`} title="拖动到书桌或书架，双击复位"
          onKeyDown={(e) => {
            if (e.key === 'Home') save(initial);
            if (!e.key.startsWith('Arrow')) return;
            e.preventDefault();
            const step = row === null ? 2 : 15;
            if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
              save(place(item, { row, x: clamp(x + (e.key === 'ArrowLeft' ? -step : step), 0, 100) }, items));
            } else {
              const index = clamp((row ?? -1) + (e.key === 'ArrowUp' ? -1 : 1), -1, surfaces().length - 1);
              save(place(item, { row: index < 0 ? null : index, x }, items));
            }
          }}
          onDoubleClick={() => save(initial)}
          onPointerDown={(e) => {
            if (!e.isPrimary || !scene.current) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            const box = e.currentTarget.parentElement!.getBoundingClientRect();
            drag.current = { x: e.clientX, y: e.clientY, center: box.left + box.width / 2, scroll: window.scrollY };
            setMoving(item);
          }}
          onPointerMove={(e) => {
            if (!drag.current || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
            const start = drag.current;
            e.currentTarget.parentElement!.style.translate =
              `${e.clientX - start.x}px ${e.clientY - start.y + window.scrollY - start.scroll}px`;
          }}
          onPointerUp={(e) => {
            const start = drag.current;
            if (!start || !scene.current || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
            if (Math.hypot(e.clientX - start.x, e.clientY - start.y) < 3) return;
            const rows = surfaces();
            const index = rows.findIndex((el) => {
              const rect = el.getBoundingClientRect();
              return e.clientY >= rect.top - 16 && e.clientY <= rect.bottom + 16;
            });
            const rect = (rows[index] ?? scene.current).getBoundingClientRect();
            if (index < 0 && e.clientY > rect.bottom + 20) return;
            const center = start.center + e.clientX - start.x;
            drag.current = null;
            setMoving(undefined);
            e.currentTarget.parentElement!.style.removeProperty('translate');
            save(place(item, { row: index < 0 ? null : index, x: clamp((center - rect.left) / rect.width * 100, 0, 100) }, items));
          }}
          onLostPointerCapture={(e) => {
            e.currentTarget.parentElement!.style.removeProperty('translate');
            drag.current = null;
            setMoving(undefined);
          }}
        ><GripVertical size={16} /></button>
      </div>
    );
    if (row === null) desk.push(node);
    else companions.push({ item, node, row, x });
  }

  const study = (
    <div className={cn('study', dim && 'dim')} ref={scene}>
      <div className="study-art" aria-hidden="true" />
      <div className="lamp-glow" aria-hidden="true" />
      <div className="motes" aria-hidden="true">
        {Array.from({length: 21}, (_, i) => <i key={i} style={{
          left: (18 + i * 31 % 71) + '%', top: (10 + i * 29 % 73) + '%',
          animationDelay: -i * 1.7 + 's', animationDuration: (5 + i % 7) + 's',
        }} />)}
      </div>
      <button className="lamp-switch" aria-label="台灯" title={dim ? '调亮台灯' : '调暗台灯'}
        aria-pressed={!dim} onClick={() => setDim(!dim)} />
      {desk}
    </div>
  );
  return { study, companions };
}
