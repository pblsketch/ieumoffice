# 모바일 스토어에 새 판 내기

iOS와 Android 모두 새 판마다 스토어 심사를 거친다. 건너뛸 수 없다. 이 문서는 심사에 보내기까지를 명령 하나로 하는 절차다. 서명과 키 준비는 `mobile-ios-signing.md`, `mobile-android-signing.md`에 있다.

## 1. 버전과 업데이트 문구 (PR 하나)

1. `apps/mobile/src-tauri/tauri.conf.json`과 `tauri.ios.conf.json`의 `version`을 같은 값으로 올린다. Android 버전 이름은 앞의 것, iOS는 뒤의 것을 쓴다. App Store에 나가 있는 버전보다 높아야 새 버전 알림(결정 0230)이 뜬다.
2. `apps/mobile/store/whatsnew/whatsnew-ko-KR`, `whatsnew-en-US`에 이번 판에서 바뀐 것을 쓴다. 두 스토어가 같은 파일을 쓴다. Play는 언어마다 500자까지다(`tests/store-whatsnew.test.ts`가 본다).
3. 빌드 번호는 손대지 않는다. Android `versionCode`는 `1000 + 실행 번호`, iOS `CFBundleVersion`은 Codemagic 빌드 번호 + 100으로 저절로 오른다.
4. PR을 main에 병합한다.

## 2. 출시 시작 (명령 하나)

```bash
node tools/mobile-store-release.mjs --codemagic-token-file <Codemagic API 토큰 파일>
```

main의 버전과 한국어 문구를 보여 주고 물은 뒤 두 빌드를 시작한다.

|         | 무엇을 시작하나                                                                                    | 끝나면                                                                                                                                                                      |
| ------- | -------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Android | GitHub Actions `Mobile Build`(`publish_play=true`, `play_track=alpha`, `release_status=completed`) | 서명한 AAB를 Play 트랙에 올리고 검토로 보낸다. 관리형 게시가 꺼져 있어 통과하면 바로 나간다                                                                                 |
| iOS     | Codemagic `ios-testflight`(`UPLOAD_TESTFLIGHT=true`, `SUBMIT_APP_STORE=true`)                      | TestFlight에 올린 뒤 `apps/mobile/scripts/app-store-submit.mjs`가 처리 완료를 기다려 App Store 버전을 만들고, 문구를 넣고, 빌드를 붙여 심사에 낸다. 기본은 통과 즉시 출시다 |

선택:

- `--android-only` / `--ios-only`: 한쪽만 낸다.
- `--track internal|alpha|beta|production`: Play 트랙. 기본은 테스터가 있는 비공개 테스트 `alpha`다. `production`은 Play가 프로덕션 권한을 준 뒤에만 된다(개인 계정은 테스터 12명이 14일).
- `--ios-release manual`: 심사가 통과해도 App Store Connect에서 직접 "출시"를 누를 때까지 내보내지 않는다.

손으로 하려면 같은 값을 화면에서 준다. GitHub Actions → Mobile Build → Run workflow(main), Codemagic → Start new build(main, 위 변수 셋).

## 3. 확인

- Android: Play Console → 게시 개요에 "검토 중인 변경사항"이 보인다. 경고 "디버그 기호 없음"은 늘 나오며 막지 않는다.
- iOS: App Store Connect → 앱 → 해당 버전이 "심사 대기 중"이다. Codemagic 기록의 `Submit to App Store review` 단계에 결과가 찍힌다.
- 급한 버그 수정이면 App Store Connect에서 신속 심사를 요청할 수 있다. 자주 쓰지 않는다.

## 막혔을 때

- `App Store version X is already WAITING_FOR_REVIEW`: 같은 버전을 이미 냈다. 버전을 올리거나, App Store Connect에서 그 제출을 거둔 뒤 다시 돌린다.
- `Build was not processed in time`: Apple 처리가 1시간을 넘겼다. 처리가 끝난 뒤 그 빌드 번호로 `node apps/mobile/scripts/app-store-submit.mjs --version <버전> --build <번호>`를 App Store Connect 키 환경 변수와 함께 돌린다.
- Play 업로드가 건너뛰어짐: `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON` 비밀값이 없다. `mobile-android-signing.md` 2절.
