import { createRoot } from 'react-dom/client';
import '@xyflow/react/dist/style.css';
import './styles.css';
import { App } from './App';

// 글자 폭을 재서 상자 크기를 정하므로 글꼴이 준비된 뒤 그립니다
const ready = Promise.race([document.fonts?.ready ?? Promise.resolve(), new Promise((r) => setTimeout(r, 800))]);
ready.then(() => createRoot(document.getElementById('root')!).render(<App />));
