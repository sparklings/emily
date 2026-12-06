# Assistant Emily Development Workflow & Rules

## 필수 제한 규칙 (Strict Rules — 명시적 지시 없이 실행·제안 금지)

1. **`master` 브랜치 머지 금지**: `master` 브랜치로의 머지는 사용자가 명시적으로 지시할 때만 수행한다. 일반 기능 개발·수정·개선 작업 계획에 `master` 머지를 통합하거나 임의로 제안하지 않는다. (모든 개발 작업은 `develop` 브랜치에서만 진행한다.)
2. **버전 업그레이드 금지**: `package.json`, `manifest.json`, `versions.json` 등의 버전 번호 업그레이드 및 릴리즈 태그 생성은 사용자가 명시적으로 지시할 때만 수행한다. 일반 작업 계획에 버전 업그레이드를 임의로 포함하거나 제안하지 않는다.

---

## 표준 개발 워크플로우 (5단계)

모든 개발 작업은 다음 5단계를 순서대로 모두 완료해야 합니다.

1. **GitHub 이슈 등록**: 작업 시작 전 `gh issue create`로 작업 내용과 검증 계획을 GitHub 이슈로 먼저 등록한다.
2. **코드 작성 및 테스트**: 코드 구현 후 `npm run check` (`tsc --noEmit`), `npm run lint` (`eslint src/`), `npm test` (`node tests/integration_test.mjs`)를 실행하여 모두 통과시킨다.
3. **프로젝트 문서 현행화**: 변경 사항과 관련된 프로젝트 문서(`README.md`, `CHANGELOG.md`, `docs/` 등)를 찾아 최신 상태로 업데이트한다.
4. **커밋 및 푸시**: 변경된 코드와 문서를 명확한 커밋 메시지로 정리하여 대상 브랜치(예: `develop`)에 커밋하고 원격 저장소에 푸시한다.
5. **PlugVaults 테스트 배포**: 테스트용 옵시디언 볼트(`C:\Cloud Files\OneDrive\PlugVaults\.obsidian\plugins\assistant-emily`)에 프로덕션 번들을 배포한다 (`OBSIDIAN_VAULT_PATH="C:\Cloud Files\OneDrive\PlugVaults\.obsidian\plugins\assistant-emily"` 지정 후 `npm run deploy`). `ObsidianVaults` 경로에는 절대 배포하지 않는다.
6. **GitHub 릴리즈 규칙 (Attestation 레이스 방지)**: 정식 릴리즈 시 로컬에서 `gh release create`를 직접 실행하지 않고, `master` 머지·푸시 후 `git tag <version> && git push origin <version>`으로 태그만 푸시하여 `.github/workflows/release.yml`이 `actions/attest-build-provenance`와 릴리즈 에셋 업로드를 원자적으로 수행하도록 한다.
