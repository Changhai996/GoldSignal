#!/bin/bash
# Gold Signal 一键安装：把 extension/ 打包成用你自己的 Apple ID 签名的 App，装进「应用程序」，
# 这样 Safari 重启后扩展也不会消失。用法：打开「终端」，输入 bash 加空格，把本文件拖进去，回车。
# 更新或证书到期（一年）后，重新运行一次即可。
set -euo pipefail

say()  { printf '\n\033[1;33m▶ %s\033[0m\n' "$1"; }
fail() { printf '\n\033[1;31m✗ %s\033[0m\n\n' "$1"; exit 1; }

HERE="$(cd "$(dirname "$0")" && pwd)"
EXT_DIR="$HERE/extension"
WORK="${GOLDSIGNAL_WORK:-$HOME/Library/Application Support/GoldSignal}"
APP_DIR="${GOLDSIGNAL_APP_DIR:-/Applications}"
APP_NAME="Gold Signal"
APP="$APP_DIR/$APP_NAME.app"

[ -f "$EXT_DIR/manifest.json" ] || fail "找不到 extension/manifest.json，请保持压缩包解压后的文件夹结构不变。"

# 1) Xcode：命令行工具指向 Command Line Tools 时，临时改用 /Applications/Xcode.app
say "检查 Xcode"
if ! xcode-select -p 2>/dev/null | grep -q '\.app/Contents/Developer'; then
  XCODE="$(ls -d /Applications/Xcode*.app 2>/dev/null | head -1 || true)"
  [ -n "$XCODE" ] || fail "没找到 Xcode。请先从 App Store 安装 Xcode（免费），打开一次并同意许可协议。"
  export DEVELOPER_DIR="$XCODE/Contents/Developer"
fi
xcodebuild -version >/dev/null 2>&1 || fail "Xcode 还没完成首次设置。请打开一次 Xcode，同意许可协议并等它装完组件，再重新运行。"
xcodebuild -version | head -1

# 2) 签名团队：读取 Xcode「设置 → 账户」里登录的 Apple ID（免费的 Personal Team 也可以）
say "查找你的签名团队"
TEAM_ID="${TEAM_ID:-$(defaults read com.apple.dt.Xcode 2>/dev/null | grep -Eo 'teamID = "?[A-Z0-9]{10}' | head -1 | grep -Eo '[A-Z0-9]{10}$' || true)}"
[ -n "$TEAM_ID" ] || fail "Xcode 里还没登录 Apple ID。请打开 Xcode →「设置」→「账户」，点左下角 + 登录你的 Apple ID，然后重新运行。"
echo "Team ID: $TEAM_ID"

# 3) Bundle ID：每台电脑随机生成一次并记住，避免和别人重复
mkdir -p "$WORK"
if [ ! -s "$WORK/bundle-id" ]; then
  echo "com.goldsignal.u$(openssl rand -hex 5)" > "$WORK/bundle-id"
fi
BUNDLE_ID="$(cat "$WORK/bundle-id")"

# 4) 生成 Xcode 工程（复制 extension/ 里的文件）
say "生成 Safari 扩展工程"
xcrun safari-web-extension-converter "$EXT_DIR" \
  --project-location "$WORK" --app-name "$APP_NAME" --bundle-identifier "$BUNDLE_ID" \
  --macos-only --swift --copy-resources --no-open --no-prompt --force >/dev/null
PROJ="$WORK/$APP_NAME/$APP_NAME.xcodeproj"
[ -d "$PROJ" ] || fail "生成工程失败：$PROJ 不存在。"
# 转换工具有时只给扩展用上指定 ID，App 却用 Xcode 默认组织名；统一成 App = ID、扩展 = ID.Extension
find "$PROJ" -maxdepth 1 -type f \( -name 'project.pbxproj' -o -name '*.xcproj' \) -print0 |
  BUNDLE_ID="$BUNDLE_ID" xargs -0 perl -pi -e \
  's/(PRODUCT_BUNDLE_IDENTIFIER"?\s*[:=]\s*"?)([A-Za-z0-9.\-]+)/my ($k, $v) = ($1, $2); $k . ($v =~ m{\.Extension\z} ? "$ENV{BUNDLE_ID}.Extension" : $ENV{BUNDLE_ID})/e'

# 5) 签名构建
say "构建并签名（第一次大约 1–3 分钟）"
LOG="$WORK/build.log"
if ! xcodebuild -project "$PROJ" -scheme "$APP_NAME" -configuration Release \
      -derivedDataPath "$WORK/build" -allowProvisioningUpdates \
      DEVELOPMENT_TEAM="$TEAM_ID" CODE_SIGN_STYLE=Automatic build >"$LOG" 2>&1; then
  grep -E '(^|: )error:' "$LOG" | tail -5 || true
  fail "构建失败，完整日志在：$LOG"
fi
BUILT="$WORK/build/Build/Products/Release/$APP_NAME.app"
codesign --verify --deep --strict "$BUILT" || fail "签名校验失败。"

# 6) 安装到「应用程序」：只替换由本脚本装的旧版本
say "安装到 $APP_DIR"
if [ -d "$APP" ]; then
  OLD_ID="$(defaults read "$APP/Contents/Info" CFBundleIdentifier 2>/dev/null || true)"
  case "$OLD_ID" in
    com.goldsignal.*) osascript -e "tell application \"$APP_NAME\" to quit" >/dev/null 2>&1 || true
                      sleep 1; rm -rf "$APP" ;;
    *) fail "$APP 已存在，但不是本脚本安装的（$OLD_ID）。请先手动处理它再运行。" ;;
  esac
fi
ditto "$BUILT" "$APP"
LSR=/System/Library/Frameworks/CoreServices.framework/Versions/Current/Frameworks/LaunchServices.framework/Versions/Current/Support/lsregister
"$LSR" -u "$BUILT" >/dev/null 2>&1 || true
"$LSR" -f -R -trusted "$APP"
pluginkit -a "$APP/Contents/PlugIns/$APP_NAME Extension.appex" || true
[ -n "${GOLDSIGNAL_NO_OPEN:-}" ] || open "$APP"

cat <<'EOF'

✅ 安装完成！接下来在 Safari 里操作：
  1. Safari →「设置」→「扩展」，勾选 Gold Signal
  2. 点工具栏的金色圆形图标 →「立即刷新」
  3. 如果 Safari 请求访问 finance.yahoo.com、fred.stlouisfed.org、worldperatio.com，选「始终允许」
刚才弹出的 Gold Signal 小窗口可以直接关掉。
EOF
