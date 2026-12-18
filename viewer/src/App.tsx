import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Layer, Model } from '../../src/shared/model';
import { loadModel, subscribe } from './data';
import { FlowPane } from './FlowPane';
import { ancestors, buildTree, changesView, defaultExpanded, fullView, isContainer, type Filters } from './graph';
import { LAYER_LABEL } from './labels';
import { Sidebar } from './Sidebar';

type Mode = 'full' | 'changes' | 'split';

const params = new URLSearchParams(location.search);

export function App() {
  const [model, setModel] = useState<Model>();
  const [error, setError] = useState<string>();
  const [live, setLive] = useState<'live' | 'off' | 'building'>('off');
  const [filters, setFilters] = useState<Filters>({ layers: { code: true, api: true, infra: true }, showAux: false, showPackages: false });
  const [expanded, setExpanded] = useState<Set<string>>();
  const [mode, setMode] = useState<Mode>((params.get('mode') as Mode) ?? 'split');
  const [selected, setSelected] = useState<string>();
  const [focus, setFocus] = useState<{ id: string; nonce: number }>();
  const [query, setQuery] = useState('');
  const [direction, setDirection] = useState<'RIGHT' | 'DOWN'>('RIGHT');

  useEffect(() => {
    loadModel().then(setModel, (e) => setError(String(e)));
    return subscribe(setModel, setLive);
  }, []);

  const tree = useMemo(() => (model ? buildTree(model, filters) : undefined), [model, filters]);
  // 처음 한 번, 그리고 필터가 바뀌어 트리 모양이 달라지면 화면에 맞게 다시 펼칩니다
  const treeShape = useMemo(() => (tree ? [...tree.parent.keys()].filter((id) => isContainer(tree, id)).join('|') : ''), [tree]);
  useEffect(() => {
    if (!tree) return;
    setExpanded((prev) => {
      if (!prev) return defaultExpanded(tree);
      const kept = new Set([...prev].filter((id) => isContainer(tree, id)));
      return kept.size ? kept : defaultExpanded(tree);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [treeShape]);

  const hasDiff = !!model?.diff;
  const effectiveMode: Mode = hasDiff ? mode : 'full';
  const full = useMemo(() => (tree && expanded ? fullView(tree, expanded) : undefined), [tree, expanded]);
  const changes = useMemo(() => (tree && hasDiff && effectiveMode !== 'full' ? changesView(tree) : undefined), [tree, hasDiff, effectiveMode]);

  const toggle = useCallback((id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
        // 안쪽에 펼쳐 둔 것도 함께 접습니다
        if (tree) for (const k of [...next]) if (ancestors(tree, k).includes(id)) next.delete(k);
      } else next.add(id);
      return next;
    });
  }, [tree]);

  /** 목록에서 고른 노드를 보이게 펼치고 가운데로 */
  const reveal = useCallback(
    (rawId: string) => {
      if (!tree || !model) return;
      let id = rawId;
      if (!tree.parent.has(id)) {
        const n = model.nodes.find((x) => x.id === rawId);
        if (n && !filters.layers[n.layer]) setFilters((f) => ({ ...f, layers: { ...f.layers, [n.layer]: true } }));
        if (n?.tags?.some((t) => t === 'test' || t === 'config')) setFilters((f) => ({ ...f, showAux: true }));
        if (n?.kind === 'package') setFilters((f) => ({ ...f, showPackages: true }));
        // 이어 붙인 폴더 체인이면 아래쪽 폴더로
        const child = model.nodes.find((x) => x.parent === rawId && tree.parent.has(x.id));
        if (child && n?.kind === 'dir') id = child.id;
      }
      setExpanded((prev) => new Set([...(prev ?? []), ...ancestors(tree, id)]));
      setSelected(rawId);
      setFocus({ id, nonce: Date.now() });
    },
    [tree, model, filters.layers],
  );

  const matches = useMemo(() => {
    if (!model || query.trim().length < 2) return [];
    const q = query.trim().toLowerCase();
    return model.nodes
      .filter((n) => n.kind !== 'group' && (n.label.toLowerCase().includes(q) || n.path?.toLowerCase().includes(q)))
      .slice(0, 12);
  }, [model, query]);

  if (error) return <div className="bp-error">{error}</div>;
  if (!model || !tree || !full) return <div className="bp-loading">설계도를 읽는 중입니다</div>;

  const selectedNode = selected ? model.nodes.find((n) => n.id === selected) : undefined;
  const d = model.diff?.summary;
  const changedTotal = d ? d.nodes.added + d.nodes.removed + d.nodes.changed : 0;

  const fullPane = (
    <FlowPane
      key="full"
      title={hasDiff ? '전체 설계도 (바뀐 곳 표시)' : '전체 설계도'}
      vis={full}
      selected={selected}
      focusId={focus}
      onSelect={setSelected}
      onToggle={toggle}
      direction={direction}
    />
  );
  const changePane = changes && (
    <FlowPane
      key="changes"
      title={`변경 설계도 (${model.diff!.base.label} 대비)`}
      vis={changes}
      selected={selected}
      focusId={focus}
      onSelect={setSelected}
      direction={direction}
      empty={changes.empty ? '바뀐 설계가 없습니다' : undefined}
    />
  );

  return (
    <div className="bp-app">
      <header className="bp-top">
        <div className="bp-title">
          <b>{model.name}</b>
          {model.diff && (
            <span className="bp-sub">
              {model.diff.base.label} 대비 {model.diff.head.label}
              {d && (
                <span className="bp-counts">
                  {d.nodes.added > 0 && <span className="added">+{d.nodes.added}</span>}
                  {d.nodes.changed > 0 && <span className="changed">~{d.nodes.changed}</span>}
                  {d.nodes.removed > 0 && <span className="removed">-{d.nodes.removed}</span>}
                  {!changedTotal && <span className="muted">변경 없음</span>}
                </span>
              )}
            </span>
          )}
          <span className={`bp-live ${live}`} title="파일을 저장하면 다시 그립니다">{live === 'live' ? '실시간' : live === 'building' ? '다시 읽는 중' : '고정'}</span>
        </div>
        <div className="bp-tools">
          {hasDiff && (
            <div className="bp-seg">
              {(['full', 'split', 'changes'] as Mode[]).map((m) => (
                <button key={m} className={mode === m ? 'on' : ''} onClick={() => setMode(m)}>
                  {m === 'full' ? '전체' : m === 'split' ? '나란히' : '변경'}
                </button>
              ))}
            </div>
          )}
          <div className="bp-seg">
            {(Object.keys(LAYER_LABEL) as Layer[]).map((l) => (
              <button key={l} className={filters.layers[l] ? `on layer-${l}` : ''} onClick={() => setFilters((f) => ({ ...f, layers: { ...f.layers, [l]: !f.layers[l] } }))}>
                {LAYER_LABEL[l]}
              </button>
            ))}
          </div>
          <label className="bp-check">
            <input type="checkbox" checked={filters.showAux} onChange={(e) => setFilters((f) => ({ ...f, showAux: e.target.checked }))} />
            테스트와 설정
          </label>
          <label className="bp-check">
            <input type="checkbox" checked={filters.showPackages} onChange={(e) => setFilters((f) => ({ ...f, showPackages: e.target.checked }))} />
            외부 패키지
          </label>
          <button className="bp-btn" onClick={() => setExpanded(new Set())}>모두 접기</button>
          <button className="bp-btn" onClick={() => setExpanded(defaultExpanded(tree))}>처음 모양</button>
          <button className="bp-btn" onClick={() => setDirection((x) => (x === 'RIGHT' ? 'DOWN' : 'RIGHT'))}>{direction === 'RIGHT' ? '위에서 아래로' : '왼쪽에서 오른쪽으로'}</button>
          <div className="bp-search">
            <input placeholder="파일, API, 서비스 찾기" value={query} onChange={(e) => setQuery(e.target.value)} />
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
        </div>
      </header>
      <main className={`bp-main mode-${effectiveMode}`}>
        <div className="bp-panes">
          {effectiveMode !== 'changes' && fullPane}
          {effectiveMode !== 'full' && changePane}
        </div>
        <Sidebar model={model} selected={selectedNode} onReveal={reveal} onClose={() => setSelected(undefined)} />
      </main>
      <footer className="bp-legend">
        <span><i className="line import" />import</span>
        <span><i className="line calls" />API 호출</span>
        <span><i className="line handles" />API 처리</span>
        <span><i className="line infra" />인프라 관계</span>
        {hasDiff && (
          <>
            <span><i className="dot added" />추가</span>
            <span><i className="dot changed" />변경</span>
            <span><i className="dot removed" />삭제</span>
          </>
        )}
        <span className="muted">상자를 누르면 펼치고 접습니다. 카드를 누르면 오른쪽에 관계가 보입니다.</span>
      </footer>
    </div>
  );
}
