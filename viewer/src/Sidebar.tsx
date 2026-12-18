import type { DEdge, DNode, Explain, ExplainModule, Model, Note } from '../../src/shared/model';
import { changeLines, type ChangeLine } from './changes';
import { canDrill, findFile, findModule, type DrillCard } from './drill';
import { FILE_GLYPH, FILE_ROLE_LABEL, Glyph, NodeIcon, TechChip } from './icons';
import { DIFF_LABEL, EDGE_LABEL, KIND_LABEL, ROLE_LABEL } from './labels';

interface Props {
  model: Model;
  /** 고른 것, 없으면 지금 들어가 있는 곳 */
  focusId?: string;
  explicit: boolean;
  card?: DrillCard;
  drill: string[];
  onReveal(id: string): void;
  onSelect(id: string | undefined): void;
  onOpenDetail(id: string): void;
  onDrill(path: string[]): void;
  onClose(): void;
}

function editorLink(model: Model, path?: string, line?: number) {
  if (!path) return undefined;
  const p = `${model.root.replace(/\\/g, '/')}/${path}`;
  return `vscode://file${p.startsWith('/') ? '' : '/'}${p}${line ? `:${line}` : ''}`;
}

/** Claude가 써 둔 설명. 코드가 그 뒤로 바뀌었으면 알려 줍니다 */
function NoteBox({ note, hash }: { note?: Note; hash?: string }) {
  if (!note) return null;
  const stale = !!note.hash && !!hash && note.hash !== hash;
  return (
    <div className="sd-note">
      <div className="sd-note-head">
        <span className="sd-spark" aria-hidden>✦</span>Claude 설명
        {stale && <span className="sd-stale">코드가 바뀌어 조금 오래된 설명일 수 있습니다</span>}
      </div>
      <p>{note.summary}</p>
      {note.points && note.points.length > 0 && (
        <ul className="sd-points">
          {note.points.map((p) => <li key={p}>{p}</li>)}
        </ul>
      )}
    </div>
  );
}

function Plain({ summary, points, note, hash }: { summary?: string; points?: string[]; note?: Note; hash?: string }) {
  return (
    <>
      {note ? <NoteBox note={note} hash={hash} /> : summary && <p className="sd-summary">{summary}</p>}
      {note && summary && (
        <details className="sd-more">
          <summary>코드에서 읽은 설명</summary>
          <p className="sd-summary">{summary}</p>
        </details>
      )}
      {points && points.length > 0 && (
        <ul className="sd-points">
          {points.map((p) => <li key={p}>{p}</li>)}
        </ul>
      )}
    </>
  );
}

