아래 순서대로 공놀이 에이전트(새 순서)를 T3 Code에서 쓸 수 있게 설치해 줘. 단계마다 짧게 보고하고, 마지막에 바꾼 파일 목록을 표로 보여 줘.
(이 프롬프트는 T3 Code에서 제공자 **Antigravity**, 모델 **Neon**으로 연 스레드에 붙여 넣는다.)

## 0. 먼저 확인
- 이 폴더는 `C:\Users\user\Desktop\공놀이\T3Code용_에이전트\` 에 있다. 먼저 `README.md`를 읽는다.
- 진행 중인 게임이 있으면 그 프로젝트의 `.hybrid-pipeline\진행상황.md`는 건드리지 않는다.

## 1. 백업
아래 파일이 있으면 같은 폴더에 `.bak-t3` 를 붙여 복사해 둔다.
- `C:\Users\user\Desktop\공놀이\class_game_hub\AGENTS.md`
- `C:\Users\user\Desktop\공놀이\class_game_hub\CLAUDE.md`

## 2. 스킬 설치
- `T3Code용_에이전트\skill\hybrid-dev-pipeline-t3\` 폴더를 통째로 `C:\Users\user\.gemini\config\skills\hybrid-dev-pipeline-t3\` 로 복사한다. 내용은 고치지 않는다.
- 기존 `hybrid-dev-pipeline` 스킬 폴더는 지우거나 고치지 않는다 (`check.ps1`, `run_claude.ps1`을 그대로 같이 쓴다).

## 3. 프로젝트 파일 (class_game_hub)
- `T3Code용_에이전트\프로젝트용\t3.json` 을 `class_game_hub` 폴더 맨 위에 복사한다. 이미 `t3.json`이 있으면 덮어쓰지 말고 `scripts` 항목만 합친다.
- `t3.json`의 "서버 실행" 미리보기 주소 `http://localhost:3000` 이 `server.js`의 포트와 같은지 확인하고, 다르면 포트 숫자만 고친다.
- `class_game_hub\AGENTS.md`, `class_game_hub\CLAUDE.md`: `프로젝트용\AGENTS.md`, `프로젝트용\CLAUDE.md`와 비교해서 **T3 Code 관련 줄(메인 스레드·하위 에이전트·delegate_task·PR 버튼 금지)만** 추가한다. 이 프로젝트에만 있는 줄은 지우지 않는다. 짧게 유지한다.
- `t3.json`은 저장소에 올라가도 되는 파일이지만, 이번에는 커밋·푸시하지 않는다.

## 4. 확인
- `C:\Users\user\.gemini\config\skills\hybrid-dev-pipeline-t3\SKILL.md` 와 `templates` 폴더의 파일 4개(`stage3_sonnet_prompt_템플릿.md`, `stage5_opus_review_prompt_템플릿.md`, `진행상황.md`, `design-guide.md`)가 있는지 보여 준다.
- 아래 명령을 실행해 결과를 보여 준다 (예비 방법 B 확인용).
```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File "C:\Users\user\.gemini\config\skills\hybrid-dev-pipeline\scripts\run_claude.ps1" -CheckOnly
```

## 5. 지킬 것
- git 커밋·푸시는 하지 않는다.
- 백업 말고는 위에 적은 파일만 만든다.
