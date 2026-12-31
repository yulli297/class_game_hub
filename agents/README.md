# 공놀이 에이전트 스킬 (`agents/`)

이 폴더에는 **Antigravity(Neon) + Claude Code(Sonnet · Opus)** 및 **T3 Code + Claude Code**로 수업 게임을 개발하는 6단계 자동 연속 진행 에이전트 스킬(마크다운 문서)이 들어 있습니다.

`yulli297/class_game_hub` 저장소만 연결해도 바로 아래 파일을 읽어 에이전트 스킬을 사용할 수 있습니다.
또한 GitHub Actions를 통해 `yulli297/ai-memory`와 `yulli297/class_game_hub` 두 저장소의 `agents/` 폴더가 **양방향으로 자동 동기화**됩니다.

## 폴더 구조

```text
agents/
├─ README.md                 ← 이 안내 파일 (독립 사용법 · 동기화 안내)
├─ antigravity/              ← Antigravity판 (hybrid-dev-pipeline)
│  ├─ skill/hybrid-dev-pipeline/
│  │  ├─ SKILL.md            ← 6단계 자동 연속 진행 파이프라인 본문
│  │  └─ templates/          ← design-guide.md, Sonnet/Opus 프롬프트 템플릿
│  └─ templates/             ← 프로젝트용 AGENTS.md, CLAUDE.md, 진행상황.md 틀
└─ t3code/                   ← T3 Code판 (hybrid-dev-pipeline-t3)
   ├─ README.md
   ├─ T3Code_적용_프롬프트.md
   ├─ skill/hybrid-dev-pipeline-t3/
   │  ├─ SKILL.md
   │  └─ templates/
   └─ 프로젝트용/            ← AGENTS.md, CLAUDE.md, t3.json
```

## `class_game_hub`만 연결해서 쓸 때

AI 도구(Antigravity, Claude Code, T3 Code)에게 아래처럼 알려 주면 바로 사용할 수 있습니다.

- **Antigravity 사용 시:** `agents/antigravity/skill/hybrid-dev-pipeline/SKILL.md`를 읽고 6단계 파이프라인을 따라 진행
- **T3 Code 사용 시:** `agents/t3code/skill/hybrid-dev-pipeline-t3/SKILL.md`를 읽고 진행

> 참고: 개인 메모리(`memory/`)는 비공개 저장소(`ai-memory`)에만 있으며, 이 폴더(`agents/`)에는 비밀번호·API 키·학생 개인정보가 없는 공용 에이전트 스킬 문서만 둡니다.

## 양방향 자동 동기화

- 어느 쪽 저장소(`ai-memory` 또는 `class_game_hub`)의 `main` 브랜치에서 `agents/` 폴더가 수정되어 푸시되면, GitHub Actions 워크플로(`.github/workflows/sync-agents.yml`)가 반대쪽 저장소의 `agents/` 폴더에 자동으로 반영합니다.
- **최초 1회 설정 필요:** 두 저장소의 `Settings → Secrets and variables → Actions`에 `AGENTS_SYNC_TOKEN`(Fine-grained PAT, 두 저장소의 `Contents: Read and write` 권한)을 등록해야 자동 푸시가 동작합니다.
- 무한 반복 방지를 위해 동기화 커밋에는 `[skip ci]`가 붙으며, 변경 사항이 있을 때만 커밋합니다.