function Links({ title, ids, model, onSelect }: { title: string; ids: string[]; model: Model; onSelect(id: string): void }) {
  const nodes = [...new Set(ids)].map((id) => model.nodes.find((n) => n.id === id)).filter(Boolean) as DNode[];
  if (!nodes.length) return null;
  return (
    <div className="sd-block">
      <div className="sd-label">{title}</div>
      <div className="sd-links">
        {nodes.map((n) => (
          <button key={n.id} onClick={() => onSelect(n.id)} title={n.label}>
            <NodeIcon node={n} size={20} />
            {n.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function Head({ icon, title, sub, diff }: { icon: React.ReactNode; title: string; sub?: string; diff?: string }) {
  return (
    <div className="sd-head">
      {icon}
      <div className="sd-titles">
        <h2 title={title}>{title}</h2>
        {sub && <div className="sd-sub">{sub}</div>}
      </div>
      {diff && diff !== 'unchanged' && <span className={`bp-diff-tag ${diff}`}>{DIFF_LABEL[diff as 'added']}</span>}
    </div>
  );
}

function ArchInfo({ model, n, e, drill, onSelect, onDrill, onOpenDetail }: { model: Model; n: DNode; e?: Explain; drill: string[]; onSelect(id: string): void; onDrill(p: string[]): void; onOpenDetail(id: string): void }) {
  const role = String(n.meta?.role ?? '');
  const tech = (n.meta?.tech as string[]) ?? [];
  const archE = model.edges.filter((x) => x.layer === 'arch');
  const inIds = archE.filter((x) => x.target === n.id).map((x) => x.source);
  const outIds = archE.filter((x) => x.source === n.id).map((x) => x.target);
  const inside = drill[drill.length - 1] === n.id;
  const note = model.notes?.[n.id];
  return (
    <div className="bp-details">
      <Head icon={<NodeIcon node={n} size={40} />} title={n.label} sub={n.kind === 'system' ? ROLE_LABEL[role] : n.detail ?? ROLE_LABEL[role]} diff={n.diff} />
      {tech.length > 0 && <div className="ar-tech wrap">{tech.map((t) => <TechChip key={t} name={t} />)}</div>}
      {e?.what && !e.summary.includes(e.what) && <p className="sd-what">{e.what}</p>}
      <Plain summary={e?.summary} points={e?.points?.filter((p) => !e.uses?.some((u) => u.text === p))} note={note} hash={n.hash} />
      <div className="sd-actions">
        {!inside && canDrill(model, n.id) && <button className="bp-btn primary" onClick={() => onDrill([n.id])}>안으로 들어가 보기</button>}
        {(n.meta?.root || n.path) && <button className="bp-btn" onClick={() => onOpenDetail(n.id)}>코드 구조로 보기</button>}
      </div>
      {e?.uses && e.uses.length > 0 && (
        <div className="sd-block">
          <div className="sd-label">쓰는 곳</div>
          <ul className="sd-uses">
            {e.uses.slice(0, 8).map((u) => (
              <li key={`${u.system}${u.module}`}>
                <button onClick={() => onDrill(u.module ? [u.system, u.module] : [u.system])}>{u.text}</button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {e?.tables && e.tables.length > 0 && (
        <div className="sd-block">
          <div className="sd-label">안에 있는 표</div>
          <div className="sd-tags">{e.tables.map((t) => <span key={t.name}>{t.name}</span>)}</div>
        </div>
      )}
      <Links title="이것을 쓰는 쪽" ids={inIds} model={model} onSelect={onSelect} />
      <Links title="이것이 쓰는 것" ids={outIds} model={model} onSelect={onSelect} />
    </div>
  );
}

function ModuleInfo({ model, sys, m, drill, onSelect, onDrill, onReveal }: { model: Model; sys: string; m: ExplainModule; drill: string[]; onSelect(id: string): void; onDrill(p: string[]): void; onReveal(id: string): void }) {
  const sysNode = model.nodes.find((x) => x.id === sys);
  const note = model.notes?.[m.id];
  const inside = drill[drill.length - 1] === m.id || (drill.length === 1 && drill[0] === sys && (model.explain?.[sys]?.modules?.length ?? 0) === 1);
  const roles = new Map<string, number>();
  for (const f of m.files) roles.set(FILE_ROLE_LABEL[f.role], (roles.get(FILE_ROLE_LABEL[f.role]) ?? 0) + 1);
  return (
    <div className="bp-details">
      <Head icon={<span className="ar-icon" style={{ width: 40, height: 40 }}><Glyph name="folder" size={20} /></span>} title={m.title} sub={`${sysNode?.label ?? ''} 안의 기능`} />
      <div className="sd-path">{m.dir || '저장소 맨 위'}</div>
      {note ? <NoteBox note={note} hash={m.hash} /> : <p className="sd-summary">{m.text}</p>}
      <div className="sd-actions">
        {!inside && <button className="bp-btn primary" onClick={() => onDrill([sys, m.id])}>파일 보기</button>}
        {m.dir && <button className="bp-btn" onClick={() => onReveal(`dir:${m.dir}`)}>코드 구조로 보기</button>}
      </div>
      <div className="sd-block">
        <div className="sd-label">파일 {m.files.length}개</div>
        <div className="sd-tags">{[...roles].map(([r, c]) => <span key={r}>{r} {c}</span>)}</div>
        <ul className="sd-files">
          {m.files.slice(0, 14).map((f) => (
            <li key={f.id}>
              <button onClick={() => (inside ? onSelect(f.id) : onReveal(f.id))} title={f.path}>
                <Glyph name={FILE_GLYPH[f.role]} size={14} />
                <b>{f.name}</b>
                <span>{FILE_ROLE_LABEL[f.role]}</span>
              </button>
            </li>
          ))}
          {m.files.length > 14 && <li className="muted">외 {m.files.length - 14}개</li>}
        </ul>
      </div>
      <Links title="이 기능을 부르는 쪽" ids={m.usedBy} model={model} onSelect={onSelect} />
      <Links title="이 기능이 쓰는 것" ids={m.uses} model={model} onSelect={onSelect} />
    </div>
  );
}

function FileInfo({ model, id, onReveal, onSelect }: { model: Model; id: string; onReveal(id: string): void; onSelect(id: string): void }) {
  const hit = findFile(model, id)!;
  const f = hit.file;
  const n = model.nodes.find((x) => x.id === id);
  const link = editorLink(model, f.path, f.line);
  const byId = new Map(model.nodes.map((x) => [x.id, x]));
  const usedBy = model.edges.filter((e) => e.kind === 'import' && e.target === id).map((e) => byId.get(e.source)).filter(Boolean) as DNode[];
  return (
    <div className="bp-details">
      <Head icon={<span className="ar-icon" style={{ width: 40, height: 40 }}><Glyph name={FILE_GLYPH[f.role]} size={20} /></span>} title={f.name} sub={`${hit.module.title}의 ${FILE_ROLE_LABEL[f.role]}`} diff={n?.diff} />
      <div className="sd-path">{link ? <a href={link}>{f.path}</a> : f.path}</div>
      <p className="sd-summary">{f.text}</p>
      {f.apis.length > 0 && (
        <div className="sd-block">
          <div className="sd-label">받는 요청</div>
          <div className="sd-tags mono">{f.apis.map((a) => <span key={a}>{a}</span>)}</div>
        </div>
      )}
      <Links title="이 파일이 쓰는 것" ids={f.uses} model={model} onSelect={onSelect} />
      {f.imports.length > 0 && (
        <div className="sd-block">
          <div className="sd-label">가져다 쓰는 파일 {f.imports.length}개</div>
          <div className="sd-tags">{f.imports.slice(0, 10).map((i) => <span key={i}>{byId.get(i)?.label ?? i.replace(/^file:/, '')}</span>)}</div>
        </div>
      )}
      {usedBy.length > 0 && (
        <div className="sd-block">
          <div className="sd-label">이 파일을 쓰는 파일 {usedBy.length}개</div>
          <div className="sd-tags">{usedBy.slice(0, 10).map((u) => <span key={u.id}>{u.label}</span>)}</div>
        </div>
      )}
      <div className="sd-actions">
        <button className="bp-btn primary" onClick={() => onReveal(id)}>코드 구조에서 보기</button>
      </div>
    </div>
  );
}

function CardInfo({ model, card, onDrill, onReveal }: { model: Model; card: DrillCard; onDrill(p: string[]): void; onReveal(id: string): void }) {
  void model;
  const glyph = card.kind === 'table' ? 'model' : card.kind === 'way' ? 'cache' : card.kind === 'step' ? 'loop' : card.kind === 'trigger' ? 'entry' : 'other';
  return (
    <div className="bp-details">
      <Head icon={card.node && card.kind === 'use' ? <NodeIcon node={card.node} size={40} /> : <span className="ar-icon" style={{ width: 40, height: 40 }}><Glyph name={glyph} size={20} /></span>} title={card.title} sub={card.kind === 'table' ? '데이터 표' : card.kind === 'way' ? '쓰는 방식' : card.kind === 'use' ? '쓰는 곳' : card.kind === 'trigger' ? '시작 조건' : '작업 단계'} />
      {card.sub && card.kind === 'table' && <p className="sd-what">{card.sub}</p>}
      {card.text && <p className="sd-summary">{card.text}</p>}
      {card.chips && card.chips.length > 0 && <div className="sd-tags">{card.chips.map((c) => <span key={c}>{c}</span>)}</div>}
      {card.fields && (
        <ul className="sd-fields">
          {card.fields.map((f) => (
            <li key={f.name}>
              <b>{f.name}</b>
              <span>{f.type}</span>
              {f.note && <em>{f.note}</em>}
            </li>
          ))}
        </ul>
      )}
      <div className="sd-actions">
        {card.drill && <button className="bp-btn primary" onClick={() => onDrill(card.drill!)}>이 기능 안으로</button>}
        {card.open && <button className="bp-btn" onClick={() => onReveal(card.open!)}>정의한 파일 보기</button>}
      </div>
    </div>
  );
}

function Rel({ model, edges, dir, onReveal }: { model: Model; edges: DEdge[]; dir: 'out' | 'in'; onReveal(id: string): void }) {
  const byId = new Map(model.nodes.map((n) => [n.id, n]));
  const groups = new Map<string, DEdge[]>();
  for (const e of edges) groups.set(e.kind, [...(groups.get(e.kind) ?? []), e]);
  return (
    <>
      {[...groups].map(([kind, list]) => (
        <div className="sd-block" key={kind}>
          <div className="sd-label">
            {EDGE_LABEL[kind as DEdge['kind']][dir === 'out' ? 0 : 1]} {list.length}
          </div>
          <ul className="sd-rel">
            {list.slice(0, 8).map((e) => {
              const other = byId.get(dir === 'out' ? e.target : e.source);
              if (!other) return null;
              return (
                <li key={e.id} className={`diff-${e.diff ?? 'unchanged'}`}>
                  <button onClick={() => onReveal(other.id)} title={other.path ?? other.label}>
                    {other.kind === 'file' ? other.path?.split('/').pop() : other.label}
                  </button>
                  {e.diff && e.diff !== 'unchanged' && <span className={`bp-diff-tag ${e.diff}`}>{DIFF_LABEL[e.diff]}</span>}
                </li>
              );
            })}
            {list.length > 8 && <li className="muted">외 {list.length - 8}개</li>}
          </ul>
        </div>
      ))}
    </>
  );
}

/** 상세 설계도의 폴더, API, 인프라 노드 */
function CodeInfo({ model, n, onReveal }: { model: Model; n: DNode; onReveal(id: string): void }) {
  const out = model.edges.filter((e) => e.source === n.id);
  const inc = model.edges.filter((e) => e.target === n.id);
  const link = editorLink(model, n.path, n.line);
  const meta = n.meta ?? {};
  const rows: [string, string][] = [];
  if (n.kind === 'endpoint') {
    rows.push(['요청', `${meta.method} ${meta.route}`]);
    if (meta.unmatched) rows.push(['상태', '화면에서 부르지만 서버 코드에서 이 주소를 찾지 못했습니다']);
  }
  if (n.kind === 'container') {
    if (meta.image) rows.push(['이미지', String(meta.image)]);
    if ((meta.ports as string[])?.length) rows.push(['포트', (meta.ports as string[]).join(', ')]);
  }
  if (n.kind === 'job' && (meta.steps as string[])?.length) rows.push(['단계', (meta.steps as string[]).join('\n')]);
  return (
    <div className="bp-details">
      <Head icon={<span className="ar-icon" style={{ width: 40, height: 40 }}><Glyph name={n.kind === 'dir' ? 'folder' : n.kind === 'endpoint' ? 'api' : n.layer === 'infra' ? 'loop' : 'other'} size={20} /></span>} title={n.label} sub={KIND_LABEL[n.kind]} diff={n.diff} />
      {n.path && <div className="sd-path">{link ? <a href={link}>{n.path}{n.line ? `:${n.line}` : ''}</a> : n.path}</div>}
      {n.detail && <p className="sd-summary">{n.detail}</p>}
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
      <Rel model={model} edges={out} dir="out" onReveal={onReveal} />
      <Rel model={model} edges={inc} dir="in" onReveal={onReveal} />
    </div>
  );
}

function Overview({ model, onSelect, onDrill, onReveal }: { model: Model; onSelect(id: string): void; onDrill(p: string[]): void; onReveal(id: string): void }) {
  const lines = changeLines(model);
  const d = model.diff;
  const s = model.stats;
  const note = model.notes?.['overview'];
  return (
    <div className="bp-details">
      <h2 className="sd-title">{model.name}</h2>
      <Plain summary={model.overview?.summary} points={model.overview?.points} note={note} />
      {d && (
        <div className="sd-block">
          <div className="sd-label">
            이번 변경 <span className="muted">{d.base.label} 대비</span>
          </div>
          {lines.length ? (
            <ChangeList lines={lines} model={model} onSelect={onSelect} onDrill={onDrill} onReveal={onReveal} />
          ) : (
            <p className="muted">바뀐 설계가 없습니다.</p>
          )}
        </div>
      )}
      {!d && <p className="muted sd-small">git 비교 없이 전체 설계만 보여 주고 있습니다.</p>}
      <p className="sd-hint">카드를 누르면 여기에 설명이 나오고, 두 번 누르면 안으로 들어가 더 자세히 볼 수 있습니다.</p>
      <details className="sd-more">
        <summary>숫자로 보기</summary>
        <div className="bp-stats">
          <div><b>{s.arch ?? 0}</b>구성 요소</div>
          <div><b>{s.files}</b>파일</div>
          <div><b>{s.endpoints}</b>API</div>
          <div><b>{s.imports}</b>import</div>
          <div><b>{s.infra}</b>인프라</div>
        </div>
      </details>
      {model.warnings.length > 0 && (
        <details className="sd-more">
          <summary>분석 참고 {model.warnings.length}개</summary>
          <ul className="sd-points">{model.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
        </details>
      )}
    </div>
  );
}

function ChangeList({ lines, model, onSelect, onDrill, onReveal }: { lines: ChangeLine[]; model: Model; onSelect(id: string): void; onDrill(p: string[]): void; onReveal(id: string): void }) {
  const item = (l: ChangeLine) => (
    <li key={l.text} className={l.tone}>
      <button
        onClick={() => {
          if (l.drill) onDrill(l.drill);
          else if (l.select) (model.nodes.find((n) => n.id === l.select)?.layer === 'arch' ? onSelect : onReveal)(l.select);
        }}
        disabled={!l.drill && !l.select}
      >
        {l.text}
      </button>
    </li>
  );
  const head = lines.slice(0, 5);
  const rest = lines.slice(5);
  return (
    <>
      <ul className="sd-changes">{head.map(item)}</ul>
      {rest.length > 0 && (
        <details className="sd-more tight">
          <summary>변경 {rest.length}개 더 보기</summary>
          <ul className="sd-changes">{rest.map(item)}</ul>
        </details>
      )}
    </>
  );
}

export function Sidebar({ model, focusId, explicit, card, drill, onReveal, onSelect, onOpenDetail, onDrill, onClose }: Props) {
  let body: React.ReactNode;
  const node = focusId ? model.nodes.find((n) => n.id === focusId) : undefined;
  if (!focusId) body = <Overview model={model} onSelect={onSelect} onDrill={onDrill} onReveal={onReveal} />;
  else if (focusId.includes('#') && findModule(model, focusId)) {
    const hit = findModule(model, focusId)!;
    body = <ModuleInfo model={model} sys={hit.sys} m={hit.module} drill={drill} onSelect={onSelect} onDrill={onDrill} onReveal={onReveal} />;
  } else if (node?.layer === 'arch') body = <ArchInfo model={model} n={node} e={model.explain?.[node.id]} drill={drill} onSelect={onSelect} onDrill={onDrill} onOpenDetail={onOpenDetail} />;
  else if (focusId.startsWith('file:') && findFile(model, focusId)) body = <FileInfo model={model} id={focusId} onReveal={onReveal} onSelect={onSelect} />;
  else if (card) body = <CardInfo model={model} card={card} onDrill={onDrill} onReveal={onReveal} />;
  else if (node) body = <CodeInfo model={model} n={node} onReveal={onReveal} />;
  else body = <Overview model={model} onSelect={onSelect} onDrill={onDrill} onReveal={onReveal} />;
  return (
    <aside className="bp-side">
      {explicit && (
        <button className="bp-back" onClick={onClose}>
          ← {drill.length ? '지금 보는 곳' : '전체 요약'}
        </button>
      )}
      {body}
    </aside>
  );
}
