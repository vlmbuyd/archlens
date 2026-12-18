import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Layer, Model } from '../../src/shared/model';
import { ArchPane } from './ArchPane';
import { loadModel, subscribe } from './data';
import { canDrill, drillLayout, findModule, type DrillCard } from './drill';
import { DrillPane } from './DrillPane';
import { FlowPane } from './FlowPane';
import { ancestors, buildTree, changesView, defaultExpanded, fullView, isContainer, type Filters } from './graph';
import { LAYER_LABEL } from './labels';
import { Sidebar } from './Sidebar';

type View = 'arch' | 'detail';
type Mode = 'full' | 'changes' | 'split';
type Theme = 'dark' | 'light';

const params = new URLSearchParams(location.search);
const DETAIL_LAYERS: Layer[] = ['code', 'api', 'infra'];

const savedTheme = (): Theme => {
  const q = params.get('theme');
  if (q === 'light' || q === 'dark') return q;
  try {
    return localStorage.getItem('archlens-theme') === 'light' ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
};

/** 저장할 때마다 새로 바뀐 노드를 찾습니다 */
function freshIds(prev: Model, next: Model) {
  const before = new Map(prev.nodes.map((n) => [n.id, n]));
  const after = new Map(next.nodes.map((n) => [n.id, n]));
  const out = new Set<string>();
  for (const n of next.nodes) {
    const p = before.get(n.id);
    if (!p) {
      if (n.diff !== 'removed') out.add(n.id);
    } else if ((n.hash && n.hash !== p.hash) || (n.diff ?? 'unchanged') !== (p.diff ?? 'unchanged')) out.add(n.id);
  }
  for (const p of prev.nodes) if (!after.has(p.id)) out.add(p.id);
  return out;
}

function Icon({ name }: { name: 'sun' | 'moon' | 'sliders' | 'search' }) {
  const common = { width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  if (name === 'sun')
    return (
      <svg {...common}>
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
      </svg>
    );
  if (name === 'moon')
    return (
      <svg {...common}>
        <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z" />
      </svg>
    );
  if (name === 'search')
    return (
      <svg {...common}>
        <circle cx="11" cy="11" r="7" />
        <path d="m20 20-3.5-3.5" />
      </svg>
    );
  return (
    <svg {...common}>
      <path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0" />
      <circle cx="16" cy="6" r="2" />
      <circle cx="10" cy="12" r="2" />
      <circle cx="18" cy="18" r="2" />
    </svg>
  );
}

export function App() {
  const [model, setModel] = useState<Model>();
  const [error, setError] = useState<string>();
  const [live, setLive] = useState<'live' | 'off' | 'building'>('off');
  const [filters, setFilters] = useState<Filters>({ layers: { arch: false, code: true, api: true, infra: true }, showAux: false, showPackages: false });
  const [expanded, setExpanded] = useState<Set<string>>();
  const [view, setView] = useState<View>((params.get('view') as View) ?? 'arch');
  const [mode, setMode] = useState<Mode>((params.get('mode') as Mode) ?? 'split');
  const [selected, setSelected] = useState<string | undefined>(params.get('select') ?? undefined);
  const [drill, setDrill] = useState<string[]>(params.get('drill')?.split(',').filter(Boolean) ?? []);
  const [focus, setFocus] = useState<{ id: string; nonce: number }>();
  const [query, setQuery] = useState('');
  const [direction, setDirection] = useState<'RIGHT' | 'DOWN'>('RIGHT');
  const [theme, setTheme] = useState<Theme>(savedTheme);
  const [menu, setMenu] = useState(false);
  const [fresh, setFresh] = useState<{ ids: Set<string>; at: number }>({ ids: new Set(), at: 0 });
  const prev = useRef<Model | undefined>(undefined);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem('archlens-theme', theme);
    } catch {
      /* 내보낸 파일에서는 저장하지 못할 수 있습니다 */
    }
  }, [theme]);

  const accept = useCallback((m: Model) => {
    if (prev.current) {
      const ids = freshIds(prev.current, m);
      if (ids.size) setFresh({ ids, at: Date.now() });
    }
    prev.current = m;
    setModel(m);
  }, []);

  useEffect(() => {
    loadModel().then(accept, (e) => setError(String(e)));
    return subscribe(accept, setLive);
  }, [accept]);

  // 방금 바뀐 표시는 잠시 뒤 사라집니다
  useEffect(() => {
    if (!fresh.ids.size) return;
    const t = setTimeout(() => setFresh({ ids: new Set(), at: 0 }), 9000);
    return () => clearTimeout(t);
  }, [fresh]);

  const hasArch = !!model?.nodes.some((n) => n.layer === 'arch');
  const effectiveView: View = hasArch ? view : 'detail';

  const tree = useMemo(() => (model ? buildTree(model, filters) : undefined), [model, filters]);
  const treeShape = useMemo(() => (tree ? [...tree.parent.keys()].filter((id) => isContainer(tree, id)).join('|') : ''), [tree]);
  useEffect(() => {
    if (!tree) return;
    setExpanded((p) => {
      if (!p) return defaultExpanded(tree);
      const kept = new Set([...p].filter((id) => isContainer(tree, id)));
      return kept.size ? kept : defaultExpanded(tree);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [treeShape]);

  // 접힌 상자 안에서 바뀐 것도 상자에 표시되도록 조상까지 넓힙니다
  const freshWide = useMemo(() => {
    if (!tree || !fresh.ids.size) return fresh.ids;
    const s = new Set(fresh.ids);
    for (const id of fresh.ids) if (tree.parent.has(id)) for (const a of ancestors(tree, id)) s.add(a);
    return s;
  }, [fresh, tree]);

  const hasDiff = !!model?.diff;
  const effectiveMode: Mode = hasDiff ? mode : 'full';
  const full = useMemo(() => (tree && expanded ? fullView(tree, expanded) : undefined), [tree, expanded]);
  const changes = useMemo(() => (tree && hasDiff && effectiveMode !== 'full' ? changesView(tree) : undefined), [tree, hasDiff, effectiveMode]);

  const toggle = useCallback(
    (id: string) => {
      setExpanded((p) => {
        const next = new Set(p);
        if (next.has(id)) {
          next.delete(id);
          if (tree) for (const k of [...next]) if (ancestors(tree, k).includes(id)) next.delete(k);
        } else next.add(id);
        return next;
      });
    },
    [tree],
  );

  /** 상세 설계도에서 노드를 보이게 펼치고 가운데로 */
  const reveal = useCallback(
    (rawId: string) => {
      if (!tree || !model) return;
      const n = model.nodes.find((x) => x.id === rawId);
      if (n?.layer === 'arch') {
        setView('arch');
        setSelected(rawId);
        return;
      }
      if (rawId.includes('#')) {
        const hit = model.explain && findModule(model, rawId);
        if (hit) {
          setView('arch');
          setDrill([hit.sys, rawId]);
          setSelected(undefined);
          return;
        }
      }
      setView('detail');
      let id = rawId;
      if (!tree.parent.has(id)) {
        if (n && !filters.layers[n.layer]) setFilters((f) => ({ ...f, layers: { ...f.layers, [n.layer]: true } }));
        if (n?.tags?.some((t) => t === 'test' || t === 'config')) setFilters((f) => ({ ...f, showAux: true }));
        if (n?.kind === 'package') setFilters((f) => ({ ...f, showPackages: true }));
        const child = model.nodes.find((x) => x.parent === rawId && tree.parent.has(x.id));
        if (child && n?.kind === 'dir') id = child.id;
      }
      setExpanded((p) => new Set([...(p ?? []), ...ancestors(tree, id)]));
      setSelected(rawId);
      setFocus({ id, nonce: Date.now() });
    },
    [tree, model, filters.layers],
  );

  /** 아키텍처 카드에서 상세 설계도의 해당 폴더로 */
  const openInDetail = useCallback(
    (archId: string) => {
      const n = model?.nodes.find((x) => x.id === archId);
      const root = String(n?.meta?.root ?? '');
      if (n?.path) return reveal(`file:${n.path}`);
      if (root && root !== '.' && model?.nodes.some((x) => x.id === `dir:${root}`)) return reveal(`dir:${root}`);
      setView('detail');
      setSelected(undefined);
    },
    [model, reveal],
  );

  const goDrill = useCallback((path: string[]) => {
    setView('arch');
    setDrill(path);
    setSelected(undefined);
  }, []);

  /** 아키텍처 카드를 두 번 누르면 안으로 들어갑니다 */
  const openArch = useCallback(
    (id: string) => {
      if (model && canDrill(model, id)) goDrill([id]);
      else openInDetail(id);
    },
    [model, goDrill, openInDetail],
  );

  const openCard = useCallback(
    (c: DrillCard) => {
      if (c.drill && c.drill.join('|') !== drill.join('|')) goDrill(c.drill);
      else if (c.open) reveal(c.open);
      else setSelected(c.id);
    },
    [drill, goDrill, reveal],
  );

  const layout = useMemo(() => (model && drill.length ? drillLayout(model, drill) : undefined), [model, drill]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || (e.target as HTMLElement)?.tagName === 'INPUT') return;
      if (selected) setSelected(undefined);
      else if (drill.length) setDrill((d) => d.slice(0, -1));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selected, drill.length]);

  const matches = useMemo(() => {
    if (!model || query.trim().length < 2) return [];
    const q = query.trim().toLowerCase();
    return model.nodes.filter((n) => n.kind !== 'group' && (n.label.toLowerCase().includes(q) || n.path?.toLowerCase().includes(q))).slice(0, 12);
  }, [model, query]);

  if (error) return <div className="bp-loading">{error}</div>;
  if (!model || !tree || !full) return <div className="bp-loading">설계도를 읽는 중입니다</div>;

  const inDrill = effectiveView === 'arch' && drill.length > 0 && !!layout;
  const card = inDrill && selected ? layout!.cards.find((c) => c.id === selected) : undefined;
  const focusId = selected ?? (inDrill ? drill[drill.length - 1] : undefined);
  const crumbLabel = (id: string) => (id.includes('#') ? findModule(model, id)?.module.title ?? id : model.nodes.find((n) => n.id === id)?.label ?? id);
  const d = model.diff?.summary;
  const changedFiles = d ? d.nodes.added + d.nodes.removed + d.nodes.changed : 0;
  const freshFiles = model.nodes.filter((n) => n.kind === 'file' && fresh.ids.has(n.id));
  const freshArch = model.nodes.filter((n) => n.layer === 'arch' && fresh.ids.has(n.id));

  return (
    <div className="bp-app" onClick={() => menu && setMenu(false)}>
      <header className="bp-top">
        <div className="bp-title">
          <span className="bp-logo" aria-hidden />
          <b>{model.name}</b>
          {model.diff && (
            <span className="bp-sub" title={`${model.diff.base.label}와 비교한 변경입니다`}>
              <span className="bp-ref">{model.diff.base.label}</span>
              <span className="muted">대비</span>
              {changedFiles ? (
                <span className="bp-counts">
                  {d!.nodes.added > 0 && <span className="added">+{d!.nodes.added}</span>}
                  {d!.nodes.changed > 0 && <span className="changed">~{d!.nodes.changed}</span>}
                  {d!.nodes.removed > 0 && <span className="removed">-{d!.nodes.removed}</span>}
                </span>
              ) : (
                <span className="muted">변경 없음</span>
              )}
            </span>
          )}
          <span className={`bp-live ${live}`} title={live === 'off' ? '이 화면은 저장해도 다시 그리지 않습니다' : '파일을 저장하면 바로 다시 그립니다'}>
            <i />
            {live === 'live' ? '실시간' : live === 'building' ? '다시 읽는 중' : '고정'}
          </span>
        </div>

        <nav className="bp-tabs">
          {hasArch && (
            <button className={effectiveView === 'arch' ? 'on' : ''} onClick={() => (effectiveView === 'arch' ? goDrill([]) : setView('arch'))}>
              아키텍처
            </button>
          )}
          <button className={effectiveView === 'detail' ? 'on' : ''} onClick={() => setView('detail')}>
            상세 설계도
          </button>
        </nav>

        <div className="bp-tools">
          {effectiveView === 'detail' && hasDiff && (
            <div className="bp-seg">
              {(['full', 'split', 'changes'] as Mode[]).map((m) => (
                <button key={m} className={mode === m ? 'on' : ''} onClick={() => setMode(m)}>
                  {m === 'full' ? '전체' : m === 'split' ? '함께' : '변경만'}
                </button>
              ))}
            </div>
          )}
          <div className="bp-search">
            <Icon name="search" />
            <input placeholder="찾기" value={query} onChange={(e) => setQuery(e.target.value)} />
            {matches.length > 0 && (
              <ul>
                {matches.map((n) => (
                  <li key={n.id}>
                    <button
                      onClick={() => {
                        reveal(n.id);
                        setQuery('');
                      }}
                    >
                      {n.kind === 'file' ? n.path : n.label}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          {effectiveView === 'detail' && (
            <div className="bp-menu-wrap" onClick={(e) => e.stopPropagation()}>
              <button className={`bp-icon ${menu ? 'on' : ''}`} onClick={() => setMenu((x) => !x)} title="보기 설정">
                <Icon name="sliders" />
              </button>
              {menu && (
                <div className="bp-menu">
                  <div className="bp-menu-title">보여 줄 것</div>
                  {DETAIL_LAYERS.map((l) => (
                    <label key={l} className={`bp-opt layer-${l}`}>
                      <input type="checkbox" checked={filters.layers[l]} onChange={() => setFilters((f) => ({ ...f, layers: { ...f.layers, [l]: !f.layers[l] } }))} />
                      <i />
                      {LAYER_LABEL[l]}
                    </label>
                  ))}
                  <label className="bp-opt">
                    <input type="checkbox" checked={filters.showAux} onChange={(e) => setFilters((f) => ({ ...f, showAux: e.target.checked }))} />
                    <i />
                    테스트와 설정 파일
                  </label>
                  <label className="bp-opt">
                    <input type="checkbox" checked={filters.showPackages} onChange={(e) => setFilters((f) => ({ ...f, showPackages: e.target.checked }))} />
                    <i />
                    외부 패키지
                  </label>
                  <div className="bp-menu-title">배치</div>
                  <div className="bp-seg wide">
                    <button className={direction === 'RIGHT' ? 'on' : ''} onClick={() => setDirection('RIGHT')}>가로</button>
                    <button className={direction === 'DOWN' ? 'on' : ''} onClick={() => setDirection('DOWN')}>세로</button>
                  </div>
                  <div className="bp-menu-row">
                    <button className="bp-btn" onClick={() => setExpanded(defaultExpanded(tree))}>처음 모양</button>
                    <button className="bp-btn" onClick={() => setExpanded(new Set())}>모두 접기</button>
                  </div>
                  <div className="bp-menu-title">선</div>
                  <div className="bp-legend">
                    <span><i className="line import" />import</span>
                    <span><i className="line calls" />API 호출</span>
                    <span><i className="line handles" />API 처리</span>
                    <span><i className="line infra" />인프라</span>
                  </div>
                </div>
              )}
            </div>
          )}
          <button className="bp-icon" onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))} title={theme === 'dark' ? '밝은 화면으로' : '어두운 화면으로'}>
            <Icon name={theme === 'dark' ? 'sun' : 'moon'} />
          </button>
        </div>
      </header>

      <main className={`bp-main view-${effectiveView} mode-${effectiveMode}`}>
        <div className="bp-panes">
          {inDrill ? (
            <DrillPane model={model} layout={layout!} pathKey={drill.join('|')} selected={selected} fresh={freshWide} onSelect={setSelected} onOpen={openCard} />
          ) : effectiveView === 'arch' ? (
            <ArchPane model={model} selected={selected} fresh={fresh.ids} onSelect={setSelected} onOpen={openArch} />
          ) : (
            <>
              {effectiveMode !== 'changes' && (
                <FlowPane key="full" title={hasDiff ? '전체' : '전체 설계도'} vis={full} selected={selected} focusId={focus} onSelect={setSelected} onToggle={toggle} direction={direction} fresh={freshWide} />
              )}
              {effectiveMode !== 'full' && changes && (
                <FlowPane
                  key="changes"
                  title="바뀐 부분"
                  vis={changes}
                  selected={selected}
                  focusId={focus}
                  onSelect={setSelected}
                  direction={direction}
                  fresh={freshWide}
                  empty={changes.empty ? '바뀐 설계가 없습니다' : undefined}
                />
              )}
            </>
          )}
          {effectiveView === 'arch' && !inDrill && <ArchLegend hasDiff={hasDiff} />}
          {inDrill && (
            <nav className="bp-crumbs">
              <button className="bp-crumb-back" onClick={() => setDrill((d) => d.slice(0, -1))} title="한 단계 위로">
                ‹
              </button>
              <button onClick={() => goDrill([])}>전체</button>
              {drill.map((id, i) => (
                <span key={id}>
                  <i>›</i>
                  <button className={i === drill.length - 1 ? 'on' : ''} onClick={() => goDrill(drill.slice(0, i + 1))}>
                    {crumbLabel(id)}
                  </button>
                </span>
              ))}
            </nav>
          )}
          {fresh.ids.size > 0 && (freshFiles.length > 0 || freshArch.length > 0) && (
            <div className="bp-toast" key={fresh.at}>
              <span className="bp-pulse-dot" />
              <span>
                방금 바뀜
                <b>{freshFiles.length ? ` ${freshFiles[0].path?.split('/').pop()}${freshFiles.length > 1 ? ` 외 ${freshFiles.length - 1}개` : ''}` : ` ${freshArch[0].label}`}</b>
                {freshArch.length > 0 && freshFiles.length > 0 && <span className="muted">, {freshArch.map((a) => a.label).slice(0, 3).join(', ')}에 반영</span>}
              </span>
              {freshFiles.length > 0 && <button onClick={() => reveal(freshFiles[0].id)}>보기</button>}
            </div>
          )}
        </div>
        <Sidebar
          model={model}
          focusId={effectiveView === 'arch' ? focusId : selected}
          explicit={!!selected}
          card={card}
          drill={effectiveView === 'arch' ? drill : []}
          onReveal={reveal}
          onSelect={setSelected}
          onOpenDetail={openInDetail}
          onDrill={goDrill}
          onClose={() => setSelected(undefined)}
        />
      </main>
    </div>
  );
}

function ArchLegend({ hasDiff }: { hasDiff: boolean }) {
  return (
    <div className="bp-floating-legend">
      <span><i className="line calls" />API 호출</span>
      <span><i className="line import" />코드 사용</span>
      <span><i className="line data" />데이터</span>
      <span><i className="line infra" />빌드와 배포</span>
      {hasDiff && (
        <>
          <span><i className="dot added" />추가</span>
          <span><i className="dot changed" />변경</span>
          <span><i className="dot removed" />삭제</span>
        </>
      )}
    </div>
  );
}
