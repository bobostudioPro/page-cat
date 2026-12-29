import { useEffect, useRef, useState } from 'react';
import { Bug, Droplets, Sprout, Sparkle } from 'lucide-react';

const care = {
  water: { icon: Droplets, name: '浇水', text: '喝饱水啦！' },
  fertilize: { icon: Sprout, name: '施肥', text: '又长高了一点！' },
  pest: { icon: Bug, name: '驱虫', text: '小虫子飞走了～' },
};
type Care = keyof typeof care;

export function ShelfDecor({ onCare }: { onCare: () => void }) {
  const [effect, setEffect] = useState<{ type: Care; key: number }>();
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const act = (type: Care) => {
    window.clearTimeout(timer.current);
    setEffect({ type, key: performance.now() });
    onCare();
    timer.current = window.setTimeout(() => setEffect(undefined), 2300);
  };

  return (
    <div className={`plant-stage ${effect?.type ?? ''}`}>
      <button className="plant-pot" aria-label="轻点盆栽浇水" onClick={() => act('water')}
        onPointerMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const offset = (e.clientX - rect.left) / rect.width - .5;
          e.currentTarget.style.setProperty('--gleam', (offset + .5) * 100 + '%');
        }}
        onPointerLeave={(e) => e.currentTarget.style.removeProperty('--gleam')}>
        <img src={`${import.meta.env.BASE_URL}decor/pothos.webp`} alt="" draggable={false} />
      </button>
      <div role="group" className="desk-actions" aria-label="照看盆栽">
        {(Object.keys(care) as Care[]).map((key) => {
          const { name, icon: Icon } = care[key];
          return <button key={key} aria-label={`给盆栽${name}`} onClick={() => act(key)}>
            <Icon size={15} />{name}
          </button>;
        })}
      </div>
      <div role="status" className="feedback">{effect && <span key={effect.key}>{care[effect.type].text}</span>}</div>
      {effect && <div key={effect.key} className="plant-vfx" aria-hidden="true">
        {Array.from({ length: effect.type === 'pest' ? 2 : 8 }, (_, i) => {
          const Icon = effect.type === 'pest' ? Bug : Sparkle;
          return <i key={i} style={{ left: (14 + i * 29 % 79) + '%', animationDelay: .09 * i + 's' }}>
            {effect.type !== 'water' && <Icon size={14} fill="currentColor" />}
          </i>;
        })}
      </div>}
    </div>
  );
}
