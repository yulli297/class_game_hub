# 공놀이 에이전트 — T3 Code용 (자동 연속 진행)

`에이전트_설계_통합_새순서`의 6단계 설계를 T3 Code에서 돌릴 수 있게 바꾼 버전입니다.

## 무엇이 달라졌나

| | Antigravity판 | T3 Code판 |
|---|---|---|
| 메인 에이전트 | Antigravity 앱의 Neon | T3 Code 스레드 (제공자 **Antigravity**, 모델 **Neon**) |
| Sonnet·Opus 부르기 | `run_claude.ps1`로 터미널 실행 | T3 Code **`delegate_task`로 Claude 하위 에이전트에 위임** (안 되면 `run_claude.ps1`) |
| 점검·서버 실행 | 명령어 직접 입력 | `t3.json`에 버튼으로 등록 (점검 / 서버 실행 + 미리보기) |
| 스킬 이름 | `hybrid-dev-pipeline` | `hybrid-dev-pipeline-t3` (기존 것과 따로 있음) |

1~5단계 자동 연속 진행(중간 질문 없이 최종 점검까지 완료), 사용량 절약 장치(읽을 파일 고정, Sonnet 기본 1번/최대 2번·Opus 1번, 점검 2회 제한, effort 태그), 배포 전 최종 검수 및 "푸쉬해줘" 관문은 그대로입니다.

## 파일

| 파일 | 넣을 곳 |
|---|---|
| `T3Code_적용_프롬프트.md` | T3 Code의 Neon 스레드에 붙여 넣기 (아래 파일들을 자동으로 설치) |
| `skill/hybrid-dev-pipeline-t3/SKILL.md` + `templates/` 4개 (design-guide 포함) | `C:\Users\user\.gemini\config\skills\hybrid-dev-pipeline-t3\` |
| `프로젝트용/t3.json` | `class_game_hub` 폴더 맨 위 |
| `프로젝트용/AGENTS.md`, `CLAUDE.md` | `class_game_hub`의 기존 파일에 필요한 줄만 합치기 |


## 쓰는 법
1. T3 Code에서 Antigravity와 Claude Code가 둘 다 로그인되어 있는지 확인합니다 (Antigravity는 구글 로그인, Claude는 `claude auth login`).
2. 이 폴더를 `C:\Users\user\Desktop\공놀이\T3Code용_에이전트\`에 둡니다.
3. T3 Code에서 `class_game_hub` 프로젝트를 열고, 제공자 Antigravity · 모델 Neon으로 새 스레드를 만든 뒤 `T3Code_적용_프롬프트.md` 내용을 붙여 넣습니다.
4. 설치가 끝나면 새 스레드에서 "hybrid-dev-pipeline-t3로 ○○ 게임 만들어 줘"라고 요청합니다.
5. 스레드 권한은 **Auto-accept edits**를 권장합니다. 하위 에이전트는 부모 스레드보다 높은 권한을 가질 수 없습니다.

## 처음 쓸 때 확인할 점
- **위임 방식은 직접 확인이 필요합니다.** T3 Code 문서에는 `delegate_task`로 다른 제공자·모델에 맡길 수 있다고만 나와 있고, 자세한 설정은 없습니다. 3단계에서 Sonnet 하위 스레드가 Claude 제공자로 열리는지 한 번 봐 주세요. 안 되면 스킬이 자동으로 `run_claude.ps1` 방식(방법 B)으로 바꿉니다.
- **사용량:** 위임으로 부른 Claude도 Claude 요금제 한도를 씁니다 (지금 `run_claude.ps1` 방식과 같음). Neon은 구글 요금제 한도를 씁니다.
- **Neon이 T3 Code의 Antigravity 모델 목록에 보이는지** 확인해 주세요. 모델은 Antigravity 계정 요금제에서 가져옵니다.
- **스레드는 같은 폴더(local)에서 일하게 했습니다** (`t3.json`의 `defaultThreadEnvMode`). worktree로 바꾸면 하위 에이전트가 Neon이 만든 파일을 못 볼 수 있습니다.
- `t3.json`의 미리보기 주소(포트 3000)는 적용 프롬프트가 `server.js`와 맞춰 줍니다.
