# 스토어 업데이트 문구

`whatsnew/whatsnew-<언어>` 파일은 다음 모바일 판의 "새로운 기능" 글이다. 같은 파일을 두 스토어가 쓴다.

- **Google Play**: `mobile-build.yml`이 AAB를 올릴 때 출시 노트로 넣는다. 언어마다 500자까지다.
- **App Store**: `scripts/app-store-submit.mjs`가 심사를 제출할 때 "이번 버전의 새로운 사항"으로 넣는다. `ko-KR` 파일은 App Store의 `ko`로 들어가고, App Store 등록 정보에 없는 언어는 건너뛴다. 4000자까지다.

버전을 올리는 PR에서 이 파일도 함께 고친다. 사실만 짧게 쓴다. 절차는 `docs/mobile-store-release.md`에 있다.
