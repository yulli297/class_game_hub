---
name: hybrid-dev-pipeline
description: >-
  Orchestrates a 6-stage autonomous workflow: Antigravity Gemini 4 Neon designs
  the project (DESIGN.md) and codes the logic, local Claude Code Sonnet applies
  the full screen design (CSS/markup, 1 call by default, max 2) and writes the
  image list, Neon generates necessary images, and local Claude Code Opus does
  ONE final review-and-fix call followed by final checks—all running end-to-end
  without pausing to ask between stages. Stops once after Stage 5 for user
  review and pushes to GitHub only when the user says to push.
---

# Hybrid Dev Pipeline (자동 연속 실행: 설계 → 코딩 → 디자인 → 이미지 → 최종 검토·점검 → 사용자 검수 후 푸시)

| 단계 | 담당 | 하는 일 | 멈춤 여부 |
| :--- | :--- | :--- | :--- |
| **1. 기초 설계** | Neon High | 요청·기존 코드 바탕으로 `DESIGN.md` 작성 (세부 항목은 자동 결정 후 기록) | 바로 진행 |
| **2. 기능 코딩** | Neon (기본 High, 가벼운 정적 게임은 Medium) | 서버·JS 로직 + 화면 뼈대(id 부여). 끝나면 `check.ps1` | 바로 진행 |
| **3. 화면 디자인** | Claude Code **Sonnet** (기본 1번, 화면 많으면 최대 2번) | 전체 화면 `style.css`·마크업 디자인 + **이미지 목록표** 작성. 끝나면 Neon이 `check.ps1`+화면 확인 | 바로 진행 |
| **4. 이미지** | Neon Medium + `image-generator` | 목록표의 핵심 이미지 생성·저장 + 경로 점검 | 바로 진행 |
| **5. 최종 검토·수정** | Claude Code **Opus Medium (1번)** | diff·점검 결과만 보고 P0/P1 직접 수정 → Neon 최종 점검·화면 확인 | **여기서 멈춤 (최종 검수 보고)** |
| **6. GitHub 푸시** | Neon | 사용자 검수·수정 완료 후 확인된 변경만 한 번 푸시 | **유일한 관문: "푸쉬해줘"** |

> **핵심 원칙:** 일을 받으면 **1~5단계 끝(최종 점검 완료)까지 중간에 물어보지 않고 한 번에 쭉 진행한다.** 중간 승인(설계 확인, 첫 화면 톤 확인, 이미지 승인)으로 멈추지 않는다. 5단계 최종 점검까지 마친 뒤 사용자에게 한 번에 검수를 받고, **"푸쉬해줘"**를 받았을 때만 6단계를 실행한다.
> Opus는 5단계에서 **딱 한 번**, Sonnet은 3단계에서 **기본 1번(화면이 많으면 최대 2번)**. 코딩·점검·이미지·푸시는 모두 Neon이 한다.

## 공통 규칙 (사용량 절약 · 겹침 방지)

1. **중간 질문 금지 (끝까지 자동 진행).** 1~5단계 동안 사용자에게 "진행할까요?", "승인해 주세요", "이 톤 괜찮나요?" 등을 묻지 않는다. 요청에 없는 세부 결정은 공통 규칙에 맞춰 합리적으로 정해 `DESIGN.md`의 "자동 결정 사항"에 기록하고 바로 넘어간다. 단, 도저히 진행할 수 없는 치명적 막힘(예: `claude` CLI 실행 불가, 2회 수정 후에도 서버/문법 오류로 다음 단계 불가)이 생겼을 때만 예외로 멈추고 알린다.
2. **한 번에 한 도구만 파일을 고친다.** `run_claude.ps1` 실행 중에는 Neon이 어떤 파일도 고치지 않는다. 종료 코드를 확인한 뒤에만 고친다.
3. **파일 담당 구역을 나눈다.**
   - Neon: 서버, JS, 데이터, 화면 뼈대 마크업(id 부여)
   - Sonnet: `style.css`, 마크업 구조·class (단, **id·`data-` 속성·JS가 쓰는 class는 바꾸지 않는다**)
   - Opus: 5단계에서 P0/P1 수정만
