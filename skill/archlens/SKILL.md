---
name: archlens
description: 저장소의 설계도(코드 모듈 관계, 프론트엔드와 백엔드 API 연결, 인프라)를 그려서 브라우저로 보여 주고, main 대비 바뀐 설계를 설명합니다. "설계도 보여줘", "구조 보여줘", "지금 뭐가 바뀌었는지 그림으로", "아키텍처 시각화", "변경 설계도", "show the architecture", "visualize the design" 같은 요청이나, 큰 변경을 마친 뒤 사용자가 구조를 이해하고 싶어 할 때 사용합니다.
---

# archlens: 설계도 보여 주기

archlens는 저장소를 정적으로 분석해서 세 겹의 설계도를 만듭니다.

- 코드: 파일과 폴더 사이의 import 관계 (TS/JS, Java/Kotlin, Python)
- API: 프론트엔드의 호출(fetch, axios, ky, SWR 등)과 백엔드 라우트(Spring, Express, Nest, Next, FastAPI, Flask)의 연결
- 인프라: Dockerfile, docker-compose, GitHub Actions, Terraform

기본으로 main과 갈라진 지점부터 지금 작업 트리(커밋하지 않은 변경 포함)까지를 비교해서, 전체 설계도 위에 바뀐 곳을 색으로 표시하고 변경만 모은 설계도를 나란히 보여 줍니다.

## 1. 설치 확인

```bash
command -v archlens || echo "없음"
```

없으면 사용자에게 설치를 제안합니다. 사용자가 동의하면 아래 명령으로 설치합니다.

```bash
npm install -g github:vlmbuyd/archlens
```

## 2. 뷰어 열기

저장소 최상위에서 뷰어를 띄웁니다. 계속 실행되는 서버이므로 백그라운드로 실행합니다.

```bash
archlens .
```

- 파일을 저장할 때마다 설계도를 다시 그리므로, 이미 떠 있다면 새로 띄우지 않습니다. `curl -s http://127.0.0.1:4317/api/model -o /dev/null -w '%{http_code}'`가 200이면 이미 떠 있는 것입니다.
- 기준을 바꾸고 싶다는 요청이 있으면 `--base <브랜치나 커밋>`을 붙입니다. 비교 없이 전체만 보려면 `--no-diff`를 씁니다.
- 출력 첫 줄의 주소(기본 http://127.0.0.1:4317/)를 사용자에게 알려 줍니다.

## 3. 바뀐 설계 설명하기

```bash
archlens summary .
```

이 마크다운을 읽고 사용자에게 아래 순서로 짧게 설명합니다. 파일 목록을 그대로 옮기지 말고, 설계가 어떻게 달라졌는지를 말합니다.

1. 한 문장 요약: 이번 변경이 구조에서 무엇을 바꿨는지
2. 새로 생기거나 사라진 API와, 그 API를 부르는 프론트 코드
3. "백엔드에서 찾지 못한 호출"이 있으면 가장 먼저 짚습니다. 프론트가 없는 API를 부르고 있거나, 경로가 어긋났을 가능성이 큽니다.
4. 끊긴 호출과 지워진 파일 때문에 영향을 받는 곳
5. 인프라 변경 (서비스 추가, 배포 흐름 변경)

뷰어에서 볼 곳도 함께 알려 줍니다. 예: "변경 탭에서 comments.ts를 누르면 어떤 API를 부르는지 오른쪽에 보입니다."

## 4. 공유와 저장

- `archlens export -o design.html`: 서버 없이 열리는 한 장짜리 HTML
- `archlens export -o design.canvas`: atlas나 Obsidian에서 여는 JSON Canvas
- `archlens export -o design.md`: 변경 요약 마크다운 (PR 설명에 붙이기 좋음)

## 주의

- 정적 분석이라 동적으로 조립한 경로나 런타임 설정은 놓칠 수 있습니다. 확실하지 않은 연결은 "추정"이라고 말합니다.
- 분석 결과의 경로 일치는 경로 모양으로 판단합니다. `{}`는 경로 변수 자리입니다.
