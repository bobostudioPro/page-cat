import { useEffect, useRef, useState } from 'react';
import { Fish, Heart, Volleyball } from 'lucide-react';
import { cn } from '../../lib/utils';

const actions = {
  happy: { label: '摸摸', icon: Heart, line: '呼噜呼噜…', duration: 1900 },
  eating: { label: '喂食', icon: Fish, line: '是小鱼干！', duration: 2500 },
  playing: { label: '逗猫', icon: Volleyball, line: '抓到啦！', duration: 2050 },
  stretching: { label: '伸懒腰', icon: Heart, line: '伸个懒腰～', duration: 1800 },
};
const poses = ['sleeping', 'awake', 'happy', 'watching', 'playing', 'stretching'] as const;
const decor = `${import.meta.env.BASE_URL}decor/`;
type Action = keyof typeof actions;
type Props = { watching: boolean; plantRight: boolean; dragActive: boolean };

export function ShelfCat({ watching, plantRight, dragActive }: Props) {
  const [action, setAction] = useState<Action>();
  const [awake, setAwake] = useState(false);
  const [beat, setBeat] = useState(0);
  const stage = useRef<HTMLDivElement>(null);
  const [lookingUp, setLookingUp] = useState(false);
  const timer = useRef(0);
  const snooze = useRef(0);
  const lastPet = useRef(0);
  const stroke = useRef({ x: 0, y: 0, last: 0, moved: false });
  const ballStart = useRef(0);

  useEffect(() => () => {
    window.clearTimeout(timer.current);
    window.clearTimeout(snooze.current);
  }, []);

  const wake = () => {
    setAwake(true);
    window.clearTimeout(snooze.current);
    snooze.current = window.setTimeout(() => setAwake(false), 6500);
  };

  const act = (next: Action) => {
    wake();
    window.clearTimeout(timer.current);
    if (next === action) {
      for (const animation of stage.current?.getAnimations({ subtree: true }) ?? []) {
        if (animation instanceof CSSAnimation && ['roll', 'serve'].includes(animation.animationName)) {
          animation.currentTime = 0;
        }
      }
    }
    setAction(next);
    setBeat((value) => value + 1);
    timer.current = window.setTimeout(() => setAction(undefined), actions[next].duration);
  };

  const pet = (event: React.MouseEvent) => {
    if (event.detail && stroke.current.moved) return;
    const now = performance.now();
    const double = lastPet.current && now - lastPet.current < 350;
    lastPet.current = double ? 0 : now;
    act(double ? 'stretching' : 'happy');
  };

  const track = (event?: React.PointerEvent<HTMLButtonElement>) => {
    const box = event?.currentTarget.getBoundingClientRect();
    if (event && event.currentTarget.hasPointerCapture(event.pointerId)) {
      const { x, y, last } = stroke.current;
      const now = performance.now();
      if (Math.hypot(event.clientX - x, event.clientY - y) > 12 && now - last > 750) {
        stroke.current = { x: event.clientX, y: event.clientY, last: now, moved: true };
        lastPet.current = 0;
        act('happy');
      }
    }
    if (event && box) {
      const x = (event.clientX - box.left) / box.width;
      if (x > .69) setLookingUp(true);
      if (x < .5) setLookingUp(false);
    } else setLookingUp(false);
  };

  const mood = action ?? (awake || watching || dragActive ? 'awake' : 'sleeping');
  const pose = mood === 'eating' ? 'sleeping'
    : mood === 'awake' && (watching ? plantRight : lookingUp) ? 'watching' : mood;
  return (
    <div ref={stage} className={cn('cat-stage', mood, dragActive && 'drag-alert', !action && watching && (plantRight ? 'look-right' : 'look-left'))}>
      <button className="cat-pet" aria-label="摸摸猫，双击让它伸懒腰"
        onPointerDown={(e) => {
          if (!e.isPrimary || e.button !== 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          stroke.current = { x: e.clientX, y: e.clientY, last: -750, moved: false };
        }}
        onPointerEnter={wake} onFocus={wake} onPointerMove={track} onPointerLeave={() => track()} onClick={pet}>
        {poses.map(name => <img key={name} className={cn('cat-pose', name, pose === name && 'shown')}
          src={`${decor}tabby-${name}.webp`} draggable={false} alt="" />)}
      </button>
      <button className="cat-toy" aria-label="把毛线球推给猫玩"
        onPointerDown={(e) => {
          if (!e.isPrimary || e.button !== 0) return;
          wake();
          e.currentTarget.style.removeProperty('--roll-from');
          ballStart.current = e.clientX;
          e.currentTarget.setPointerCapture(e.pointerId);
          e.currentTarget.classList.add('rolling');
        }}
        onPointerMove={(e) => {
          const ball = e.currentTarget;
          if (!ball.hasPointerCapture(e.pointerId)) return;
          const offset = Math.max(-1, Math.min(.85, (e.clientX - ballStart.current) / ball.clientWidth));
          ball.style.setProperty('--roll-from', `translateX(${offset * 100}%) rotate(${offset * 115}deg)`);
        }}
        onAnimationEnd={(e) => e.currentTarget.style.removeProperty('--roll-from')}
        onLostPointerCapture={(e) => e.currentTarget.classList.remove('rolling')}
        onClick={() => act('playing')}>
        <img src={decor + 'wool.webp'} alt="" draggable={false} />
      </button>
      <img className="cat-bowl" src={decor + 'sardines.webp'} alt="" draggable={false} />
      <div role="status" className="feedback">
        {action && <span key={beat}>{actions[action].line}</span>}
        {dragActive && !action && <span>又有新书了？</span>}
      </div>
      {action === 'happy' && <div className="cat-hearts" key={beat} aria-hidden="true">
        {[0,1,2].map((i) => <Heart key={i} size={15} fill="currentColor" />)}
      </div>}
      <div role="group" className="desk-actions" aria-label="陪猫玩">
        {(['happy', 'eating', 'playing'] as const).map((key) => {
          const { icon: Icon, label } = actions[key];
          return <button key={key} onClick={() => act(key)} title={key === 'happy' ? '双击猫咪伸懒腰' : label}>
            <Icon size={15} />{label}
          </button>;
        })}
      </div>
    </div>
  );
}