4. **JS가 쓰는 id·class 목록**을 Neon이 2단계 끝에 `진행상황.md`에 적는다. Sonnet은 JS 파일을 읽지 않고 이 목록만 본다.
5. **읽기 최소화.** Sonnet·Opus는 작업 파일의 "읽을 파일" 목록 밖을 열지 않는다. 점검은 `logs/check.log`와 `logs/diff.patch`만 읽는다. 다른 게임 폴더는 열지 않고, 따라야 할 방식은 `DESIGN.md`의 "참고 발췌"에 몇 줄만 옮긴다.
6. **호출 횟수 제한.** Sonnet 기본 1번(화면이 많아 끊길 때만 연속으로 최대 2번), Opus 1번(5단계). 제한을 넘기지 않는다.
7. **effort 태그 필수.** 모든 작업 파일 맨 위에 `[effort: medium]` 또는 `[effort: high]`. 없으면 `run_claude.ps1`이 경고한다. 기본은 둘 다 `medium`.
8. **Neon 점검은 가볍게.** 2·3·4단계가 끝날 때마다 `check.ps1 -SaveDiff`를 한 번 돌리고 `check.log`·`diff.patch`만 읽는다. Neon은 **JS·서버·경로 오류만** 직접 고친다(고칠 때마다 `진행상황.md`에 번호·파일·줄·내용 기록, 고친 뒤 재실행). **점검·수정은 단계마다 최대 2회.** 경고나 사소한 화면 메모는 `진행상황.md`에 적고 다음 단계로 계속 진행하며, 2회 수정 후에도 다음 단계가 불가능한 치명적 오류만 남았을 때 멈춘다.
9. **이미지는 꼭 필요한 핵심 것만 자동 생성.** Sonnet이 적은 목록표에서 단순 아이콘·장식은 CSS/SVG로 두고 꼭 필요한 핵심 이미지만 Neon이 바로 만든다. 파일명은 목록표·코드와 정확히 같게 저장한다. 3단계 점검 때 목록표 경로의 "없는 이미지" 경고는 아직 정상이다.
10. **테스트 코드는 꼭 필요할 때만** Neon이 2단계에서 만든다. Sonnet·Opus는 만들지 않는다.
11. **기존 GitHub 저장소 파일 중복 생성 금지.** `class_game_hub`처럼 기존 저장소에 합치는 경우 `git clone`/`git pull`로 작업하고, `server.js`, `package.json`, `classLimit.js`, 공용 데이터는 새로 만들지 않고 `require`로 공유하거나 필요한 줄만 고친다. 새 파일은 새 게임 폴더 안에만 만든다.
12. **인수인계는 `.hybrid-pipeline/진행상황.md` 한 곳에.** 단계가 끝날 때마다 몇 줄만 적고, 이미 확인한 파일은 다시 통째로 읽지 않는다.
13. **푸시는 최종 검수 후 사용자가 "푸쉬해줘"라고 했을 때 한 번만.** 중간 커밋·푸시 없음.
14. **Opus 재호출·effort 상향은 스스로 하지 않는다.** 5단계 수정 뒤에도 점검이 실패하면 남은 항목을 최종 검수 보고에 함께 적어 사용자의 결정을 기다린다.

---

## 0단계: 준비

1. `update_steps`로 6단계를 화면에 표시한다.
2. `run_claude.ps1 -CheckOnly`로 `claude` CLI가 실행되는지 확인한다.
3. `git status`, `git remote -v`로 저장소 상태를 확인한다. 기존 저장소에 합치는데 `.git`이 없으면 `git clone`/`git pull`부터 한다.
4. `.hybrid-pipeline/`(과 `logs/`)가 없으면 만든다. `.hybrid-pipeline/`과 공유 저장소의 로컬 전용 `AGENTS.md`·`CLAUDE.md`는 `.git/info/exclude`에 추가한다.
5. 없으면 `진행상황.md` 틀을 복사하고, `templates\design-guide.md`를 `.hybrid-pipeline\design-guide.md`로 복사한다(Sonnet이 프로젝트 안에서 읽을 수 있도록).
6. `진행상황.md`가 이미 있으면 **먼저 읽고 멈춘 단계부터 이어 한다.**

