# 교사용 Windows 시험판

화면에 보이는 이름은 `src/shared/jeonbuk-product.json`의 `name`만 바꾼다. 내려받는 파일의 `fileName`, 안쪽 실행 파일의 `shortName`, 앱 식별자와 개인 자료 경로는 유지한다. 바꾼 뒤 메인, 프리로드, 화면까지 새로 빌드한다. 교사용 읽어주세요와 소개글은 배포 폴더에 만들고, 표준 내려받기 파일 이름에는 판 번호를 넣지 않는다.

Windows x64에서만 만든다. 원본 Orca의 업데이트 설정과 파일 연결을 가져오지 않도록 별도 설치 스크립트를 사용한다. 설치 및 실행에 전북AI 키 파일은 필요 없다. 첫 실행 후 교사가 앱 안에서 자기 키를 입력한다.

## 만들기

1. 프로젝트에 고정된 Node 24.16.0 x64와 Electron 의존성, 사용자 npm 폴더의 OpenCode 1.19.6 Windows 실행 파일 및 배포본 라이선스를 준비한다. Node 라이선스도 같은 판의 파일을 쓴다. 이전 빌드 파일과 섞이지 않게 새 작업 폴더에서 시작한다.
2. 저장소 루트에서 `RENDERER_VITE_JEONBUK=1`, `JEONBUK_DESKTOP=1`, `ORCA_BUILD_OUTPUT_CACHE=0`, `ORCA_BACKGROUND_LAUNCH=1`을 설정한다. 개발용 키와 쇼핑몰 설정은 빌드에 넘기지 않는다. 아래 명령에서 따옴표 안의 설명은 실제 절대 경로로 바꾼다.
3. 검사와 빌드는 공용 대기열에서 차례대로 진행한다. `node`는 설치본에 함께 담을 실행 파일이다.

```powershell
node config/scripts/cli-build/build-cli.mjs
node config/scripts/cli-build/verify-cli-bin.mjs --fix-executable --fix-package-json
node config/scripts/development/launch/run-electron-vite-targets-in-parallel.mjs --serial --targets=main
node config/scripts/development/launch/run-electron-vite-targets-in-parallel.mjs --serial --targets=preload
node config/scripts/development/launch/run-electron-vite-targets-in-parallel.mjs --serial --targets=renderer
node config/scripts/jeonbuk/desktop/stage.cjs "새 배포 폴더" "Node 라이선스 파일"
python config/scripts/jeonbuk/desktop/portable.py "방금 만든 배포 폴더" "새 결과 폴더"
node config/scripts/jeonbuk/desktop/installer.mjs "방금 만든 배포 폴더" "설치 준비물 폴더" --prepare-only
```

4. 설치 파일을 별도로 만들 때만 --prepare-only 대신 "7za.exe" "makensis.exe" 절대 경로 둘을 준다. 7zip-bin 5.2.0의 64비트 도구와 Nsis7z 및 WinShell이 포함된 electron-builder NSIS 3.12 묶음을 사용한다. 배포 폴더와 결과 폴더는 서로 다른 새 경로여야 한다.
5. 설치 파일 안에서 7z 데이터를 다시 읽어 푼 뒤 모든 파일의 이름과 SHA-256을 빌드와 대조한다. `verified.json`과 `hashes.json`을 확인하고 `extracted`의 앱으로 시험한다. 이 검사는 설치 프로그램을 실행하지 않는다.

## 단일 실행 파일 업데이트

묶기 전에 `src/shared/jeonbuk-product.json`의 `version`을 올린다. 이 값이 앱과 실행 파일에 함께 들어간다. 예를 들어 0.3.1판은 `allcher/jeonbuk-ai-agent`의 정식 Release에 `v0.3.1` 태그로 올리고, 첨부할 단일 파일 이름은 `jeonbuk-ai-agent.exe`로 맞춘다. 교사가 받은 뒤 이름을 바꿔도 된다. 태그는 앞의 v를 빼고 세 수를 왼쪽부터 비교한다. 같은 태그에서 파일만 교체하면 새 판으로 표시되지 않는다.

원본 Orca의 시작 시점, 상태 전달, 왼쪽 업데이트 단추, 작업 중인 봇 확인과 종료 전 저장을 사용한다. 휴대판 전용 코드는 최신 정식 배포 조회, 단추를 눌렀을 때 내려받기, 크기와 GitHub의 SHA-256 확인, 다시 켜기를 누른 뒤 원래 파일 이름으로 교체를 맡는다. 다운로드 중에는 원본을 그대로 두고 새 실행 파일이 시작에 실패하면 이전 파일을 복원해 다시 연다. 인터넷 연결이 없거나 해당 파일이나 해시가 없으면 알리지 않는다. 설치판과 압축판은 대상에서 제외한다.

이 기능만 끄려면 `src/shared/jeonbuk-scenes.json`의 `portableUpdate`를 false로 놓고 묶는다. 시험은 `node config/scripts/jeonbuk/portable-update-check.mjs`에 전용 임시 폴더를 인수로 준다. 시험에서만 로컬 서버가 응답한다.

## 확인할 것

- 설치는 현재 사용자만 대상으로 하며 프로그램은 `%LOCALAPPDATA%\Programs\JeonbukClassroom02`, 설정과 대화는 `%LOCALAPPDATA%\JeonbukClassroom02`에 둔다. 제거해도 대화와 키가 남는다.
- 실제 계정에서 설치 시험을 하지 않는다. 배경 실행 때는 별도 임시 경로에 빈 사용자 폴더를 만들고 `LOCALAPPDATA`도 그곳으로 바꾼다. 화면 검사는 숨긴 창의 CDP로 진행한다.
- 비어 있는 PATH에서 키 입력 전 화면과 개인정보 안내, 폴더 추가, 한글 문서와 퀴즈 만들기, 비서의 쪽지, 정리와 되돌리기를 확인한다. 전북AI 외부 통신 여부와 메모리 사용량을 10분 이상 기록한다.
- 설치 파일 및 풀린 파일에 개인정보, 시험 자료, 빌드 PC 경로, 키가 들어갔는지 검사하고 건수만 남긴다. 가짜 쇼핑몰은 배포판에서 사용할 수 없다.
