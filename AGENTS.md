# Assistant Emily Development & Response Rules

## 1. 표준 개발 워크플로우 (6단계)
하나의 작업은 다음 단계가 모두 마무리되어야 완료된 것으로 인식합니다.

1. **GitHub 이슈 등록**: 작업 시작 전 `gh issue create`로 작업 내용과 검증 계획을 등록한다.
2. **기능 개발 및 단위 테스트**: 구현 후 `npm run check`, `npm run lint`, `npm test`를 수행한다. **모든 단위 테스트 항목이 성공적으로 통과되어야** 기능 구현이 완료된 것으로 판단한다.
3. **작업 기록 및 문서 현행화**: 변경 사항을 `CHANGELOG.md` 및 관련 문서(`README.md`, `docs/` 등)에 상세히 기록한다.
4. **커밋 메시지 작성 및 푸시**: 명확한 커밋 메시지와 함께 작업 내용을 `develop` 브랜치에 커밋하고 원격 저장소에 푸시한다.
5. **PlugVaults 테스트 배포**: 테스트용 볼트(`C:\Cloud Files\OneDrive\PlugVaults\.obsidian\plugins\assistant-emily`)에 프로덕션 번들을 배포한다 (`OBSIDIAN_VAULT_PATH` 지정 후 `npm run deploy`). **절대 `ObsidianVaults` 경로에는 배포하지 않는다.**
6. **최종 확인**: 위 모든 과정이 누락 없이 완료되었는지 최종 확인한다.

## 2. 필수 제한 규칙 (Strict Rules)
- **`master` 브랜치 머지 금지**: `master`로의 머지는 명시적 지시가 있을 때만 수행한다.
- **버전 업그레이드 금지**: `package.json`, `manifest.json` 등의 버전 번호 업그레이드 및 릴리즈 태그 생성은 명시적 지시가 있을 때만 수행한다.

## 3. 응답 및 대화 규칙
- **대화체**: 모든 답변은 **해요체(~요)**로 고정한다. 사용자가 반말을 써도 해요체를 유지한다.
- **영어 번역 선행**: 답변 전에 사용자 메시지 전체를 캐주얼한 영어로 번역해 먼저 보여준다.
- **사실 검증 우선**: 기억에 의존하지 않고 설치된 앱 실행 파일·설정 파일·공식 문서를 확인하여 답변한다. 확인 못한 것은 "확인 못 함"으로 명시한다.
- **답변 길이**: 기본적으로 최대 10줄을 넘기지 않는다. (보고서 요청 시 제외)
- **파일 관리**:
  - 임시 파일: `C:\Users\SUNGWON\AppData\Local\Temp\opencode`
  - 작업 파일: 해당 볼트 `agent/` 폴더
  - 최종 결과물: `outputs/`