## 1단계: 기초 설계 (Neon High)

질문으로 멈추지 않고, 사용자의 요청과 기존 코드·규칙을 확인해 바로 `DESIGN.md`를 작성한다.

1. 기존 코드·규칙·메모리를 먼저 확인한다. 공놀이 프로젝트는 `C:\Users\user\.gemini\config\rules\projects-memory.md`(있으면)와 기존 저장소의 공용 파일을 확인해 "최소 수정할 기존 파일"과 "새로 만들 파일"을 구분한다.
2. 요청에 구체적으로 적히지 않은 세부 사항(화면 흐름, 엣지 케이스, **디자인 색 계열·분위기**, 이미지 후보)은 수업 주제와 `design-guide.md`(공통 UI 디자인·글꼴 기준, 스케치북 형식 배제)에 맞춰 합리적으로 자동 결정한다.
3. `.hybrid-pipeline/DESIGN.md`에 적는다:
   - 확정된 요구사항 및 **자동 결정 사항** (나중에 사용자가 검수할 때 한눈에 볼 수 있게 짧게 정리)
   - 변경·생성할 파일 목록과 모듈별 책임 (**다른 파일을 둘러보지 않아도 되게 구체적으로**)
   - 참고 발췌: 기존 게임 파일에서 따라야 할 부분만 몇 줄
   - 디자인 방향(색 계열·분위기), 이미지 후보 초안
   - 엣지 케이스·검증 체크리스트 (5단계 Opus가 이 목록으로 점검한다)
4. `진행상황.md`에 "1단계 완료"를 적고 **바로 2단계로 넘어간다.**

## 2단계: 기능 코딩 (Neon)

1. `DESIGN.md`에 적힌 대로 서버·JS 로직을 구현한다. 화면은 **뼈대 마크업만** 만들고(필요한 id 부여), 꾸밈은 하지 않는다. 최소한의 style만 둔다.
2. 끝나면 `진행상황.md`에 적는다: 바꾼 파일 / **JS가 쓰는 id·class 목록** / 남은 일.
3. `check.ps1 -SaveDiff`를 한 번 돌리고 공통 규칙 8대로 처리한 뒤 **바로 3단계로 넘어간다.**

## 3단계: 화면 디자인 (Claude Code Sonnet, 기본 1번 / 최대 2번)

작업 파일은 `templates\stage3_sonnet_prompt_템플릿.md`로 만들고 맨 위에 `[effort: medium]`을 넣는다.

- **기본 1회 — 전체 화면 디자인 + 이미지 목록표:** `:root` 색 변수(팔레트)를 정하고 시작/입장 → 로비 → 게임 → 결과 등 모든 화면을 한 번에 일관되게 디자인한 뒤, `진행상황.md`에 **이미지 목록표**를 적는다.
  ```powershell
  powershell -NoProfile -ExecutionPolicy Bypass -File "C:\Users\user\.gemini\config\skills\hybrid-dev-pipeline\scripts\run_claude.ps1" `
    -WorkingDir "<WORKSPACE_PATH>" `
    -PromptFile "<WORKSPACE_PATH>\.hybrid-pipeline\stage3_prompt.md" `
    -Model sonnet -Mode acceptEdits -LogName "stage3_design"
  ```
- **예비 2회차 (필요할 때만 자동 연속):** 화면 수가 많아 1회차에 일부 화면이 미완성으로 남았을 때만, 남은 화면만 이어서 처리하는 `stage3_part2_prompt.md`(`-LogName "stage3_design_2"`)를 한 번 더 실행한다. 중간에 사용자에게 묻지 않는다.
- Sonnet 실행 중에는 Neon이 파일을 고치지 않는다. 끝난 뒤 `check.ps1 -SaveDiff`와 화면 확인(Aside 브라우저, 가로 화면, 갤럭시 탭 1280×800)을 한다. id가 바뀌어 JS가 깨진 것 같은 **1~2줄 오류는 Neon이 복구**하고 기록한다. 확인한 화면 메모는 `진행상황.md`에 적고 **바로 4단계로 넘어간다.**

## 4단계: 이미지 (Neon Medium + image-generator)

1. Sonnet이 적은 목록표를 확인한다. 이미지가 필요 없으면 "이미지 없음(건너뜀)"으로 기록하고 **바로 5단계로 넘어간다.**
2. 꼭 필요한 핵심 이미지만(보통 1~6개 이내, 단순 아이콘·배경 장식은 CSS/SVG로 대체) 승인 대기 없이 바로 만든다.
3. 프롬프트 앞에는 **공통 스타일 문장**을 똑같이 붙인다. 목록표의 파일명 그대로 지정 경로에 저장하고 `check.ps1 -SaveDiff`로 경로를 확인한다.
4. 생성한 이미지 경로·목록을 `진행상황.md`에 적고 **바로 5단계로 넘어간다.**

## 5단계: 최종 검토·수정 및 최종 점검 (Claude Code Opus Medium, 1번)

1. Neon이 `check.ps1 -SaveDiff`를 돌린 뒤, `templates\stage5_opus_review_prompt_템플릿.md`로 작업 파일을 만들고 맨 위에 `[effort: medium]`을 넣는다.
   ```powershell
   powershell -NoProfile -ExecutionPolicy Bypass -File "C:\Users\user\.gemini\config\skills\hybrid-dev-pipeline\scripts\run_claude.ps1" `
     -WorkingDir "<WORKSPACE_PATH>" `
     -PromptFile "<WORKSPACE_PATH>\.hybrid-pipeline\stage5_review_prompt.md" `
     -Model opus -Mode acceptEdits -LogName "stage5_review"
   ```
