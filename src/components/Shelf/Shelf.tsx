import { useEffect, useRef, useState } from 'react';
import { LayoutGrid, Library, SearchX, LibraryBig } from 'lucide-react';
import type { ShelfCompanion } from './Study';
import type { Book } from '../../types';
import { UploadSlot } from './UploadSlot';
import { BookSpine } from './BookSpine';
import { cn } from '../../lib/utils';

type Props = {
  books: Book[];
  companions: ShelfCompanion[];
  query: string;
  pullingId?: string;
  onOpen: (book: Book) => void;
  onContext: (book: Book, x: number, y: number) => void;
  onUpload: () => void;
  onClearSearch: () => void;
  onReorder: (rows: string[][]) => void;
};

type DropTarget = { row: number; index: number; left: number };

function arrange(books: Book[], companions: ShelfCompanion[], perRow: number) {
  const count = Math.ceil((books.length + companions.length) / perRow);
  const slots = new Map<number, ShelfCompanion>();
  for (const decor of companions) {
    const base = Math.min(count - 1, decor.row) * perRow;
    let col = Math.min(perRow - 1, Math.floor(perRow * decor.x / 100));
    if (slots.has(base + col)) col += col === perRow - 1 ? -1 : 1;
    slots.set(base + col, decor);
  }
  let index = 0;
  return Array.from({ length: count }, (_, row) => {
    const start = index;
    const cells = Array.from({ length: perRow }, (_, col) => {
      const decor = slots.get(row * perRow + col);
      if (decor || index >= books.length) return decor;
      const book = books[index++];
      return { book, index: index - start - 1 };
    });
    return { cells, start };
  });
}

const filters = ['全部', '在读', '未读', '已读'] as const;
type Filter = typeof filters[number];

function columns() {
  const width = window.innerWidth;
  return width < 360 ? 2 : width < 760 ? 3 : width < 1000 ? 4 : 6;
}

