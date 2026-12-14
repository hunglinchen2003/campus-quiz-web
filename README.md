# 校園搶答（網頁版）

打開網站就能當老師。不用安裝、不用跟同學連同一個 Wi-Fi。同學用畫面上的連結加入，答題、統計和提問都透過你自己的 Firebase。

網站：https://hunglinchen2003.github.io/campus-quiz-web/

## 第一次開課

1. 到 [Firebase 主控台](https://console.firebase.google.com) 建立專案。
2. 建立 Realtime Database。驗證方式打開 **Google** 和 **匿名**。
3. 在驗證的授權網域加入 `hunglinchen2003.github.io`。
4. 把這個專案的 [`database.rules.json`](database.rules.json) 貼到 Realtime Database 的規則並發布。
5. 專案設定 → 你的應用程式 → 複製 `firebaseConfig`，貼到網站的開課畫面。
6. 用 Google 登入後建立校園。把畫面上的連結或 QR code 給同學。

老師那一頁要開著，才會出題、計分和彙整。公布前，同學看不到正解。

彙整提問可以用 Gemini API 金鑰，或用 Google 帳號呼叫 Gemini（模型用 `gemini-2.5-flash` 或 `gemini-2.5-flash-lite`）。本機 Ollama 要在自己的電腦執行完整程式，網頁版沒有這條連線。
