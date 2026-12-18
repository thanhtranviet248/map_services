import { useEffect, useRef, useState } from 'react';
import { Place, search } from '../api';

interface Props {
  placeholder: string;
  value: Place | null;
  onSelect: (p: Place | null) => void;
  near?: () => { lat: number; lon: number } | undefined;
  onError?: (msg: string) => void;
  badge?: string;
}

/** Ô tìm kiếm có gợi ý (autocomplete) qua Nominatim, debounce 350ms */
export default function SearchBox({ placeholder, value, onSelect, near, onError, badge }: Props) {
  const [text, setText] = useState(value?.name ?? '');
  const [items, setItems] = useState<Place[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [active, setActive] = useState(-1);
  const typed = useRef(false);

  useEffect(() => { setText(value?.name ?? ''); }, [value]);

  useEffect(() => {
    if (!typed.current || text.trim().length < 2) { setItems([]); return; }
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      setLoading(true);
      try {
        const r = await search(text.trim(), near?.(), ctrl.signal);
        setItems(r);
        setOpen(true);
        setActive(-1);
      } catch (e) {
        if ((e as Error).name !== 'AbortError') onError?.((e as Error).message);
      } finally {
        setLoading(false);
      }
    }, 350);
    return () => { clearTimeout(t); ctrl.abort(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);

  const choose = (p: Place) => {
    typed.current = false;
    setText(p.name);
    setOpen(false);
    onSelect(p);
  };

  return (
    <div className="searchbox">
      {badge && <span className="badge">{badge}</span>}
      <input
        value={text}
        placeholder={placeholder}
        onChange={(e) => { typed.current = true; setText(e.target.value); }}
        onFocus={() => items.length && setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (!open || !items.length) return;
          if (e.key === 'ArrowDown') { setActive((a) => Math.min(a + 1, items.length - 1)); e.preventDefault(); }
          else if (e.key === 'ArrowUp') { setActive((a) => Math.max(a - 1, 0)); e.preventDefault(); }
          else if (e.key === 'Enter') choose(items[Math.max(active, 0)]);
          else if (e.key === 'Escape') setOpen(false);
        }}
      />
      {loading && <span className="spinner" />}
      {text && !loading && (
        <button className="clear" title="Xoá" onClick={() => { typed.current = false; setText(''); setItems([]); onSelect(null); }}>×</button>
      )}
      {open && items.length > 0 && (
        <ul className="suggestions">
          {items.map((p, i) => (
            <li key={p.place_id} className={i === active ? 'active' : ''} onMouseDown={() => choose(p)}>
              <b>{p.name}</b>
              <small>{p.display_name}</small>
            </li>
          ))}
        </ul>
      )}
      {open && !loading && typed.current && text.trim().length >= 2 && items.length === 0 && (
        <ul className="suggestions"><li className="empty">Không tìm thấy địa điểm</li></ul>
      )}
    </div>
  );
}
