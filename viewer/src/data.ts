import type { Model } from '../../src/shared/model';

declare global {
  interface Window {
    __ARCHLENS_MODEL__?: Model;
  }
}

/** 내보낸 HTML이면 안에 든 모델을, 로컬 서버면 /api/model 을 씁니다 */
export async function loadModel(): Promise<Model> {
  if (window.__ARCHLENS_MODEL__) return window.__ARCHLENS_MODEL__;
  const res = await fetch('./api/model', { cache: 'no-store' });
  if (!res.ok) throw new Error(`모델을 받지 못했습니다 (${res.status})`);
  return res.json();
}

export function subscribe(onChange: (m: Model) => void, onStatus: (s: 'live' | 'off' | 'building') => void) {
  if (window.__ARCHLENS_MODEL__ || typeof EventSource === 'undefined') {
    onStatus('off');
    return () => {};
  }
  const es = new EventSource('./api/events');
  es.addEventListener('building', () => onStatus('building'));
  es.addEventListener('model', async () => {
    try {
      onChange(await loadModel());
    } finally {
      onStatus('live');
    }
  });
  es.onopen = () => onStatus('live');
  es.onerror = () => onStatus('off');
  return () => es.close();
}
