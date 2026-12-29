import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BookOpen, BookMarked, Files, ChartPie, CloudUpload, MoonStar, Sun, Plus, Search, Settings, X } from 'lucide-react';
import { useLibrary } from '../state/library';
import { Logo } from '../components/ui/Logo';
import { useStudy } from '../components/Shelf/Study';
import { Shelf } from '../components/Shelf/Shelf';
import { BookOpenOverlay } from '../components/Shelf/BookOpenOverlay';
import { BookMenu } from '../components/Shelf/BookMenu';
import { BookDetails } from '../components/Shelf/BookDetails';
import { UploadDialog } from '../components/ui/UploadDialog';
import { SettingsDialog } from '../components/ui/SettingsDialog';
import { Modal } from '../components/ui/Modal';
import type { Book } from '../types';
import { rerange } from '../lib/utils';

const BEIJING = 'Asia/Shanghai';

function beijingHour(now: Date) {
  return Number(
    new Intl.DateTimeFormat('en-GB', { timeZone: BEIJING, hour: '2-digit', hourCycle: 'h23' }).format(now),
  );
}

function greeting(now: Date) {
  const h = beijingHour(now);
  if (h < 5) return '夜深了';
  if (h < 11) return '早上好';
  if (h < 14) return '午安';
  if (h < 18) return '下午好';
  return '晚上好';
}

function today(now: Date) {
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: BEIJING,
    month: 'long',
    day: 'numeric',
    weekday: 'long',
  }).format(now);
}

function beijingTime(now: Date) {
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: BEIJING,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).format(now);
}

function useBeijingNow() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);
  return now;
}

function Greeting() {
  const now = useBeijingNow();
  const hour = beijingHour(now);
  const Icon = hour < 5 || hour >= 18 ? MoonStar : Sun;
  return <>
    <div className="hero-kicker">
      <Icon size={17} />
      {today(now).replace('星期', '  星期')}
      <i />
      <time dateTime={now.toISOString()}>北京时间 {beijingTime(now)}</time>
    </div>
    <h1>{greeting(now)}，<em>读书人</em><svg viewBox="0 0 44 42" aria-hidden="true">
      <path d="M14 5Q15 20 26 20Q15 21 14 36Q13 21 2 20Q13 20 14 5M32 0Q33 8 40 9Q33 10 32 18Q31 10 24 9Q31 8 32 0M33 24Q34 29 38 30Q34 31 33 36Q32 31 28 30Q32 29 33 24"/>
    </svg></h1>
  </>;
}

