import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { analyzeSnapshot } from '../src/analyze';
import { snapshotOf } from '../src/scan';

const root = resolve(__dirname, 'fixtures/fullstack');
const model = analyzeSnapshot(snapshotOf(root, { git: false }), { name: 'fixture', root });
const has = (kind: string, s: string, t: string) => model.edges.some((e) => e.kind === kind && e.source === s && e.target === t);

describe('코드 레이어', () => {
  it('tsconfig paths 별칭과 상대 경로를 풉니다', () => {
    expect(has('import', 'file:frontend/src/pages/MeetingPage.tsx', 'file:frontend/src/api/meetings.ts')).toBe(true);
    expect(has('import', 'file:frontend/src/pages/MeetingPage.tsx', 'file:frontend/src/api/users.ts')).toBe(true);
    expect(has('import', 'file:frontend/src/api/users.ts', 'file:frontend/src/constants/endpoints.ts')).toBe(true);
  });
  it('외부 패키지를 따로 둡니다', () => {
    expect(has('import', 'file:frontend/src/api/client.ts', 'pkg:axios')).toBe(true);
  });
  it('Java import 와 같은 패키지 참조를 찾습니다', () => {
    const c = 'file:backend/src/main/java/com/example/knot/meeting/MeetingController.java';
    expect(has('import', c, 'file:backend/src/main/java/com/example/knot/meeting/MeetingService.java')).toBe(true);
    expect(has('import', c, 'file:backend/src/main/java/com/example/knot/user/UserService.java')).toBe(true);
    expect(has('import', 'file:backend/src/main/java/com/example/knot/user/UserController.kt', 'file:backend/src/main/java/com/example/knot/user/UserService.java')).toBe(true);
  });
  it('테스트 파일에 표시를 붙입니다', () => {
    expect(model.nodes.find((n) => n.id === 'file:frontend/src/pages/MeetingPage.test.tsx')?.tags).toContain('test');
  });
});

describe('API 레이어', () => {
  it('Spring 라우트를 찾습니다', () => {
    const ids = model.nodes.filter((n) => n.kind === 'endpoint').map((n) => n.id);
    expect(ids).toEqual(expect.arrayContaining(['api:GET /api/meetings', 'api:POST /api/meetings/:p/notes', 'api:GET /api/users/me', 'api:GET /api/users/:p']));
  });
  it('Express 라우터를 걸린 경로까지 붙여 찾습니다', () => {
    expect(model.nodes.some((n) => n.id === 'api:GET /internal/health')).toBe(true);
    expect(model.nodes.some((n) => n.id === 'api:GET /ping')).toBe(true);
  });
  it('axios baseURL 과 경로 상수를 따라 프론트 호출을 백엔드 라우트에 잇습니다', () => {
    expect(has('calls', 'file:frontend/src/api/meetings.ts', 'api:GET /api/meetings')).toBe(true);
    expect(has('calls', 'file:frontend/src/api/meetings.ts', 'api:POST /api/meetings/:p/notes')).toBe(true);
    expect(has('calls', 'file:frontend/src/api/users.ts', 'api:GET /api/users/me')).toBe(true);
    expect(has('calls', 'file:frontend/src/api/users.ts', 'api:GET /api/users/:p')).toBe(true);
  });
  it('백엔드가 처리하는 파일로 잇습니다', () => {
    expect(has('handles', 'api:GET /api/users/me', 'file:backend/src/main/java/com/example/knot/user/UserController.kt')).toBe(true);
  });
  it('백엔드에 없는 호출과 바깥 API 를 따로 표시합니다', () => {
    expect(model.nodes.find((n) => n.id === 'api:? DELETE /api/meetings/archive')?.tags).toContain('unmatched');
    expect(has('calls', 'file:frontend/src/api/users.ts', 'ext:api.github.com')).toBe(true);
  });
});

describe('인프라 레이어', () => {
  it('compose 서비스 의존과 빌드 대상을 찾습니다', () => {
    expect(has('depends_on', 'infra:svc:docker-compose.yml#backend', 'infra:svc:docker-compose.yml#db')).toBe(true);
    expect(has('uses', 'infra:svc:docker-compose.yml#backend', 'infra:image:backend/Dockerfile')).toBe(true);
    expect(has('builds', 'infra:image:frontend/Dockerfile', 'dir:frontend')).toBe(true);
    expect(has('references', 'infra:svc:docker-compose.yml#backend', 'infra:svc:docker-compose.yml#db')).toBe(true);
  });
  it('GitHub Actions 잡 순서와 배포 대상을 찾습니다', () => {
    expect(has('needs', 'infra:job:.github/workflows/deploy.yml#test', 'infra:job:.github/workflows/deploy.yml#build')).toBe(true);
    expect(has('builds', 'infra:job:.github/workflows/deploy.yml#build', 'infra:image:backend/Dockerfile')).toBe(true);
    expect(has('deploys', 'infra:job:.github/workflows/deploy.yml#deploy', 'ext:deploy:SSH 서버')).toBe(true);
    expect(has('runs', 'infra:job:.github/workflows/deploy.yml#test', 'dir:backend')).toBe(true);
  });
  it('Terraform 리소스 참조를 찾습니다', () => {
    expect(has('references', 'infra:tf:infra:aws_instance.app', 'infra:tf:infra:aws_security_group.web')).toBe(true);
    expect(has('references', 'infra:tf:infra:module.network', 'infra:tf:infra/network')).toBe(true);
  });
});
