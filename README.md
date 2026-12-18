# archlens

바이브 코딩으로 코드가 빠르게 늘어날 때, 지금 설계가 어떻게 돌아가고 있는지 한눈에 보기 위한 도구입니다.
저장소를 정적으로 분석해서 코드, API, 인프라 설계도를 그리고, main 대비 바뀐 설계를 전체 설계도와 나란히 보여 줍니다.

![전체 설계도와 변경 설계도를 나란히 본 화면](docs/split.png)

## 무엇을 그리나요

| 레이어 | 읽는 것 | 그리는 관계 |
| --- | --- | --- |
| 코드 | TS/JS (tsconfig paths, 워크스페이스 패키지), Java/Kotlin, Python | 파일 사이 import |
| API | 프론트: fetch, axios(인스턴스와 baseURL), ky, SWR, EventSource<br>백엔드: Spring, Express, NestJS, Next.js 라우트, FastAPI, Flask | 프론트 호출 → 엔드포인트 → 처리 코드 |
| 인프라 | Dockerfile, docker-compose, GitHub Actions, Terraform | 서비스 의존, 이미지 빌드, 잡 순서, 배포 대상, 리소스 참조 |

프론트가 부르는데 백엔드에서 찾지 못한 API는 빨간 점선으로 따로 표시합니다. 바이브 코딩에서 가장 자주 생기는 어긋남이라 가장 먼저 보이게 했습니다.

## 설치

Node 20 이상이 필요합니다.

```bash
npm install -g github:vlmbuyd/archlens
```

직접 빌드하려면 아래처럼 합니다.

```bash
git clone https://github.com/vlmbuyd/archlens.git
cd archlens
npm install
npm run build
npm link
```

## 사용법

```bash
archlens                    # 지금 폴더의 설계도를 브라우저로 엽니다
archlens summary            # 변경 요약을 마크다운으로 출력합니다
archlens export -o a.html   # 서버 없이 열리는 HTML 한 장
archlens export -o a.canvas # atlas, Obsidian 에서 여는 JSON Canvas
archlens --base develop     # 비교 기준 바꾸기
archlens --no-diff          # 비교 없이 전체 설계만
```

- 비교 기준은 기본으로 main(없으면 master)과 갈라진 지점이고, 비교 대상은 커밋하지 않은 변경까지 포함한 지금 작업 트리입니다.
- 뷰어가 떠 있는 동안 파일을 저장하면 설계도를 다시 그립니다. Claude Code가 코드를 고치는 모습을 그대로 따라볼 수 있습니다.
- 오른쪽 패널의 파일 경로를 누르면 VS Code에서 그 파일이 열립니다.

## 뷰어 보는 법

- **나란히**: 위는 전체 설계도에 바뀐 곳을 색으로 표시한 것이고, 아래는 바뀐 것과 그 바로 옆 관계만 모은 변경 설계도입니다.
- **전체**, **변경**: 한쪽만 크게 봅니다.
- 폴더 상자를 누르면 펼치고 접습니다. 카드를 누르면 오른쪽에 가져다 쓰는 파일, 부르는 API, 처리 코드가 보입니다.
- 초록은 추가, 주황은 변경, 빨강은 삭제입니다.

![변경 설계도에서 파일을 누른 화면](docs/changes.png)

## Claude Code 스킬

```bash
archlens install-skill            # ~/.claude/skills/archlens 에 설치
archlens install-skill --project  # 지금 저장소의 .claude/skills 에 설치
```

설치한 뒤 Claude Code에서 "설계도 보여줘"라고 하면 뷰어를 열고, 이번 변경이 설계를 어떻게 바꿨는지 설명해 줍니다.

## 한계

정적 분석이라 런타임에 조립하는 경로나 환경 변수에 따라 달라지는 주소는 놓칠 수 있습니다. 엔드포인트 연결은 경로 모양(메서드와 경로 조각)으로 맞추며, `{}`는 경로 변수 자리입니다.

## 개발

```bash
npm test          # 분석기 테스트
npm run typecheck
npm run dev:viewer  # 뷰어만 띄워서 고치기 (다른 터미널에서 archlens --no-open 실행)
```

## 라이선스

MIT