export function LibraryPage() {
  const navigate = useNavigate();
  const search = useRef<HTMLInputElement>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  useLayoutEffect(() => {
    if (searchOpen) search.current?.focus();
  }, [searchOpen]);
  useEffect(() => {
    const shortcut = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey || document.querySelector('[role="dialog"]')) return;
      if (e.target instanceof HTMLElement && e.target.closest('input,textarea,[contenteditable]')) return;
      e.preventDefault();
      setSearchOpen(true);
      search.current?.focus();
    };
    document.addEventListener('keydown', shortcut);
    return () => document.removeEventListener('keydown', shortcut);
  }, []);
  const { books, status, error, initialize, removeBook, reorderBooks } = useLibrary();
  const [query, setQuery] = useState('');
  const [uploadOpen, setUploadOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [opening, setOpening] = useState<Book | null>(null);
  const [pullingId, setPullingId] = useState<string>();
  const [menu, setMenu] = useState<{ book: Book; x: number; y: number } | null>(null);
  const [details, setDetails] = useState<Book | null>(null);
  const [confirmRemove, setConfirmRemove] = useState<Book | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const { study, companions } = useStudy(dragActive);
  const [incoming, setIncoming] = useState<File[]>([]);
  const dragDepth = useRef(0);

  useEffect(() => {
    void initialize();
  }, [initialize]);

  useEffect(() => {
    if (!dragActive) return;
    document.body.classList.add('pagecat-dragging');
    return () => document.body.classList.remove('pagecat-dragging');
  }, [dragActive]);

  useEffect(() => {
    const onDragEnter = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes('Files')) return;
      e.preventDefault();
      dragDepth.current++;
      setDragActive(true);
    };
    const onDragOver = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes('Files')) e.preventDefault();
    };
    const onDragLeave = (e: DragEvent) => {
      dragDepth.current = Math.max(0, dragDepth.current - 1);
      if (dragDepth.current === 0) setDragActive(false);
    };
    const onDrop = (e: DragEvent) => {
      e.preventDefault();
      dragDepth.current = 0;
      setDragActive(false);
      const files = [...(e.dataTransfer?.files ?? [])].filter(
        (f) => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf'),
      );
      if (files.length) {
        setIncoming(files);
        setUploadOpen(true);
      }
    };
    window.addEventListener('dragenter', onDragEnter);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragenter', onDragEnter);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
    };
  }, []);

  const recent = useMemo(() => {
    return [...books]
      .filter((b) => b.percent || b.lastOpenedAt)
      .sort((a, b) => (b.lastOpenedAt ?? b.createdAt) - (a.lastOpenedAt ?? a.createdAt))[0];
  }, [books]);

  const totalPages = useMemo(() => books.reduce((sum, b) => sum + b.pageCount, 0), [books]);
  const avgProgress = useMemo(
    () => (books.length ? books.reduce((sum, b) => sum + (b.percent ?? 0), 0) / books.length : 0),
    [books],
  );

  const requestOpen = (book: Book) => {
    if (pullingId || opening) return;
    setMenu(null);
    setDetails(null);
    setPullingId(book.id);
    window.setTimeout(() => setOpening(book), 200);
  };

  const finishOpen = () => {
    if (!opening) {
      setPullingId(undefined);
      return;
    }
    const id = opening.id;
    setOpening(null);
    setPullingId(undefined);
    navigate(`/read/${id}`);
  };

  const handleRemove = async (book: Book) => {
    setConfirmRemove(null);
    await removeBook(book.id);
    if (opening?.id === book.id) setOpening(null);
  };

  if (status === 'loading' || status === 'idle') {
    return (
      <div className="library loading-room">
        <div className="loading-inner">
          <Logo light />
          <div className="loading-shelf">
            <span className="loading-book" />
            <span className="loading-book b2" />
            <span className="loading-book b3" />
            <span className="loading-cat">PAGECAT</span>
          </div>
          <p>正在把书搬上书架…</p>
          <div className="loading-dots"><i /><i /><i /></div>
        </div>
      </div>
    );
  }

  if (status === 'error') {
    return (
      <div className="library loading-room">
        <div className="loading-inner">
          <Logo light />
          <p>书架没有整理成功：{error}</p>
          <button className="btn btn-brass" onClick={() => window.location.reload()}>
            再试一次
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="library">
      <div className="library-shell">
        <header className="site-header">
          <Logo light />
          <div className="header-spacer" />
          <label className={`search-box ${searchOpen ? 'open' : ''}`}>
            <Search size={15} />
            <input
              ref={search}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setQuery('');
                  setSearchOpen(false);
                  e.currentTarget.blur();
                }
              }}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索书名或作者"
              aria-label="搜索书架"
            />
            {!query && <kbd>/</kbd>}
            {query && (
              <button
                className="search-clear"
                onClick={(e) => {
                  e.preventDefault();
                  setQuery('');
                }}
                aria-label="清除搜索"
              >
                <X size={13} />
              </button>
            )}
          </label>
          <button className="icon-btn on-dark mobile-search-btn" onClick={() => {
            setSearchOpen(!searchOpen);
            if (searchOpen) setQuery('');
          }} aria-label="搜索">
            {searchOpen ? <X size={18} /> : <Search size={18} />}
          </button>
          <button className="btn btn-brass header-add" onClick={() => setUploadOpen(true)}>
            <Plus size={18} />
            上架书籍
          </button>
          <button className="icon-btn on-dark header-settings" onClick={() => setSettingsOpen(true)} aria-label="书房设置">
            <Settings size={20} />
          </button>
        </header>

        <section className="hero">
          {study}
          <div className="hero-copy">
            <Greeting />
            <div className="hero-stats">
              <span><BookMarked /> <b>{books.length}</b> 本藏书</span>
              <span><Files /> <b>{totalPages.toLocaleString('zh-CN')}</b> 页</span>
              <span><ChartPie /> 平均进度 <b>{Math.round(avgProgress * 100)}%</b></span>
            </div>
            {recent && (
              <button className="continue-card" onClick={() => requestOpen(recent)}>
                <span className="continue-cover" style={{ backgroundColor: recent.accent }}>
                  {recent.cover ? <img src={recent.cover} alt="" /> : (recent.titleZh || recent.title).slice(0, 2)}
                </span>
                <span className="continue-info">
                  <span className="continue-kicker">上次读到</span>
                  <strong>{recent.titleZh || recent.title}</strong>
                  <span className="continue-meta">
                    第 {recent.lastPage ?? 1} / {recent.pageCount} 页 <span>{rerange(recent.percent ?? 0)}</span>
                  </span>
                  <span className="continue-progress">
                    <span style={{ width: rerange(recent.percent ?? 0) }} />
                  </span>
                </span>
                <span className="continue-action"><BookOpen size={16} />继续阅读</span>
              </button>
            )}
          </div>
        </section>

        <Shelf
          companions={companions}
          books={books}
          query={query}
          pullingId={pullingId}
          onOpen={requestOpen}
          onContext={(book, x, y) => setMenu({ book, x, y })}
          onUpload={() => setUploadOpen(true)}
          onClearSearch={() => setQuery('')}
          onReorder={(rows) => void reorderBooks(rows)}
        />

        <footer className="site-footer">
          <span>© @bobostudio 2026</span>
        </footer>
      </div>

      {dragActive && (
        <div className="global-drop">
          <div className="global-drop-card">
            <CloudUpload size={26} />
            <strong>松手，把书放上书架</strong>
            <span>支持 PDF，只保存在你的浏览器里</span>
          </div>
        </div>
      )}

      {opening && <BookOpenOverlay book={opening} onDone={finishOpen} />}

      {menu && (
        <BookMenu
          book={menu.book}
          x={menu.x}
          y={menu.y}
          onClose={() => setMenu(null)}
          onOpen={(book) => {
            setMenu(null);
            requestOpen(book);
          }}
          onDetails={(book) => {
            setMenu(null);
            setDetails(book);
          }}
          onRemove={(book) => {
            setMenu(null);
            setConfirmRemove(book);
          }}
        />
      )}

      <BookDetails
        book={details}
        onClose={() => setDetails(null)}
        onOpen={(book) => {
          setDetails(null);
          requestOpen(book);
        }}
        onRemove={(book) => {
          setDetails(null);
          setConfirmRemove(book);
        }}
      />

      <Modal
        open={!!confirmRemove}
        onClose={() => setConfirmRemove(null)}
        title="从书架上取下？"
        subtitle={confirmRemove ? `《${confirmRemove.titleZh || confirmRemove.title}》的 PDF、划线、笔记和对话都会从本机删除。` : undefined}
      >
        <div className="confirm-actions">
          <button className="btn btn-quiet" onClick={() => setConfirmRemove(null)}>
            再想想
          </button>
          <button className="btn btn-danger" onClick={() => confirmRemove && void handleRemove(confirmRemove)}>
            取下这本书
          </button>
        </div>
      </Modal>

      <UploadDialog open={uploadOpen} onClose={() => setUploadOpen(false)} initialFiles={incoming} onConsumed={() => setIncoming([])} />
      <SettingsDialog open={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </div>
  );
}
