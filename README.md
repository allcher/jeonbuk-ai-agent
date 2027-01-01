# 전북AI에이전트(가제)

> **이 프로젝트는 [Orca](https://github.com/stablyai/orca)를 포크해서 만들고 있습니다.**
> Orca는 Lovecast Inc.가 MIT 라이선스로 공개한 오픈소스입니다. 원본의 저작권 표시와 라이선스는 [LICENSE](LICENSE)에 그대로 있고, 원본 소개글은 [README.orca.md](README.orca.md)에 있습니다.

전북 선생님이 전북AI API 키 하나로 AI 봇에게 일을 맡기고, 수업에 쓸 자료와 프로그램을 만드는 데스크톱 프로그램입니다.

## 지금 상태

**만드는 중입니다. 아직 내려받아 쓸 수 있는 프로그램은 없습니다.** Orca 정식 판 v1.4.327을 바탕으로 합니다. main 가지에는 시험을 통과한 판의 코드가 있고, 이어서 만드는 코드는 [dev 가지](https://github.com/allcher/jeonbuk-ai-agent/tree/dev)에 있습니다.

- **되는 것**: 전북AI 키로 대화하기, 폴더마다 봇 두기, 작업 폴더 밖은 물어보고 열기, 한글(HWPX) 파일 읽기와 만들기, 한글 파일의 일부만 고치고 되돌리기, 파일 정리와 되돌리기, 비서가 여러 봇에게 일을 맡기고 결과를 한 번에 알려 주기, 성취기준으로 평가 자료 만들기(지금은 5~6학년 수학). 시험은 지어낸 자료로 했습니다.
- **아직 안 되거나 확인 중인 것**: 개인정보 가리기, 만든 한글 파일을 진짜 한글 프로그램에서 열어 보기, 다른 학년과 과목의 평가 자료.

GitHub의 Download ZIP은 코드이고, 받아도 켜지지 않습니다.

## 만들려는 것

- **키 하나로 시작**: 전북AI API 키만 넣으면 됩니다. 다른 AI 서비스에는 가입하지 않습니다.
- **쉬운 화면**: 프로젝트나 터미널 같은 말 없이, 봇을 고르고 말을 겁니다.
- **미리 만들어 둔 봇**: 수업용 프로그램, 활동지와 퀴즈, 가정통신문, 평가 문항, 그림과 포스터, 문장 다듬기.
- **봇끼리 부탁하기**: 한 봇이 다른 봇에게 일을 부탁하고 답을 받습니다.
- **모델 고르기**: 글, 그림, 동영상 모델을 고릅니다.
- **남은 크레딧 보기**: 이번 달에 얼마나 남았는지 화면에 나옵니다.
- **개인정보 가리기**: 이름과 전화번호 같은 정보를 선생님 컴퓨터 안에서 바꿔서 보내고, 답이 오면 되돌립니다.

## 꼭 알아 두세요

- API 키를 이 저장소, 이슈, 화면 사진에 올리지 마세요.
- 개인정보 가리기는 아직 들어 있지 않습니다. 학생의 이름이나 연락처가 든 자료를 넣지 마세요.
- 이 프로젝트는 개인이 만드는 오픈소스입니다. 전북특별자치도교육청, 전북AI 운영사, Orca를 만든 회사의 공식 프로그램이 아닙니다.

## 출처와 라이선스

- 원본: [stablyai/orca](https://github.com/stablyai/orca), Copyright (c) 2026 Lovecast Inc., MIT License
- 이 저장소에서 고치고 더한 부분도 MIT License로 공개합니다.
- Orca라는 이름과 로고는 원본을 만든 쪽의 것입니다. 이 프로젝트는 첫 배포 전에 다른 이름과 아이콘으로 바꿉니다.

---

**In English:** This is a fork of [Orca](https://github.com/stablyai/orca) (MIT License, Copyright (c) 2026 Lovecast Inc.), being adapted for teachers in Jeonbuk, Korea. It is an independent, unofficial project and is still in development. The original README is in [README.orca.md](README.orca.md).
