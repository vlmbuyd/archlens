import type { DEdge, DNode, Model } from '../../src/shared/model';
import { DIFF_LABEL, EDGE_LABEL, KIND_LABEL, LAYER_LABEL, ROLE_LABEL } from './labels';

interface Props {
  model: Model;
  selected?: DNode;
  onReveal(id: string): void;
  onOpenDetail(id: string): void;
  onClose(): void;
}

function editorLink(model: Model, n: DNode) {
  if (!n.path) return undefined;
  const p = `${model.root.replace(/\\/g, '/')}/${n.path}`;
  return `vscode://file${p.startsWith('/') ? '' : '/'}${p}${n.line ? `:${n.line}` : ''}`;
}

function Rel({ model, edges, dir, onReveal }: { model: Model; edges: DEdge[]; dir: 'out' | 'in'; onReveal(id: string): void }) {
  const byId = new Map(model.nodes.map((n) => [n.id, n]));
  const groups = new Map<string, DEdge[]>();
  for (const e of edges) {
    const k = e.layer === 'arch' ? 'arch' : e.kind;
    groups.set(k, [...(groups.get(k) ?? []), e]);
  }
  return (
    <>
      {[...groups].map(([kind, list]) => (
        <div className="bp-rel" key={kind}>
          <div className="bp-rel-title">
            {list[0].layer === 'arch' ? (dir === 'out' ? '이 구성 요소가 쓰는 것' : '이 구성 요소를 쓰는 곳') : EDGE_LABEL[kind as DEdge['kind']][dir === 'out' ? 0 : 1]} <span className="muted">{list.length}</span>
          </div>
          <ul>
            {list.slice(0, 60).map((e) => {
              const other = byId.get(dir === 'out' ? e.target : e.source);
              if (!other) return null;
              return (
                <li key={e.id} className={`diff-${e.diff ?? 'unchanged'}`}>
                  <button onClick={() => onReveal(other.id)} title={other.path ?? other.label}>
                    {other.kind === 'file' ? other.path : other.label}
                  </button>
                  {e.label && <span className="muted"> {e.label}</span>}
                  {e.diff && e.diff !== 'unchanged' && <span className={`bp-diff-tag ${e.diff}`}>{DIFF_LABEL[e.diff]}</span>}
                </li>
              );
            })}
            {list.length > 60 && <li className="muted">외 {list.length - 60}개</li>}
          </ul>
        </div>
      ))}
    </>
  );
}

