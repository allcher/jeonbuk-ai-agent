# 교사용 Windows 시험판

화면에 보이는 이름은 `src/shared/jeonbuk-product.json`의 `name`만 바꾼다. 내려받는 파일의 `fileName`, 안쪽 실행 파일의 `shortName`, 앱 식별자와 개인 자료 경로는 유지한다. 바꾼 뒤 메인, 프리로드, 화면까지 새로 빌드한다. 교사용 읽어주세요와 소개글은 배포 폴더에 만들고, 표준 내려받기 파일 이름에는 판 번호를 넣지 않는다.

Windows x64에서만 만든다. 설치 및 실행에 전북AI 키 파일은 필요 없다. 첫 실행 후 교사가 앱 안에서 자기 키를 입력한다.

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

4. 위 명령은 휴대판을 만든다. 마지막 줄의 `installer.mjs`는 이전 시험판의 설치 준비물만 확인한다. 새 설치판은 아래 절차를 사용한다.

## 설치판을 실행하지 않고 묶기

위 3번에서 화면 빌드까지 한 뒤 같은 환경에서 아래 명령을 사용한다. `ELECTRON_BUILDER_7ZIP_PATH`에는 7zip-bin 5.2.0의 x64 7za.exe, `ELECTRON_BUILDER_NSIS_DIR`에는 NSIS 3.12 묶음에서 Bin과 Plugins가 있는 windows 폴더의 절대 경로를 지정한다. 준비물과 결과물은 각각 새 폴더에 둔다.

```powershell
node config/scripts/jeonbuk/desktop/stage.cjs "새 설치판 준비 폴더" "Node 라이선스 파일" --installed
node config/scripts/jeonbuk/desktop/installed-build.cjs "설치판 준비 폴더" "새 결과 폴더"
node config/scripts/jeonbuk/desktop/installed-check.cjs "설치판 준비 폴더" "결과 폴더"
```

기존 electron-builder의 NSIS 설정과 위치 선택 화면을 쓴다. app-builder-lib 26.15.3의 기본 Windows 빌드가 중간 실행 파일을 켜는 단계는 같은 도구의 UninstallerReader로 바꿨다. 검사에서 완성된 설치 파일 안의 설치·제거 명령과 문자열을 꺼내고, 본체 압축 파일과 배포 목록의 해시를 대조한다. 결과는 `audit` 폴더에 남는다. 설치 파일이나 제거기를 실행하지 않는다.

설치판은 서명이 없다. `dist` 폴더에서 함께 만든 `latest.yml`과 `jeonbuk-ai-agent-setup.exe`가 한 쌍이다. 공개 전에는 별도 검토가 필요하다. 설치판에서만 electron-updater가 해당 저장소의 정식 버전을 확인한다. 받기와 다시 켜기는 각각 선생님이 누를 때만 한다. 이 기능은 `installedUpdate`로 끌 수 있다.

비교 도구는 Windows에서 Python과 psutil을 사용한다. 옛 프로그램의 파일 내용이나 대화를 읽지 않고 사용자 PATH와 주소 연결은 길이와 지문만 기록한다. 아래 둘째 명령은 앞뒤를 잰 시간만큼 한 번 더 기다렸다가 평소에도 변하는 항목을 표시한다. 두 구간 모두 바뀐 값은 직접 확인한다.

```powershell
python -X utf8 -I config/scripts/jeonbuk/desktop/compare-orca.py "앞.json"
python -X utf8 -I config/scripts/jeonbuk/desktop/compare-orca.py "결과.json" --before "앞.json"
```

## 단일 실행 파일 업데이트

묶기 전에 `src/shared/jeonbuk-product.json`의 `version`을 올린다. 이 값이 앱과 실행 파일에 함께 들어간다. 예를 들어 0.3.1판은 `allcher/jeonbuk-ai-agent`의 정식 Release에 `v0.3.1` 태그로 올리고, 첨부할 단일 파일 이름은 `jeonbuk-ai-agent.exe`로 맞춘다. 교사가 받은 뒤 이름을 바꿔도 된다. 태그는 앞의 v를 빼고 세 수를 왼쪽부터 비교한다. 같은 태그에서 파일만 교체하면 새 판으로 표시되지 않는다.

원본 Orca의 시작 시점, 상태 전달, 왼쪽 업데이트 단추, 작업 중인 봇 확인과 종료 전 저장을 사용한다. 휴대판 전용 코드는 최신 정식 배포 조회, 단추를 눌렀을 때 내려받기, 크기와 GitHub의 SHA-256 확인, 다시 켜기를 누른 뒤 원래 파일 이름으로 교체를 맡는다. 다운로드 중에는 원본을 그대로 두고 새 실행 파일이 시작에 실패하면 이전 파일을 복원해 다시 연다. 인터넷 연결이 없거나 해당 파일이나 해시가 없으면 알리지 않는다. 설치판과 압축판은 대상에서 제외한다.

이 기능만 끄려면 `src/shared/jeonbuk-scenes.json`의 `portableUpdate`를 false로 놓고 묶는다. 시험은 `node config/scripts/jeonbuk/portable-update-check.mjs`에 전용 임시 폴더를 인수로 준다. 시험에서만 로컬 서버가 응답한다.

## 확인할 것

- 설치는 현재 사용자만 대상으로 하며 기본 위치는 `%LOCALAPPDATA%\Programs\JeonbukClassroomApp`이다. 두 판 모두 `%LOCALAPPDATA%\JeonbukClassroom02\profile`에서 같은 단일 실행 잠금을 쓴다. 제거해도 작업실과 대화, 설정, 키가 남는다. 공용 PC라면 먼저 앱 안에서 키를 지운다.
- 실제 계정에서 설치 시험을 하지 않는다. 배경 실행 때는 별도 임시 경로에 빈 사용자 폴더를 만들고 `LOCALAPPDATA`도 그곳으로 바꾼다. 화면 검사는 숨긴 창의 CDP로 진행한다.
- 비어 있는 PATH에서 키 입력 전 화면과 개인정보 안내, 폴더 추가, 한글 문서와 퀴즈 만들기, 비서의 쪽지, 정리와 되돌리기를 확인한다. 전북AI 외부 통신 여부와 메모리 사용량을 10분 이상 기록한다.
- 설치 파일 및 풀린 파일에 개인정보, 시험 자료, 빌드 PC 경로, 키가 들어갔는지 검사하고 건수만 남긴다. 가짜 쇼핑몰은 배포판에서 사용할 수 없다.
