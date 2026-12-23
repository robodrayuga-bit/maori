# maori

super maori sisters

マリオのような横スクロールアクションゲーム「Maori」です。WindowsのPCで遊ぶことを前提にしています。

## Windowsで実行する（Java版）

1. Windows用のJDK 17以降をインストールします（Microsoft Build of OpenJDK、Eclipse Temurinなど）。
2. このフォルダの `run.bat` をダブルクリックします。

コンパイルしてからゲーム画面が開きます。画像ファイルは不要で、絵はすべてプログラムで描いています。

PowerShellから実行する場合は、このフォルダで次を実行します。

```powershell
javac -encoding UTF-8 Main.java
java Main
```

### 画面が出ないとき

- WSL（Ubuntuなど）の中で実行すると、`[WARN:COPY MODE]` と表示されて画面が出ないことがあります。WSLではなく、Windows側のPowerShellか `run.bat` から実行してください。
- `javac` が見つからないと言われたら、JDKがWSL側にしか入っていない可能性があります。Windows用のJDKを入れてください。
- `.java` ファイルや `.class` ファイルをダブルクリックしても画面は出ません。`run.bat` を使ってください。

## Javaなしで遊ぶ（ブラウザ版）

`Maori.html` をダブルクリックすると、EdgeやChromeでそのまま遊べます。Javaのインストールは不要です。

## 操作方法

- 移動: ← → キー、または A / D
- ジャンプ: Space、↑、または W（長押しで高く跳びます）
- ダッシュ: Shift
- リトライ: R

コインを集めて、敵を踏んで、旗のゴールまで進んでください。？ブロックは下から叩くとコインが出ます。