function Details({ model, n, onReveal, onOpenDetail }: { model: Model; n: DNode; onReveal(id: string): void; onOpenDetail(id: string): void }) {
  const out = model.edges.filter((e) => e.source === n.id);
  const inc = model.edges.filter((e) => e.target === n.id);
  const link = editorLink(model, n);
  const meta = n.meta ?? {};
  const rows: [string, string][] = [];
  if (n.kind === 'endpoint') {
    rows.push(['메서드', String(meta.method)], ['경로', String(meta.route)]);
    if (meta.framework) rows.push(['프레임워크', String(meta.framework)]);
    if (meta.unmatched) rows.push(['상태', '프론트가 부르지만 백엔드에서 이 라우트를 찾지 못했습니다']);
  }
  if (n.kind === 'container') {
    if (meta.image) rows.push(['이미지', String(meta.image)]);
    if ((meta.ports as string[])?.length) rows.push(['포트', (meta.ports as string[]).join(', ')]);
    if ((meta.environment as string[])?.length) rows.push(['환경 변수', (meta.environment as string[]).join(', ')]);
  }
  if (n.kind === 'image') {
    rows.push(['FROM', ((meta.from as string[]) ?? []).join(' → ')]);
    if ((meta.expose as string[])?.length) rows.push(['EXPOSE', (meta.expose as string[]).join(', ')]);
    if (meta.cmd) rows.push(['실행', String(meta.cmd)]);
  }
  if (n.kind === 'job' && (meta.steps as string[])?.length) rows.push(['단계', (meta.steps as string[]).join('\n')]);
  if (n.kind === 'workflow' && (meta.triggers as string[])?.length) rows.push(['언제', (meta.triggers as string[]).join(', ')]);
  if (n.kind === 'resource') rows.push(['종류', String(meta.type ?? '')]);
  const isArch = n.layer === 'arch';
  if (isArch) {
    if ((meta.tech as string[])?.length) rows.push(['기술', (meta.tech as string[]).join(', ')]);
    if (meta.root) rows.push(['위치', meta.root === '.' ? '저장소 전체' : `${meta.root}/`]);
    if (meta.files) rows.push(['파일', `${meta.files}개`]);
  }
  return (
    <div className="bp-details">
      <div className="bp-chips">
        <span className={`bp-chip layer-${n.layer}`}>{LAYER_LABEL[n.layer]}</span>
        <span className="bp-chip">{isArch ? ROLE_LABEL[String(meta.role)] ?? KIND_LABEL[n.kind] : KIND_LABEL[n.kind]}</span>
        {n.diff && n.diff !== 'unchanged' && <span className={`bp-diff-tag ${n.diff}`}>{DIFF_LABEL[n.diff]}</span>}
        {n.tags?.filter((t) => t !== 'external').map((t) => <span className="bp-chip" key={t}>{t}</span>)}
      </div>
      <h2>{n.label}</h2>
      {n.path && (
        <div className="bp-path">
          {link ? <a href={link}>{n.path}{n.line ? `:${n.line}` : ''}</a> : n.path}
        </div>
      )}
      {n.detail && !(isArch && n.detail === ROLE_LABEL[String(meta.role)]) && <p className="muted">{n.detail}</p>}
      {isArch && (meta.root || n.path) && (
        <button className="bp-btn primary" onClick={() => onOpenDetail(n.id)}>
          상세 설계도에서 보기
        </button>
      )}
      {rows.length > 0 && (
        <dl className="bp-meta">
          {rows.map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      )}
      {n.kind === 'endpoint' && Array.isArray(meta.handlers) && (
        <div className="bp-rel">
          <div className="bp-rel-title">처리 코드</div>
          <ul>
            {(meta.handlers as { file: string; line: number; handler?: string }[]).map((h) => (
              <li key={h.file + h.line}>
                <a href={`vscode://file/${model.root.replace(/^\//, '')}/${h.file}:${h.line}`}>{h.handler ?? h.file}</a>
                <span className="muted"> {h.file}:{h.line}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <Rel model={model} edges={out} dir="out" onReveal={onReveal} />
      <Rel model={model} edges={inc} dir="in" onReveal={onReveal} />
      {!out.length && !inc.length && <p className="muted">직접 이어진 관계가 없습니다. 폴더나 묶음이면 펼쳐서 안쪽을 보세요.</p>}
    </div>
  );
}

function Section({ title, items, sign, onReveal }: { title: string; items: { id: string; text: string }[]; sign: 'added' | 'removed' | 'changed' | 'warn'; onReveal(id: string): void }) {
  if (!items.length) return null;
  return (
    <div className="bp-rel">
      <div className="bp-rel-title">
        {title} <span className="muted">{items.length}</span>
      </div>
      <ul>
        {items.slice(0, 50).map((it) => (
          <li key={it.id} className={`diff-${sign}`}>
            <button onClick={() => onReveal(it.id)}>{it.text}</button>
          </li>
        ))}
        {items.length > 50 && <li className="muted">외 {items.length - 50}개</li>}
      </ul>
    </div>
  );
}

function Summary({ model, onReveal }: { model: Model; onReveal(id: string): void }) {
  const s = model.stats;
  const d = model.diff;
  const pick = (pred: (n: DNode) => boolean) => model.nodes.filter(pred).map((n) => ({ id: n.id, text: n.kind === 'file' ? n.path! : n.label }));
  const byId = new Map(model.nodes.map((n) => [n.id, n]));
  const linkItems = (diff: 'added' | 'removed') =>
    model.edges
      .filter((e) => e.kind === 'calls' && e.layer === 'api' && e.diff === diff)
      .map((e) => ({ id: e.target, text: `${byId.get(e.source)?.path ?? e.source} → ${byId.get(e.target)?.label ?? e.target}` }));
  const archLinks = (diff: 'added' | 'removed') =>
    model.edges
      .filter((e) => e.layer === 'arch' && e.diff === diff)
      .map((e) => ({ id: e.source, text: `${byId.get(e.source)?.label ?? e.source} → ${byId.get(e.target)?.label ?? e.target}` }));
  const indeg = new Map<string, number>();
  for (const e of model.edges) if (e.kind === 'import' && e.layer === 'code' && byId.get(e.target)?.kind === 'file') indeg.set(e.target, (indeg.get(e.target) ?? 0) + 1);
  const hubs = [...indeg].sort((a, b) => b[1] - a[1]).slice(0, 8);
  const changedCount = d ? d.summary.nodes.added + d.summary.nodes.removed + d.summary.nodes.changed + d.summary.edges.added + d.summary.edges.removed : 0;
  return (
    <div className="bp-details">
      <h2>{model.name}</h2>
      <div className="bp-stats">
        <div><b>{s.arch ?? 0}</b>구성 요소</div>
        <div><b>{s.files}</b>파일</div>
        <div><b>{s.imports}</b>import</div>
        <div><b>{s.endpoints}</b>API</div>
        <div><b>{s.infra}</b>인프라</div>
      </div>
      {d && (
        <>
          <p className="bp-diff-head">
            <b>{d.base.label}</b> 대비 <b>{d.head.label}</b>
            {!changedCount && <><br />바뀐 설계가 없습니다.</>}
          </p>
          <Section title="새 구성 요소" sign="added" items={pick((n) => n.layer === 'arch' && n.diff === 'added')} onReveal={onReveal} />
          <Section title="사라진 구성 요소" sign="removed" items={pick((n) => n.layer === 'arch' && n.diff === 'removed')} onReveal={onReveal} />
          <Section title="안쪽이 바뀐 구성 요소" sign="changed" items={pick((n) => n.layer === 'arch' && n.diff === 'changed')} onReveal={onReveal} />
          <Section title="새 연결" sign="added" items={archLinks('added')} onReveal={onReveal} />
          <Section title="끊긴 연결" sign="removed" items={archLinks('removed')} onReveal={onReveal} />
          <Section title="새로 생긴 API" sign="added" items={pick((n) => n.kind === 'endpoint' && n.diff === 'added' && !n.tags?.includes('unmatched'))} onReveal={onReveal} />
          <Section title="사라진 API" sign="removed" items={pick((n) => n.kind === 'endpoint' && n.diff === 'removed' && !n.tags?.includes('unmatched'))} onReveal={onReveal} />
          <Section title="처리 코드가 바뀐 API" sign="changed" items={pick((n) => n.kind === 'endpoint' && n.diff === 'changed')} onReveal={onReveal} />
          <Section title="백엔드에서 찾지 못한 새 호출" sign="warn" items={pick((n) => !!n.tags?.includes('unmatched') && n.diff === 'added')} onReveal={onReveal} />
          <Section title="새로 이어진 API 호출" sign="added" items={linkItems('added')} onReveal={onReveal} />
          <Section title="끊긴 API 호출" sign="removed" items={linkItems('removed')} onReveal={onReveal} />
          <Section title="추가된 파일" sign="added" items={pick((n) => n.kind === 'file' && n.diff === 'added')} onReveal={onReveal} />
          <Section title="삭제된 파일" sign="removed" items={pick((n) => n.kind === 'file' && n.diff === 'removed')} onReveal={onReveal} />
          <Section title="바뀐 파일" sign="changed" items={pick((n) => n.kind === 'file' && n.diff === 'changed')} onReveal={onReveal} />
          <Section title="바뀐 인프라" sign="changed" items={pick((n) => n.layer === 'infra' && n.kind !== 'group' && !!n.diff && n.diff !== 'unchanged')} onReveal={onReveal} />
        </>
      )}
      {!d && <p className="muted">git 저장소가 아니거나 비교를 끈 상태라 변경 표시 없이 전체 설계만 보여 줍니다.</p>}
      <Section title="백엔드에서 찾지 못한 호출 (전체)" sign="warn" items={pick((n) => !!n.tags?.includes('unmatched') && n.diff !== 'removed')} onReveal={onReveal} />
      {hubs.length > 0 && (
        <Section title="가장 많이 가져다 쓰는 파일" sign="changed" items={hubs.map(([id, c]) => ({ id, text: `${byId.get(id)?.path} (${c})` }))} onReveal={onReveal} />
      )}
      {model.warnings.length > 0 && (
        <div className="bp-rel">
          <div className="bp-rel-title">참고</div>
          <ul>{model.warnings.map((w) => <li key={w} className="muted">{w}</li>)}</ul>
        </div>
      )}
    </div>
  );
}

export function Sidebar({ model, selected, onReveal, onOpenDetail, onClose }: Props) {
  return (
    <aside className="bp-side">
      {selected ? (
        <>
          <button className="bp-back" onClick={onClose}>← 요약</button>
          <Details model={model} n={selected} onReveal={onReveal} onOpenDetail={onOpenDetail} />
        </>
      ) : (
        <Summary model={model} onReveal={onReveal} />
      )}
    </aside>
  );
}
