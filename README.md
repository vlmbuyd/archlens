# archlens

바이브 코딩으로 코드가 빠르게 늘어날 때, 지금 설계가 어떻게 돌아가고 있는지 한눈에 보기 위한 도구입니다.
소스 코드를 정적으로 분석해서 전체 아키텍처와 상세 설계도를 그리고, 파일을 저장할 때마다 바뀐 곳을 바로 보여 줍니다.

![아키텍처 화면](docs/architecture.png)

## 다른 프로젝트에서 바로 쓰기

Node 20 이상이 필요합니다. 설치 없이 저장소 폴더에서 한 줄로 엽니다.

```bash
npx -y github:vlmbuyd/archlens
```

자주 쓴다면 전역으로 설치해 두고 `archlens`만 입력하면 됩니다.

```bash
npm install -g github:vlmbuyd/archlens
```

### Claude Code 플러그인

Claude Code에서 아래 한 줄이면 어느 프로젝트에서든 "설계도 보여줘", "아키텍처 그려줘"라고 말할 수 있습니다.

```
/plugin install archlens --marketplace vlmbuyd/archlens
```

예전 버전의 Claude Code라면 마켓플레이스를 먼저 더합니다.

```
/plugin marketplace add vlmbuyd/archlens
/plugin install archlens@archlens
```

플러그인 없이 스킬만 두고 싶다면 `archlens install-skill`(전역) 또는 `archlens install-skill --project`(이 저장소만)를 씁니다.

## 두 가지 화면

### 아키텍처

package.json, Gradle, pyproject, docker-compose, GitHub Actions, Terraform을 읽고 시스템 전체를 영역별 카드로 그립니다.

| 영역 | 찾는 것 |
| --- | --- |
| 사용자 화면 | 웹 앱(React, Next, Vue, Svelte 등), 데스크톱 앱(Tauri, Electron), 모바일 앱 |
| 공유 코드 | 모노레포의 공용 패키지 |
| 서버 | Express, NestJS, Fastify, Hono, Spring Boot, FastAPI, Flask, Django, compose 서비스 |
| 데이터 | MySQL, PostgreSQL, MongoDB, Redis, Kafka, 브라우저 저장소, 로컬 파일 |
| 외부 서비스 | 코드가 부르는 외부 API, Stripe, Sentry, Firebase, OpenAI 같은 SDK |
| 빌드와 배포 | GitHub Actions 워크플로, 배포 대상, 클라우드(Terraform) |

선은 프론트에서 서버로 가는 API 호출, 패키지 사이 코드 사용, 데이터 접근, 빌드와 배포를 나타냅니다. 카드마다 기술 로고(React, Spring Boot, MySQL, Redis, GitHub Actions 등 80여 개)와 종류별 색이 붙어 한눈에 구분됩니다.

### 안으로 들어가 보기

카드를 한 번 누르면 오른쪽에 쉬운 말 설명이 나오고, 두 번 누르면 안으로 들어갑니다. 왼쪽 위 경로(전체 > backend > 댓글)로 언제든 돌아올 수 있습니다.

| 들어간 곳 | 보이는 것 |
| --- | --- |
| 서버, 앱 | 기능(폴더)별 카드와 각 기능이 하는 일, 부르는 쪽과 쓰는 데이터 |
| 기능 | 입구, 처리, 저장과 형식 순서로 놓인 파일과 파일마다 하는 일 |
| MySQL 같은 DB | 쓰는 곳과 쓰는 방식, 안에 있는 표와 칸(칸 뜻을 쉬운 말로) |
| Redis | 어떤 기능이 캐시, 카운터, 순위표, 잠금 등 무엇으로 쓰는지와 그 뜻 |
| CI | 언제 도는지, 단계 순서, 빌드하는 코드와 배포하는 곳 |

![Redis 안으로 들어간 화면](docs/drill-redis.png)

설명 문장은 정적 분석으로 만듭니다. Claude Code 스킬이 `archlens facts`로 사실 목록을 보고 `.archlens/notes.json`에 더 정확한 설명을 써 두면, 뷰어가 그 설명을 "Claude 설명"으로 먼저 보여 줍니다. 코드가 바뀌어 설명이 오래되면 그렇다고 알려 줍니다.

### 상세 설계도

![상세 설계도 화면](docs/detail.png)

| 레이어 | 읽는 것 | 그리는 관계 |
| --- | --- | --- |
| 코드 | TS/JS (tsconfig paths, 워크스페이스 패키지), Java/Kotlin, Python | 파일 사이 import |
| API | 프론트: fetch, axios(인스턴스와 baseURL), ky, SWR, EventSource<br>백엔드: Spring, Express, NestJS, Next.js 라우트, FastAPI, Flask | 프론트 호출 → 엔드포인트 → 처리 코드 |
| 인프라 | Dockerfile, docker-compose, GitHub Actions, Terraform | 서비스 의존, 이미지 빌드, 잡 순서, 배포 대상 |

- **전체**, **함께**, **변경만**: 함께는 위에 전체 설계도, 아래에 바뀐 부분만 모은 설계도를 보여 줍니다.
- 폴더 상자를 누르면 펼치고 접습니다. 레이어, 테스트 파일, 외부 패키지, 배치 방향은 오른쪽 위 설정 버튼 하나에 모았습니다.
- 프론트가 부르는데 백엔드에서 찾지 못한 API는 빨간 점선으로 표시합니다. 바이브 코딩에서 가장 자주 생기는 어긋남입니다.

## 바뀐 곳 보기

- 비교 기준은 기본으로 main(없으면 master)과 갈라진 지점이고, 커밋하지 않은 변경까지 포함합니다. 초록은 추가, 주황은 변경, 빨강은 삭제입니다.
- 뷰어가 떠 있는 동안 파일을 저장하면 바로 다시 그리고, 방금 바뀐 카드와 상자를 몇 초 동안 반짝여 알려 줍니다. 아래에 뜨는 알림의 **보기**를 누르면 그 파일로 이동합니다.
- 기본은 어두운 화면이고, 오른쪽 위 해 모양 버튼으로 밝은 화면으로 바꿀 수 있습니다.

## 명령

```bash
archlens                    # 지금 폴더의 설계도를 브라우저로 엽니다
archlens summary            # 아키텍처와 변경 요약을 마크다운으로 출력합니다
archlens facts              # Claude가 설명을 쓸 때 볼 사실 목록 (JSON)
archlens export -o a.html   # 서버 없이 열리는 HTML 한 장
archlens export -o a.canvas # atlas, Obsidian 에서 여는 JSON Canvas
archlens --base develop     # 비교 기준 바꾸기
archlens --no-diff          # 비교 없이 전체 설계만
```

## 한계

정적 분석이라 런타임에 조립하는 경로나 환경 변수에 따라 달라지는 주소는 놓칠 수 있습니다. 엔드포인트 연결은 경로 모양(메서드와 경로 조각)으로 맞추며, `{}`는 경로 변수 자리입니다.

## 개발

```bash
npm test            # 분석기 테스트
npm run typecheck
npm run dev:viewer  # 뷰어만 띄워서 고치기 (다른 터미널에서 archlens --no-open 실행)
```
