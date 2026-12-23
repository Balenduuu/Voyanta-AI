import { useEffect, useState, useRef, useId, type InputHTMLAttributes, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { MapPin } from 'lucide-react';

interface Suggestion {
  name: string;
  value: string;
  label: string;
  kind: string;
  source: string;
  correction: boolean;
}
type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value'> & {
  value: string;
  onValue: (text: string) => void;
  onSelectLocation?: (text: string) => void;
  multipleStops?: boolean;
};
export function LocationInput({ value, onValue, onSelectLocation, multipleStops, ...props }: Props) {
  const ref = useRef<HTMLInputElement>(null);
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [matches, setMatches] = useState<Suggestion[]>([]);
  const [status, setStatus] = useState('');
  const [active, setActive] = useState(-1);
  const [position, setPosition] = useState<CSSProperties>({});
  const prefix = multipleStops ? value.slice(0, value.lastIndexOf(';') + 1) : '';
  const term = value.slice(prefix.length).trim();
  const visible = open && term.length >= 2;
  useEffect(() => {
    if (!visible) return;
    function place() {
      const rect = ref.current?.getBoundingClientRect();
      if (!rect) return;
      const width = Math.min(innerWidth - 24, Math.max(rect.width, 325));
      const below = innerHeight - rect.bottom - 12;
      const above = below < 220 && rect.top > below;
      setPosition({
        position: 'fixed',
        left: Math.max(12, Math.min(rect.left, innerWidth - width - 12)),
        width,
        maxHeight: Math.min(325, above ? rect.top - 12 : below),
        ...(above ? { bottom: innerHeight - rect.top + 5 } : { top: rect.bottom + 5 }),
      });
    }
    place();
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    return () => {
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
    };
  }, [visible]);
  useEffect(() => {
    setMatches([]);
    setActive(-1);
    if (!visible) return;
    setStatus('Finding locations…');
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const r = await fetch('/api/locations/suggest?q=' + encodeURIComponent(term), {
          signal: controller.signal,
        });
        if (!r.ok) throw Error();
        const data = await r.json();
        if (!controller.signal.aborted) {
          setMatches(data.suggestions);
          setStatus(data.message);
        }
      } catch {
        if (!controller.signal.aborted)
          setStatus('Suggestions unavailable. Enter a full location or try again later.');
      }
    }, 370);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [term, visible]);
  function choose(item: Suggestion) {
    const next = (prefix ? prefix + ' ' : '') + item.value;
    setOpen(false);
    onValue(next);
    onSelectLocation?.(next);
  }
  return (
    <>
      <input
        {...props}
        ref={ref}
        maxLength={multipleStops ? 725 : 120}
        autoComplete="off"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={visible}
        aria-controls={visible ? listId : undefined}
        aria-activedescendant={active >= 0 && visible ? listId + '-' + active : undefined}
        value={value}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onChange={(e) => {
          onValue(e.target.value);
          setOpen(true);
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === 'Escape') {
            setOpen(false);
            return;
          }
          if (visible && matches.length && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
            e.preventDefault();
            const index =
              e.key === 'ArrowDown'
                ? (active + 1) % matches.length
                : active <= 0
                  ? matches.length - 1
                  : active - 1;
            setActive(index);
            document.getElementById(listId + '-' + index)?.scrollIntoView({ block: 'nearest' });
          }
          if (e.key === 'Enter') {
            if (visible && matches[active]) {
              e.preventDefault();
              choose(matches[active]);
            }
            setOpen(false);
          }
        }}
      />
      {visible &&
        createPortal(
          <div
            style={position}
            className="z-[3000] overflow-auto rounded-xl border border-slate-200 bg-white shadow-xl text-slate-800 text-sm"
            onMouseDown={(e) => e.preventDefault()}
          >
            <div role="status" className="px-4 py-2 text-xs font-semibold text-blue-700">
              {status || (matches[0]?.correction ? 'Did you mean…' : 'Locations')}
            </div>
            <div role="listbox" id={listId} aria-label="Suggested locations">
              {matches.map((item, i) => (
                <button
                  type="button"
                  tabIndex={-1}
                  id={listId + '-' + i}
                  role="option"
                  aria-selected={active === i}
                  key={item.value}
                  className="flex items-center gap-3 w-full text-left px-4 py-2 hover:bg-blue-50 aria-selected:bg-blue-50"
                  onClick={() => choose(item)}
                >
                  <MapPin size={16} className="shrink-0 text-blue-700" />
                  <span>
                    <strong className="block">{item.label}</strong>
                    <span className="text-xs capitalize text-slate-500">
                      {item.kind} · {item.source}
                    </span>
                  </span>
                </button>
              ))}
            </div>
            {matches.length > 0 && (
              <div className="border-t px-4 py-2 text-[11px] text-slate-500">
                © OpenStreetMap contributors · GeoNames via Open-Meteo
              </div>
            )}
          </div>,
          document.body,
        )}
    </>
  );
}