export function Shelf({
  books, companions, query, pullingId, onOpen, onContext, onUpload, onClearSearch, onReorder,
}: Props) {
  const [capacity, setCapacity] = useState(columns);
  const [filter, setFilter] = useState<Filter>('全部');
  const [covers, setCovers] = useState(() => {
    try { return localStorage.getItem('pagecat.view') !== 'spines'; } catch { return true; }
  });
  const [dragId, setDragId] = useState<string | null>(null);
  const [drop, setDrop] = useState<DropTarget | null>(null);
  const bodyRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const resize = () => setCapacity(columns());
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, []);

  const q = query.trim().toLowerCase();
  const canDrag = !q && filter === '全部';
  const filtered = books.filter((book) => {
    const percent = book.percent ?? 0;
    const status = percent >= 1 ? '已读' : percent > 0 ? '在读' : '未读';
    const match = [book.title, book.titleZh, book.author, book.authorZh].some((s) => s?.toLowerCase().includes(q));
    return (filter === '全部' || status === filter) && (!q || match);
  });
  const perRow = covers ? capacity : capacity * 2;
  const rows = arrange(filtered, companions, perRow);

  const finishDrag = () => {
    setDragId(null);
    setDrop(null);
  };

  const handleDragStart = (book: Book, e: React.DragEvent<HTMLDivElement>) => {
    setDragId(book.id);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', book.id);
  };

  const computeDrop = (clientX: number, clientY: number): DropTarget | null => {
    const body = bodyRef.current;
    if (!body) return null;
    const rowElements = [...body.querySelectorAll<HTMLElement>('.shelf-row')];
    if (!rowElements.length) return null;
    const rowRects = rowElements.map((row) => row.getBoundingClientRect());
    let row = rowRects.findIndex((rect) => clientY >= rect.top && clientY <= rect.bottom);
    if (row < 0) {
      row = rowRects.reduce(
        (best, rect, index) =>
          Math.abs((rect.top + rect.bottom) / 2 - clientY) <
          Math.abs((rowRects[best].top + rowRects[best].bottom) / 2 - clientY)
            ? index
            : best,
        0,
      );
    }
    const rowEl = rowElements[row];
    const rowRect = rowRects[row];
    const items = [...rowEl.querySelectorAll<HTMLElement>('.spine-wrap')]
      .map((el) => ({
        index: Number(el.dataset.shelfIndex),
        rect: el.getBoundingClientRect(),
      }))
      .filter((item) => Number.isFinite(item.index))
      .sort((a, b) => a.index - b.index);

    if (!items.length) {
      return { row, index: 0, left: 14 };
    }
    const first = items[0];
    const last = items[items.length - 1];
    if (clientX <= first.rect.left) {
      return { row, index: first.index, left: first.rect.left - rowRect.left };
    }
    if (clientX >= last.rect.right) {
      return { row, index: last.index + 1, left: last.rect.right - rowRect.left + 6 };
    }
    for (const item of items) {
      if (clientX < item.rect.left + item.rect.width / 2) {
        return { row, index: item.index, left: item.rect.left - rowRect.left };
      }
    }
    return { row, index: last.index + 1, left: last.rect.right - rowRect.left + 6 };
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    if (!dragId || !canDrag) return;
    e.preventDefault();
    const target = computeDrop(e.clientX, e.clientY);
    const source = books.findIndex((b) => b.id === dragId);
    if (target && source >= 0) {
      const index = rows[target.row].start + target.index;
      const insert = index > source ? index - 1 : index;
      if (insert !== source) {
        const ids = books.map((b) => b.id);
        ids.splice(source, 1);
        ids.splice(insert, 0, dragId);
        const next = [];
        for (let i = 0; i < ids.length; i += perRow) next.push(ids.slice(i, i + perRow));
        onReorder(next);
      }
    }
    finishDrag();
  };

  return (
    <section className={cn('bookcase', covers ? 'covers' : 'spines', dragId && 'reordering')} aria-label="我的书架">
      <div className="shelf-heading">
        <h2><LibraryBig size={23} />我的书架</h2>
        <div className="shelf-filters" role="group" aria-label="阅读状态">
          {filters.map((item) => (
            <button key={item} aria-pressed={item === filter} onClick={() => setFilter(item)}>{item}</button>
          ))}
        </div>
        <div className="shelf-modes" role="group" aria-label="书架视图">
          {[LayoutGrid, Library].map((Icon, i) => {
            const label = i ? '书脊视图' : '封面视图';
            return <button key={label} aria-pressed={covers === !i} aria-label={label} title={label}
              onClick={() => {
                setCovers(!i);
                try { localStorage.setItem('pagecat.view', i ? 'spines' : 'covers'); } catch { /* Session only. */ }
              }}><Icon size={18} /></button>;
          })}
        </div>
      </div>
      <div
        ref={bodyRef}
        className="bookcase-body"
        style={{ '--cols': perRow } as React.CSSProperties}
        onDragOver={(e) => {
          if (!dragId) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = 'move';
          setDrop(computeDrop(e.clientX, e.clientY));
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDrop(null);
        }}
        onDrop={handleDrop}
      >
        {rows.map(({ cells }, rowIndex) => (
          <div className="shelf-row" key={rowIndex}>
            {cells.map((cell, col) => {
              if (!cell) return <div aria-hidden="true" key={col} />;
              if ('node' in cell) return (
                <div key={cell.item} className={cn('shelf-seat', col === 0 && 'first', col === perRow - 1 && 'last')}>
                  {cell.node}
                </div>
              );
              const { book, index } = cell;
              return (
                <BookSpine
                  key={book.id}
                  book={book}
                  coverView={covers}
                  shelfIndex={index}
                  pulling={pullingId === book.id}
                  draggable={canDrag}
                  dragging={dragId === book.id}
                  reordering={Boolean(dragId)}
                  onOpen={onOpen}
                  onContext={onContext}
                  onDragStart={handleDragStart}
                  onDragEnd={finishDrag}
                />
              );
            })}
            {drop?.row === rowIndex && <span className="shelf-drop-line" style={{ left: drop.left }} aria-hidden="true" />}
            <div className="shelf-board" aria-hidden="true" />
          </div>
        ))}
        {!filtered.length && (
          <div className="shelf-empty" role="status">
            <SearchX />
            <p>{q ? `没有找到「${query}」` : filter !== '全部' ? `没有${filter}的书` : '书架还是空的'}</p>
            {q || filter !== '全部'
              ? <button onClick={() => { onClearSearch(); setFilter('全部'); }}>查看全部</button>
              : <UploadSlot onUpload={onUpload} />}
          </div>
        )}
      </div>
    </section>
  );
}