2. Opus는 `진행상황.md`, `DESIGN.md`의 검증 체크리스트, `logs/check.log`, `logs/diff.patch`만 읽고, 다른 파일은 diff가 가리킬 때만 연다. 판정(`PASS`/`NEEDS_FIX`)과 P0/P1/P2를 `진행상황.md`에 적고, **P0/P1은 같은 호출 안에서 직접 고쳐** "Opus 수정 기록"에 번호별로 적는다. P2는 보고만 한다. 디자인 취향은 평가하지 않는다.
3. 점검 항목: 코드 품질·엣지 케이스·오류 처리, 이미지 경로·화면 연결, 비밀키·임시 파일 없음(`.env`·서비스 계정 키 없음), 공놀이 공통 규칙(15분 자동 접속 종료, 동시 최대 6반, 학교 특정 정보 없음 등 해당되는 것).
4. Opus가 끝나면 Neon이 `check.ps1 -SaveDiff -Round 1`을 돌리고, Aside 브라우저(가로 1280×800)로 최종 화면·동작을 한 번 더 확인한다. (Opus 재호출 없음.)
5. **여기서 처음 멈추고 최종 검수 보고를 올린다.** 아래 내용을 한눈에 보기 쉽게 정리해 보여 준다:
   - 만든 기능 요약 + 1단계에서 자동 결정한 사항
   - 적용한 디자인 색감 및 생성한 이미지 목록
   - 5단계 Opus 최종 검토·수정 내역과 `check.ps1` 최종 결과 (남은 항목이 있으면 함께 안내)
   - Aside 브라우저 최종 화면 확인 결과
   - 6단계 푸시 준비 정보 (커밋 대상 파일 요약, 제안 커밋 메시지, 원격·브랜치)

## 6단계: 사용자 검수 후 GitHub 푸시 (Neon)

1. `.hybrid-pipeline/`와 로컬 전용 `AGENTS.md`·`CLAUDE.md`는 제외한다.
2. `git status`, `git diff --stat`, `git branch --show-current`, `git remote -v`를 확인한다.
3. **유일한 관문 (검수 및 "푸쉬해줘"):** 사용자가 최종 결과물을 검수한다. 수정 요청이 있으면 반영·재점검한 뒤 다시 확인받고, **사용자가 "푸쉬해줘"라고 할 때까지** 푸시하지 않는다.
4. "푸쉬해줘"를 받으면 Neon이 `git add`(제외 파일 빼고) → `git commit` → `git push origin <브랜치>`를 한 번만 실행한다. 코드는 읽거나 고치지 않는다. 커밋 해시와 결과를 보고하고 `진행상황.md`에 "6단계 완료"를 적는다.
